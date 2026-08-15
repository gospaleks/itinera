import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { schema } from '../src/database';
import { LIST_PAST_TRIPS_TOOL_ID, SAVE_TRIP_TOOL_ID } from '../src/mcp';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const { trips } = schema;

/**
 * The agent's second write path, gated the same way the first is.
 *
 * **Why this is a separate file from `agent-approval.e2e-spec.ts`.** That one
 * proves the *mechanism*: suspension, the snapshot, the two stream parts, the
 * resume on a second request, and the ownership shape of the approval route.
 * None of that is re-proved here. What is new is that the mechanism composes
 * with a much larger tool — `save_trip`'s input is a nested itinerary document
 * rather than a two-key patch — and with a *real table*, so the assertions are
 * about rows in `trips` rather than about a jsonb column that already existed.
 *
 * Three things are worth an e2e and nothing smaller:
 *
 * 1. **No row exists before approval**, which is the feature.
 * 2. **`GET .../pending-approval` carries the whole proposed itinerary**, nested
 *    objects and all. `PendingApprovalSchema.args` is
 *    `z.record(z.string(), z.unknown())`, and whether a nested document survives
 *    the serialiser is a fact about `@ZodSerializerDto`, not an assumption.
 * 3. **The saved row is the caller's and is visible to `list_past_trips`**,
 *    which closes the loop the agent actually uses.
 *
 * The network is not touched: `mcpTools` defaults to the empty loader and the
 * model is a mock. The database is real, which is the point.
 */

const PASSWORD = 'correct horse battery staple';

/** What the model proposes, and what must not be written until it is approved. */
const PROPOSAL = {
  title: 'Rim, produženi vikend',
  itinerary: {
    destination: 'Rome',
    startDate: '2026-09-12',
    endDate: '2026-09-14',
    currency: 'EUR',
    days: [
      {
        day: 1,
        date: '2026-09-12',
        summary: 'Centro storico',
        items: [
          {
            title: 'Pantheon',
            startTime: '10:30',
            place: 'Piazza della Rotonda',
            lat: 41.8986,
            lon: 12.4769,
            cost: 5,
          },
        ],
      },
      { day: 2, date: '2026-09-13', items: [{ title: 'Vatican Museums' }] },
    ],
  },
} as const;

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface PendingBody {
  pending: {
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
  } | null;
}

const agentModel = () =>
  createToolCallingMockModel(SAVE_TRIP_TOOL_ID, JSON.stringify(PROPOSAL), [
    'Sačuvao sam plan. ',
    'Možeš mu se vratiti kad god hoćeš.',
  ]);

describe('Agent save_trip approval (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;

  let token: string;
  let userId: string;
  let otherToken: string;

  beforeAll(async () => {
    context = await createTestApp({ agentModel: agentModel() });

    // `fetch` rather than supertest: these responses are streams whose parts are
    // the assertion, and supertest buffers the whole body.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();

    const session = await register();
    token = session.token;
    userId = session.userId;

    otherToken = (await register()).token;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function register(): Promise<{ token: string; userId: string }> {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('savetrip'),
        password: PASSWORD,
        displayName: 'Save trip E2E',
      })
      .expect(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return { token: body.accessToken, userId: body.user.id };
  }

  async function chat(
    accessToken: string,
    message: string,
  ): Promise<{ body: string; threadId: string }> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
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

  async function answer(
    accessToken: string,
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: string }> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat/approval`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: await response.text() };
  }

  const pendingIn = async (
    accessToken: string,
    threadId: string,
  ): Promise<PendingBody> =>
    (
      await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
        .set('authorization', `Bearer ${accessToken}`)
        .expect(200)
    ).body as PendingBody;

  const rowsFor = (owner: string) =>
    context.db.select().from(trips).where(eq(trips.userId, owner));

  describe('a turn that proposes a trip', () => {
    let threadId: string;
    let body: string;

    beforeAll(async () => {
      ({ body, threadId } = await chat(
        token,
        'Napravi mi plan za dva dana u Rimu i sačuvaj ga.',
      ));
    });

    it('suspends and asks, naming the tool', () => {
      expect(body).toContain('tool-approval-request');
      expect(body).toContain('data-tool-call-approval');
      expect(body).toContain(SAVE_TRIP_TOOL_ID);
    });

    it('writes no row', async () => {
      // The assertion the gate exists for. Mastra pauses *before* `execute`, so
      // there is no window in which the insert happened and was undone.
      await expect(rowsFor(userId)).resolves.toEqual([]);
    });

    it('offers the whole proposed itinerary back, nested objects intact', async () => {
      // **The new thing this file proves.** `update_preferences` proposes a flat
      // two-key patch; this proposes a document with an array of days each
      // holding an array of items. `PendingApprovalSchema.args` is
      // `z.record(z.string(), z.unknown())`, and whether the global
      // `ZodSerializerInterceptor` passes a nested structure through untouched
      // is a fact about that schema rather than something to assume — a client
      // rendering a confirmation dialog needs every day and every stop.
      const { pending } = await pendingIn(token, threadId);

      expect(pending?.toolName).toBe(SAVE_TRIP_TOOL_ID);
      expect(pending?.args).toEqual(PROPOSAL);
    });

    it('cannot be answered by another user', async () => {
      const { status } = await answer(otherToken, {
        threadId,
        approved: true,
      });

      expect(status).toBe(403);
      await expect(rowsFor(userId)).resolves.toEqual([]);
    });
  });

  describe('declining', () => {
    let threadId: string;

    beforeAll(async () => {
      ({ threadId } = await chat(token, 'Sačuvaj mi ovaj plan za Rim.'));
    });

    it('writes nothing, and the conversation continues', async () => {
      const { status, body } = await answer(token, {
        threadId,
        approved: false,
      });

      expect(status).toBe(200);
      // The model answers rather than dead-ending: a declined call reaches it as
      // a *resolved* tool call, not an unanswered one.
      expect(body.length).toBeGreaterThan(0);

      await expect(rowsFor(userId)).resolves.toEqual([]);
    });

    it('leaves nothing pending', async () => {
      const { pending } = await pendingIn(token, threadId);

      expect(pending).toBeNull();
    });
  });

  describe('approving', () => {
    let threadId: string;

    beforeAll(async () => {
      ({ threadId } = await chat(token, 'Sačuvaj plan za Rim, molim te.'));
    });

    it('stores the row against the signed-in caller', async () => {
      const { status } = await answer(token, { threadId, approved: true });

      expect(status).toBe(200);

      const rows = await rowsFor(userId);

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        userId,
        title: PROPOSAL.title,
        // Not accepted on create and not settable by the model — the column
        // default is what decides it.
        status: 'draft',
      });
    });

    it('stores the completed document, not the sparse one the model sent', async () => {
      const rows = await rowsFor(userId);
      const itinerary = rows[0]!.itinerary as {
        schemaVersion: number;
        days: { items: { startTime: string | null }[] }[];
      };

      expect(itinerary.schemaVersion).toBe(1);
      expect(itinerary.days).toHaveLength(2);
      // `Vatican Museums` was sent with a title and nothing else; the schema's
      // defaults completed it on the way in, so a client reading it back never
      // has to distinguish "absent" from "unset".
      expect(itinerary.days[1]?.items[0]?.startTime).toBeNull();
    });

    it('shows up on the REST list with its derived fields', async () => {
      // Closing the loop across the two writers: the agent saved it, and the
      // route the frontend will use reads it back with destination, dates and
      // day count computed out of the jsonb.
      const response = await request(server)
        .get('/api/v1/trips')
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const body = response.body as {
        trips: { title: string; destination: string; dayCount: number }[];
      };

      expect(body.trips).toHaveLength(1);
      expect(body.trips[0]).toMatchObject({
        title: PROPOSAL.title,
        destination: 'Rome',
        dayCount: 2,
      });
    });

    it('is invisible to another user', async () => {
      const response = await request(server)
        .get('/api/v1/trips')
        .set('authorization', `Bearer ${otherToken}`)
        .expect(200);

      expect(response.body).toEqual({ trips: [] });
    });
  });

  describe('reading the trips back through the agent', () => {
    // A second application, because a mock model calls one tool and this needs
    // the *other* one. Same database, so it sees the row the block above saved
    // — which is what makes this the DoD's "list_past_trips returns only the
    // caller's trips" against real PostgreSQL rather than against a fake source.
    let readContext: TestApp;
    let readUrl: string;

    beforeAll(async () => {
      readContext = await createTestApp({
        agentModel: createToolCallingMockModel(LIST_PAST_TRIPS_TOOL_ID, '{}', [
          'Evo šta imaš sačuvano.',
        ]),
      });

      await readContext.app.listen(0);
      readUrl = await readContext.app.getUrl();
    }, 60_000);

    afterAll(async () => {
      await readContext.close();
    });

    const ask = async (accessToken: string): Promise<string> => {
      const response = await fetch(`${readUrl}/api/v1/agent/chat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ message: 'Šta sam sve sačuvao?' }),
      });

      expect(response.status).toBe(200);

      return response.text();
    };

    it('runs ungated, so an ordinary read is never interrupted', async () => {
      const body = await ask(token);

      // The complement of the gate: `list_past_trips` declares no
      // `requireApproval`, so the turn completes in one request. A stray flag on
      // a read tool would hand the user a confirmation dialog for asking what
      // they had saved.
      expect(body).toContain(LIST_PAST_TRIPS_TOOL_ID);
      expect(body).not.toContain('tool-approval-request');
    });

    it('shows the caller their own trip', async () => {
      const body = await ask(token);

      expect(body).toContain(PROPOSAL.title);
      expect(body).toContain('Rome');
    });

    it('shows another user nothing of it', async () => {
      // Hard rule 4, end to end and through the tool rather than the route: the
      // tool takes no input, so the only thing that can scope it is the
      // `requestContext` the JWT produced.
      //
      // Asserted against the **raw** tool output on the wire rather than the
      // sentence `toModelOutput` renders. The two are different channels:
      // `tool-output-available` carries the structured result a client renders,
      // while `toModelOutput` produces the compact text only the model ever
      // sees (CLAUDE.md §4.5.47). Keying on the sentence would have made this
      // pass or fail on prose.
      const body = await ask(otherToken);

      expect(body).not.toContain(PROPOSAL.title);
      expect(body).toContain('"trips":[]');
    });
  });
});
