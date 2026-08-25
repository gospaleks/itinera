import type { MockLanguageModelV3 } from 'ai/test';
import request from 'supertest';
import type { App } from 'supertest/types';

import {
  CREATE_BOOKING_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
  StayOptionSchema,
  type StayOption,
  type SupplySource,
} from '../src/mcp';
import { createToolCallingMockModel, promptText } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * Option selection, end to end over HTTP.
 *
 * Stage 0 proved the *mechanism* — a tool can suspend, a run survives in storage,
 * `resumeStream` continues it — by driving Mastra directly, because there was no
 * route. This spec is the stage that gave it one, so everything here goes over
 * real HTTP: `POST /agent/chat` to suspend, `GET …/pending-selection` to recover,
 * `POST /agent/chat/resume` to continue.
 *
 * **What is worth proving here rather than in a unit spec** is the part that only
 * exists once identity, storage and the wire are all involved:
 *
 * 1. the options a client renders actually reach it, and the same options come
 *    back out of the snapshot after a reload;
 * 2. the traveller's choice reaches the *model*, asserted on what was sent
 *    rather than on what the mock was scripted to say;
 * 3. an approval and a selection are told apart, in a tool set that contains
 *    both — `create_booking` is `requireApproval: true` and `search_stays`
 *    suspends, and answering one on the other's route is refused;
 * 4. the answer is checked against the run's own snapshot, so an option that was
 *    never offered is a 400 before a byte is streamed.
 *
 * The network is not touched: the model is a mock, `mcpTools` defaults to the
 * empty loader, and the supply source is a fixture. The **database is real**,
 * because the run snapshot is the thing under test.
 */

const PASSWORD = 'correct horse battery staple';

const QUERY = {
  destination: 'Lisbon',
  checkIn: '2026-10-10',
  nights: 3,
  guests: 2,
};

const option = (overrides: Partial<StayOption> = {}): StayOption =>
  StayOptionSchema.parse({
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
    destinationId: 'lisbon',
    destinationName: 'Lisbon',
    ...overrides,
  });

const SECOND = option({ id: 'stay-lis-002', name: 'Pensão Rossio' });

/** Two options, so "the one they chose" is a real discrimination. */
const supplySource: SupplySource = {
  listDestinations: () => Promise.resolve([]),
  searchStays: () => Promise.resolve([option(), SECOND]),
  searchActivities: () => Promise.resolve([]),
  checkAvailability: (_context, query) =>
    Promise.resolve(
      query.optionId === SECOND.id
        ? SECOND
        : query.optionId === option().id
          ? option()
          : null,
    ),
  hold: () => Promise.resolve(null),
  book: () => Promise.resolve(null),
};

const searchingModel = () =>
  createToolCallingMockModel(SEARCH_STAYS_TOOL_ID, JSON.stringify(QUERY), [
    'Odlično. ',
    'Javljam se sa detaljima.',
  ]);

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface PendingSelectionBody {
  pending: {
    toolCallId: string;
    toolName: string;
    suspendPayload: {
      kind: string;
      options: { id: string; name: string }[];
      query: { destination: string };
      prompt: string;
    };
    suspendedAt: string;
  } | null;
}

describe('Agent option selection (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;

  // Held rather than constructed inline, because `doStreamCalls` on the very
  // instance the application is running is the only evidence that the
  // traveller's choice reached the model.
  let model: MockLanguageModelV3;

  let token: string;
  let otherToken: string;

  beforeAll(async () => {
    model = searchingModel();
    context = await createTestApp({ agentModel: model, supplySource });

    // `fetch` rather than supertest for the streaming routes, for the reason
    // `agent-chat.e2e-spec.ts` gives: supertest buffers the whole body, and the
    // parts arriving are the assertion.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();

    token = await registerUser('selection');
    otherToken = await registerUser('selection-other');
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function registerUser(prefix: string): Promise<string> {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail(prefix),
        password: PASSWORD,
        displayName: 'Selection E2E',
      })
      .expect(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body.accessToken;
  }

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

  async function resume(
    body: Record<string, unknown>,
    accessToken = token,
  ): Promise<Response> {
    return fetch(`${baseUrl}/api/v1/agent/chat/resume`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  describe('a search that pauses for the traveller', () => {
    let threadId: string;
    let body: string;

    beforeAll(async () => {
      ({ body, threadId } = await chat('Gde da odsednem u Lisabonu?'));
    });

    it('streams the options as a suspend part', () => {
      expect(body).toContain('data-tool-call-suspended');
      expect(body).toContain('stay-lis-001');
      expect(body).toContain('stay-lis-002');
    });

    /**
     * The card projection is what gets persisted — into the run snapshot now and
     * into the transcript as a non-transient data part — so a source-only field
     * leaking into it is paid for on every later turn of the conversation.
     */
    it('sends the card projection, not the whole option', () => {
      expect(body).not.toContain('distanceToCentreKm');
      expect(body).not.toContain('destinationId');
    });

    it('reports the thread, because it is a real conversation', () => {
      expect(threadId).toMatch(/^[0-9a-f-]{36}$/);
    });

    /**
     * **The reload path, and it has no alternative.** A suspend never mutates
     * the tool part, so the transcript holds a call frozen at `input-available`;
     * and no `data-*` part survives a history read, so the streamed options are
     * gone. This route is the only way a refreshed page can draw the cards
     * again (plan 05 §4.10.2).
     */
    it('serves the same options back out of the snapshot', async () => {
      const response = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-selection`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const { pending } = response.body as PendingSelectionBody;

      expect(pending).not.toBeNull();
      expect(pending?.toolName).toBe(SEARCH_STAYS_TOOL_ID);
      expect(pending?.suspendPayload.kind).toBe('stay');
      expect(pending?.suspendPayload.options.map((card) => card.id)).toEqual([
        'stay-lis-001',
        'stay-lis-002',
      ]);
      // The caption a reloaded page needs in order to say what was searched for.
      expect(pending?.suspendPayload.query.destination).toBe('Lisbon');
      expect(pending?.suspendPayload.prompt).toContain('Lisbon');
    });

    /**
     * **The two families do not cross.** This run is suspended, so a predicate
     * that merely asked "is anything waiting?" would answer yes on both routes.
     * `pending-approval` matches on `args`, which a selection does not have.
     */
    it('is not reported as a pending approval', async () => {
      const response = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect((response.body as { pending: unknown }).pending).toBeNull();
    });

    /**
     * **403 and not the 404 plan 05 stage 3 predicted.** Thread ownership is
     * proved before the run is ever looked up, and `requireOwned` answers 403
     * for someone else's thread — the contract `/agent/threads` has had since
     * phase 2. The run-level guarantee is separate and stronger: even for a
     * thread they owned, `listSuspendedRuns` is filtered by the resource id from
     * the caller's own JWT, so another traveller's run cannot be named at all.
     * The 403 is the outer of the two checks, not a weakening of the inner one.
     */
    it('cannot be read or answered by another traveller', async () => {
      await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-selection`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(403);

      const response = await resume(
        { threadId, resumeData: { selectedOptionId: 'stay-lis-001' } },
        otherToken,
      );

      expect(response.status).toBe(403);
    });

    it('refuses an option that was never offered', async () => {
      const response = await resume({
        threadId,
        resumeData: { selectedOptionId: 'stay-lis-999' },
      });

      expect(response.status).toBe(400);
      expect(await response.text()).toContain('VALIDATION_FAILED');
    });

    it('refuses resume data the paused tool cannot read', async () => {
      const response = await resume({
        threadId,
        resumeData: { chosen: 'stay-lis-001' },
      });

      expect(response.status).toBe(400);
    });

    /**
     * Hard rule 4 in the request schema: `strictObject`, so naming another
     * traveller is a validation failure rather than a silently dropped field.
     */
    it('refuses a body that names a user', async () => {
      const response = await resume({
        threadId,
        userId: 'somebody-else',
        resumeData: { selectedOptionId: 'stay-lis-001' },
      });

      expect(response.status).toBe(400);
    });

    /** The failures above must not have consumed the pending selection. */
    it('is still waiting after every refusal', async () => {
      const response = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-selection`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect((response.body as PendingSelectionBody).pending).not.toBeNull();
    });
  });

  describe('answering it', () => {
    let threadId: string;
    let continuation: string;
    let callsBefore: number;

    beforeAll(async () => {
      ({ threadId } = await chat('Trebam smeštaj u Lisabonu.'));

      callsBefore = model.doStreamCalls.length;

      const response = await resume({
        threadId,
        resumeData: { selectedOptionId: SECOND.id },
      });

      expect(response.status).toBe(200);
      // Always announced: the thread already existed and a resumed turn runs no
      // input processors, so it can neither be refused nor withdrawn.
      expect(response.headers.get('x-thread-id')).toBe(threadId);

      continuation = await response.text();
    });

    it('carries the rest of the turn', () => {
      expect(continuation).toContain('Javljam se sa detaljima');
    });

    /**
     * No `start` chunk, so a client appends this to the assistant message it is
     * already showing rather than opening a second bubble. `resumeStream`
     * suppresses it explicitly (`agent-Dj30gJa3.js:25752`).
     */
    it('merges into the message on screen', () => {
      expect(continuation).not.toContain('"type":"start"');
    });

    /**
     * **The assertion that matters, and it is on what the model was *sent*.**
     * The mock's reply is scripted and can prove nothing; the prompt it received
     * is the only evidence that the traveller's choice actually reached the
     * model rather than being recorded and dropped.
     */
    it('tells the model which option was chosen', () => {
      const sent = model.doStreamCalls
        .slice(callsBefore)
        .map((call) => promptText(call))
        .join('\n');

      expect(sent).toContain('The traveller chose');
      expect(sent).toContain(SECOND.id);
      // The one they did *not* pick must not be presented as chosen.
      expect(sent).not.toContain('stay-lis-001: ');
    });

    it('clears the pending selection once the turn has finished', async () => {
      const response = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-selection`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect((response.body as PendingSelectionBody).pending).toBeNull();
    });

    it('cannot be answered twice', async () => {
      const response = await resume({
        threadId,
        resumeData: { selectedOptionId: SECOND.id },
      });

      expect(response.status).toBe(404);
    });
  });

  describe('a conversation with nothing waiting', () => {
    it('reports no pending selection', async () => {
      const created = await request(server)
        .post('/api/v1/agent/threads')
        .set('authorization', `Bearer ${token}`)
        .send({ title: 'Empty' })
        .expect(201);

      const { id } = created.body as { id: string };

      const response = await request(server)
        .get(`/api/v1/agent/threads/${id}/pending-selection`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect((response.body as PendingSelectionBody).pending).toBeNull();
    });

    it('answers 404 to a resume, rather than starting anything', async () => {
      const created = await request(server)
        .post('/api/v1/agent/threads')
        .set('authorization', `Bearer ${token}`)
        .send({ title: 'Also empty' })
        .expect(201);

      const { id } = created.body as { id: string };

      const response = await resume({
        threadId: id,
        resumeData: { selectedOptionId: 'stay-lis-001' },
      });

      expect(response.status).toBe(404);
    });
  });
});

/**
 * A selection and an approval in **one tool set**, told apart.
 *
 * Its own application because a mock model calls one fixed tool, and the point
 * here is the other one: `create_booking` carries `requireApproval: true`, so it
 * pauses the run *before* `execute` with the model's `args` and no
 * `suspendPayload`. That is the mirror image of a selection, and the two are
 * distinguished by fields that are mutually exclusive
 * (`@mastra/core/dist/agent/agent.d.ts:62-71`).
 *
 * **This is the spec that would have caught the shared predicate** plan 05 stage
 * 3 asked for: one that matched on `args` would have skipped every selection,
 * and one that matched on "is anything suspended" would let a booking be
 * confirmed by sending an option id.
 */
describe('Agent selection, against an approval in the same tool set (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let token: string;
  let threadId: string;

  beforeAll(async () => {
    context = await createTestApp({
      agentModel: createToolCallingMockModel(
        CREATE_BOOKING_TOOL_ID,
        JSON.stringify({
          optionId: 'stay-lis-001',
          checkIn: QUERY.checkIn,
          nights: QUERY.nights,
          guests: QUERY.guests,
        }),
        ['Rezervisano.'],
      ),
      supplySource,
    });

    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();

    const registered = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('selection-approval'),
        password: PASSWORD,
        displayName: 'Selection E2E',
      })
      .expect(201);

    const body = registered.body as SessionBody;
    context.track(body.user.id);
    token = body.accessToken;

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ message: 'Rezerviši mi taj smeštaj.' }),
    });

    await response.text();
    threadId = response.headers.get('x-thread-id') ?? '';
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  it('is waiting for an approval, and says so on that route', async () => {
    const response = await request(server)
      .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
      .set('authorization', `Bearer ${token}`)
      .expect(200);

    const { pending } = response.body as {
      pending: { toolName: string; args: Record<string, unknown> } | null;
    };

    expect(pending?.toolName).toBe(CREATE_BOOKING_TOOL_ID);
    expect(pending?.args).toMatchObject({ optionId: 'stay-lis-001' });
  });

  it('is not offered as a selection', async () => {
    const response = await request(server)
      .get(`/api/v1/agent/threads/${threadId}/pending-selection`)
      .set('authorization', `Bearer ${token}`)
      .expect(200);

    expect((response.body as PendingSelectionBody).pending).toBeNull();
  });

  /**
   * 404 rather than 400, and the distinction is honest: from the selection
   * route's point of view there is no selection pending in this conversation at
   * all. A booking is emphatically not confirmable by sending an option id.
   */
  it('cannot be answered with a selection', async () => {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat/resume`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        threadId,
        resumeData: { selectedOptionId: 'stay-lis-001' },
      }),
    });

    expect(response.status).toBe(404);
  });
});
