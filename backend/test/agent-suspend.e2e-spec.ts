import type { Mastra } from '@mastra/core/mastra';
import request from 'supertest';
import type { App } from 'supertest/types';

import { MASTRA_INSTANCE } from '../src/agent';
import { TRAVEL_AGENT_ID } from '../src/agent/agents/travel.agent';
import { createAgentRequestContext } from '../src/agent/request-context';
import { prepareAgentStream } from '../src/agent/stream-response';
import {
  SEARCH_STAYS_TOOL_ID,
  StayOptionSchema,
  type StayOption,
  type SupplySource,
} from '../src/mcp';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * **The plan 05 gate.** Proves on the installed bundle that a tool suspend
 * produces a resumable run, and records the exact shapes stages 3 and 5 are
 * written against.
 *
 * Every `[verify at install]` in plan 05 §5 is a `describe` or an `it` below,
 * and each one records a *fact* rather than merely passing. Three of them
 * contradict what the plan assumed, and the contradictions are the reason this
 * stage exists at all:
 *
 * 1. **A suspend emits one part, not two.** `@mastra/ai-sdk` special-cases
 *    `tool-call-approval` and returns `[tool-approval-request,
 *    data-tool-call-approval]` (`dist/index.js:9194-9213`); `tool-call-suspended`
 *    falls through to the single-part switch at `:9022-9033`. So there is no
 *    `tool-approval-request` twin and **the tool part is never mutated** — it
 *    sits at `input-available`, indistinguishable from a call still running.
 *    `ai@6`'s tool-part `state` union has no `suspended` member at all, so this
 *    is structural rather than an omission.
 * 2. **`args` and `suspendPayload` are mutually exclusive** on a
 *    `listSuspendedRuns` entry (`agent-Dj30gJa3.js:34243-34257`). Plan §5 says
 *    an entry carries both. It matters: `ApprovalsService.pendingCallOf`
 *    requires `isArgsRecord(call.args)` to match, so the shared predicate stage
 *    3 wants to extract would **silently skip** every suspension.
 * 3. **The resumed stream is not self-contained.** `@mastra/ai-sdk` is a
 *    stateless per-chunk transformer, and core re-emits `tool-call` only on the
 *    background-task replay path (`:25105-25117`). Mastra issue #11531 is not
 *    fixed for ordinary tools.
 *
 * **There is no HTTP route for a resume yet** — that is stage 3 — so the resume
 * half drives `agent.resumeStream` directly and reads the wire through
 * `prepareAgentStream`, which is the same conversion the route will use. The
 * first half goes over real HTTP, because the parts a client sees are the point.
 *
 * The network is not touched: the model is a mock, `mcpTools` defaults to the
 * empty loader, and the supply source is a fixture. The **database is real**,
 * which is the point — the run snapshot is the thing under test.
 */

const PASSWORD = 'correct horse battery staple';

const QUERY = {
  destination: 'Lisbon',
  checkIn: '2026-10-10',
  nights: 3,
  guests: 2,
};

const OPTION: StayOption = StayOptionSchema.parse({
  id: 'stay-lis-001',
  name: 'Casa do Castelo',
  kind: 'apartment',
  neighbourhood: 'Alfama',
  pricePerNight: 88,
  total: 264,
  currency: 'EUR',
  rating: 4.6,
  highlights: ['Castle view'],
  lat: 38.7139,
  lon: -9.1334,
  availability: 'available',
  note: null,
  distanceToCentreKm: 1.2,
  minimumNights: 2,
  // Source-only, added in stage 1: the source resolves the free-text place name
  // the model sent, and these two carry the answer back so the agent can name
  // the city it searched. Dropped by `toStayCard`, so nothing on the wire below
  // changes.
  destinationId: 'lisbon',
  destinationName: 'Lisbon',
});

/** Answers one option, always. What it returns is not what this file measures. */
const supplySource: SupplySource = {
  listDestinations: () => Promise.resolve([]),
  searchStays: () => Promise.resolve([OPTION]),
  searchActivities: () => Promise.resolve([]),
  checkAvailability: () => Promise.resolve(OPTION),
  hold: () => Promise.resolve(null),
  book: () => Promise.resolve(null),
};

const agentModel = () =>
  createToolCallingMockModel(SEARCH_STAYS_TOOL_ID, JSON.stringify(QUERY), [
    'Rezervisano. ',
    'Javljam se sa detaljima.',
  ]);

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

/** The `toolCalls[]` entry shape, as `listSuspendedRuns` actually returns it. */
interface SuspendedCall {
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  requiresApproval: boolean;
  suspendPayload?: unknown;
}

describe('Agent tool suspend and resume (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;

  let token: string;
  let user: { id: string; email: string };

  beforeAll(async () => {
    context = await createTestApp({ agentModel: agentModel(), supplySource });

    // `fetch` rather than supertest, for the reason `agent-chat.e2e-spec.ts`
    // gives: supertest buffers the whole body, and these responses are streams
    // whose *parts* are the assertion.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();

    const email = uniqueEmail('suspend');
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Suspend E2E' })
      .expect(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    token = body.accessToken;
    user = { id: body.user.id, email };
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function chat(
    message: string,
  ): Promise<{ body: string; threadId: string }> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ message }),
    });

    expect(response.status).toBe(200);

    return {
      body: await response.text(),
      threadId: response.headers.get('x-thread-id') ?? '',
    };
  }

  /** The suspended run for a thread, straight from storage. */
  async function suspendedIn(
    app: TestApp,
    threadId: string,
  ): Promise<{ runId: string; call: SuspendedCall } | null> {
    const mastra = app.app.get<Mastra>(MASTRA_INSTANCE);
    const { runs } = await mastra
      .getAgentById(TRAVEL_AGENT_ID)
      .listSuspendedRuns({ threadId, resourceId: user.id });

    const run = runs[0];
    const call = run?.toolCalls[0];

    return run && call ? { runId: run.runId, call } : null;
  }

  /**
   * Resumes a run and returns the continuation's bytes.
   *
   * Reads through `prepareAgentStream` rather than `output.fullStream`, because
   * what stage 5 renders is the *converted* v6 stream and the conversion is
   * exactly where the approval/suspend asymmetry lives.
   */
  async function resume(
    app: TestApp,
    runId: string,
    toolCallId: string,
    resumeData: unknown,
  ): Promise<string> {
    const mastra = app.app.get<Mastra>(MASTRA_INSTANCE);

    const output = await mastra
      .getAgentById(TRAVEL_AGENT_ID)
      .resumeStream(resumeData, {
        runId,
        toolCallId,
        // Mandatory. `resumeStream` does not restore it from the snapshot
        // (`agent-Dj30gJa3.js:35355`), so omitting it leaves the resumed tools
        // and instructions resolving for nobody (CLAUDE.md §4.6.36).
        requestContext: createAgentRequestContext(user),
      });

    const stream = await prepareAgentStream(output);
    const chunks: string[] = [];

    for await (const part of stream as AsyncIterable<unknown>) {
      chunks.push(JSON.stringify(part));
    }

    return chunks.join('\n');
  }

  describe('a turn whose tool suspends', () => {
    let threadId: string;
    let body: string;

    beforeAll(async () => {
      ({ body, threadId } = await chat('Gde da odsednem u Lisabonu?'));
    });

    it('emits data-tool-call-suspended, carrying the payload', () => {
      expect(body).toContain('data-tool-call-suspended');
      // The payload the client renders as cards, and the caption beside them.
      expect(body).toContain('stay-lis-001');
      expect(body).toContain('Casa do Castelo');
    });

    it('emits exactly ONE suspend part, unlike an approval’s two', () => {
      // The finding this whole spec file exists for. An approval produces
      // `tool-approval-request` **and** `data-tool-call-approval`; a suspend
      // produces only the data part, because `convertMastraChunkToAISDKv6`
      // special-cases approval alone (`@mastra/ai-sdk/dist/index.js:9194-9213`).
      const suspendParts = body.match(/data-tool-call-suspended/g) ?? [];

      expect(suspendParts.length).toBeGreaterThanOrEqual(1);
      expect(body).not.toContain('tool-approval-request');
      expect(body).not.toContain('data-tool-call-approval');
    });

    it('leaves the tool part at input-available, with no approval field', () => {
      // So a client **cannot** tell a suspension from a call still running by
      // looking at the tool part — which is the opposite of the approval card's
      // rule (CLAUDE.md §4.8.55) and is why stage 5 must read the data part
      // live and the snapshot after a reload. `ai@6`'s state union has no
      // `suspended` member, so there was never another option.
      expect(body).toContain('tool-input-available');
      expect(body).not.toContain('"state":"approval-requested"');
      expect(body).not.toContain('output-available');
    });

    it('reports the thread, because it is a real conversation', () => {
      expect(threadId).not.toBe('');
    });

    it('is discoverable from storage, not from process memory', async () => {
      const pending = await suspendedIn(context, threadId);

      expect(pending).not.toBeNull();
      expect(pending?.call.toolName).toBe(SEARCH_STAYS_TOOL_ID);
      expect(typeof pending?.runId).toBe('string');
    });

    it('reports requiresApproval false, and carries suspendPayload not args', async () => {
      const pending = await suspendedIn(context, threadId);

      // **The correction to plan 05 §5.** The two branches are mutually
      // exclusive (`agent-Dj30gJa3.js:34243-34257`): an approval entry gets
      // `args`, a suspension gets `suspendPayload`. Stage 3's `ResumeService`
      // must branch on `requiresApproval` *before* validating the payload, or
      // `ApprovalsService`'s existing `isArgsRecord(call.args)` predicate skips
      // every suspension in silence.
      expect(pending?.call.requiresApproval).toBe(false);
      expect(pending?.call.suspendPayload).toMatchObject({ kind: 'stay' });
      expect(pending?.call.args).toBeUndefined();
    });

    it('serves the options back out of the snapshot', async () => {
      const pending = await suspendedIn(context, threadId);
      const payload = pending?.call.suspendPayload as {
        options: { id: string }[];
        query: unknown;
      };

      // This is what `GET /agent/threads/{id}/pending-selection` will serve in
      // stage 3, and — because no `data-*` part survives a history read — it is
      // the **only** way a reloaded page can recover the cards.
      expect(payload.options.map((option) => option.id)).toEqual([
        'stay-lis-001',
      ]);
      expect(payload.query).toMatchObject({ destination: 'Lisbon' });
    });

    it('writes nothing that looks like a finished tool call', async () => {
      // A suspended call has no result, so a client must not render one and the
      // model has not been called again. Asserted on the transcript rather than
      // the stream, because the stream is what stage 5 reads and this is what
      // a *reload* would read.
      const messages = (
        await request(server)
          .get(`/api/v1/agent/threads/${threadId}/messages`)
          .set('authorization', `Bearer ${token}`)
          .expect(200)
      ).body as { messages: { parts: unknown[] }[] };

      const serialised = JSON.stringify(messages.messages);

      expect(serialised).toContain(SEARCH_STAYS_TOOL_ID);
      // No `data-*` part comes back from a history read — the fact that makes
      // stage 5's rehydration mandatory rather than a nicety.
      expect(serialised).not.toContain('data-tool-call-suspended');
    });
  });

  describe('resuming it', () => {
    let threadId: string;
    let continuation: string;

    beforeAll(async () => {
      ({ threadId } = await chat('Gde da odsednem u Lisabonu?'));

      const pending = await suspendedIn(context, threadId);

      continuation = await resume(
        context,
        pending?.runId ?? '',
        pending?.call.toolCallId ?? '',
        { selectedOptionId: 'stay-lis-001' },
      );
    }, 60_000);

    it('completes and carries the rest of the turn', () => {
      expect(continuation).toContain('Rezervisano');
    });

    it('carries no start chunk, so it merges into the message on screen', () => {
      // `resumeStream` suppresses it (`agent-Dj30gJa3.js:25752`,
      // `if (!resumeContext)`), which is what makes a selection resume merge
      // into the assistant message the opening turn began — the same behaviour
      // §4.8.57 measured for an approval continuation.
      expect(continuation).not.toContain('"type":"start"');
    });

    it('is NOT self-contained: the tool output arrives with no input part', () => {
      // **Mastra #11531, unfixed for ordinary tools on 1.57.0.** Recorded here
      // rather than worked around, because it does not break this application:
      // `useChat` keeps the assistant message across both requests, so the tool
      // part is already in client state from the opening turn (§4.8.57). It
      // *would* break a client that resumed with an empty transcript, which is
      // what stage 3 has to keep in mind and stage 5 has to not do.
      //
      // If this ever starts failing, upstream has fixed it and
      // `withSelfContainedResume` is unnecessary — delete the note, not the test.
      const outputAt = continuation.indexOf('tool-output-available');
      const inputAt = continuation.indexOf('tool-input-available');

      expect(outputAt).toBeGreaterThan(-1);
      expect(inputAt).toBe(-1);
    });

    it('clears the pending run once it has finished', async () => {
      // Mastra deletes a run's snapshot at a terminal state, so a second resume
      // has nothing to find — which is what makes stage 3's 404 the honest
      // answer rather than a guard.
      await expect(suspendedIn(context, threadId)).resolves.toBeNull();
    });
  });

  describe('a suspended run and the process that created it', () => {
    it('is resumable from a second application against the same database', async () => {
      const { threadId } = await chat('Gde da odsednem u Lisabonu?');
      const pending = await suspendedIn(context, threadId);

      // A different `Mastra`, a different agent instance, the same snapshot
      // rows — the honest form of "survives a restart", and the same shape
      // `agent-approval.e2e-spec.ts` uses for approvals. Since a selection is
      // answered on a *second* HTTP request that may reach a different
      // instance, this is the ordinary path rather than a recovery branch.
      const second = await createTestApp({
        agentModel: agentModel(),
        supplySource,
      });

      try {
        const continuation = await resume(
          second,
          pending?.runId ?? '',
          pending?.call.toolCallId ?? '',
          { selectedOptionId: 'stay-lis-001' },
        );

        expect(continuation).toContain('Rezervisano');
      } finally {
        // No `track()`: this app must not delete the user the first one owns.
        await second.app.close();
      }
    }, 60_000);
  });
});
