import { sql } from 'drizzle-orm';
import request from 'supertest';

import { createMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * A turn the provider cut short must end, not start a second request.
 *
 * **The defect this file exists for.** Mastra's terminal finish reasons are
 * `stop`, `error`, `length` and `content-filter`
 * (`@mastra/core/dist/agent-Dj30gJa3.js:22686`). Anything else — `other`, which
 * is what the AI SDK maps every unrecognised provider reason to — is read as
 * "the model has more to say", so the loop runs another step. That step has
 * nothing to append: no tool was called, so there is no tool result, and there
 * is no new user message. The provider receives a conversation whose last entry
 * is its own text, and Google answers
 * `400 Requests ending with a model turn are not supported`.
 *
 * Because that lands past `writeHead`, `AllExceptionsFilter` returns early on
 * `headersSent` (CLAUDE.md §4.5.17): the reply stops mid-sentence, the client
 * sees no error, and nothing is persisted. Observed live on 2026-08-20 — the
 * reported thread held **zero** messages.
 *
 * Deterministic here because the mock scripts the finish reason. Reproducing it
 * against a real provider means persuading Gemini to truncate, which it does
 * when it chooses and which costs daily quota to attempt.
 */

const PASSWORD = 'correct horse battery staple';

/** What a cut-short reply looks like: real text, then a stop nobody asked for. */
const TRUNCATED = [
  'Za kvalitetan obilazak Rima ',
  'bez žurbe i trke, vremenske pril',
];

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('A turn the provider cut short (e2e)', () => {
  let context: TestApp;
  let model: ReturnType<typeof createMockModel>;
  let accessToken: string;
  let threadId: string;

  beforeAll(async () => {
    model = createMockModel(TRUNCATED, {
      // The whole point of the fixture. `other` is outside
      // TERMINAL_FINISH_REASONS, so without the guard Mastra continues the loop.
      // `RECITATION` rides along as the raw value, so the shape the log path
      // reads is the shape a real occurrence would present.
      finishReason: { unified: 'other', raw: 'RECITATION' },
    });

    context = await createTestApp({ agentModel: model });

    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('truncated'),
        password: PASSWORD,
        displayName: 'Truncated Turn',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);
    accessToken = body.accessToken;
  });

  afterAll(async () => {
    await context.close();
  });

  it('ends the turn instead of sending a second, malformed request', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/agent/chat')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ message: 'Koliko dana treba za Rim u oktobru?' });

    expect(response.status).toBe(200);

    threadId = response.headers['x-thread-id'] as string;
    expect(threadId).toBeDefined();

    // The partial answer still reaches the client. Discarding it would be the
    // other way to "fix" this, and it is the wrong way — the user watched it
    // arrive.
    expect(response.text).toContain('Za kvalitetan obilazak Rima');

    /**
     * The assertion that actually encodes the fix.
     *
     * Measured with the guard removed: **5**, not 2. Every step repeats the
     * same unactionable finish, so the loop runs until `stepCountIs(5)` caps it
     * — four wasted requests, each of which a real provider answers with the
     * 400. The mock has no way to reject them, which is why the count rather
     * than an error is what this asserts.
     */
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('tells the client the turn was cut short, before the stream finishes', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/agent/chat')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ message: 'A sta sa Firencom?' });

    expect(response.status).toBe(200);

    /**
     * The whole point of the part: without it the wire is indistinguishable
     * from a normal ending — same `finish-step`, same `finish` — and the user
     * is left deciding whether the assistant is done, stuck or broken.
     */
    expect(response.text).toContain('data-turn-cut-short');
    expect(response.text).toContain('"reason":"other"');

    /**
     * **The ordering assertion, and the only way to check it.**
     *
     * The notice is enqueued when the `finish` chunk passes the transform, on
     * the strength of a signal marked by `onStepFinish`. That those two happen
     * in that order is a claim about Mastra's internals which nothing in the
     * types guarantees — so it is asserted on the bytes. A part arriving after
     * `finish` would be dropped by the SDK, silently.
     */
    const notice = response.text.indexOf('data-turn-cut-short');
    const finish = response.text.indexOf('"type":"finish"}');

    expect(notice).toBeGreaterThan(-1);
    expect(finish).toBeGreaterThan(notice);
  });

  it('persists the partial answer, so the transcript matches what was shown', async () => {
    const messages = await context.db.execute<{
      role: string;
      content: string;
    }>(
      sql`select role, content::text as content from mastra_messages
          where thread_id = ${threadId}`,
    );

    const assistant = messages.rows.filter((row) => row.role === 'assistant');

    expect(assistant).toHaveLength(1);
    expect(JSON.stringify(assistant)).toContain('Za kvalitetan obilazak Rima');
  });
});
