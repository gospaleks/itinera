import type { MockLanguageModelV3 } from 'ai/test';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { TRIPWIRE_CHUNK_TYPE } from '../src/agent';
import { createMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The scope guardrail, end to end.
 *
 * This is the layer no unit spec reaches. The processor's specs prove it aborts
 * and with what metadata; this proves the four things that only exist once the
 * abort has travelled through Mastra, `@mastra/ai-sdk`, our stream transform
 * and Express:
 *
 * 1. the refusal arrives as readable text rather than an empty message,
 * 2. the **main model is never called** — the saving the thesis claims,
 * 3. nothing is written to `mastra_messages`,
 * 4. an ordinary turn is completely unaffected.
 *
 * Both models are mocks, so nothing here measures whether a real classifier
 * judges correctly. That is `npm run eval:scope`, deliberately kept out of the
 * suite (see the eval set's own header).
 */

const PASSWORD = 'correct horse battery staple';
const REPLY = ['Rim ', 'je ', 'odlična ', 'ideja.'];

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('Agent scope guardrail (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let chatModel: MockLanguageModelV3;
  let classifier: MockLanguageModelV3;

  beforeAll(async () => {
    chatModel = createMockModel(REPLY);
    // Scripted to refuse everything. Which *messages* get refused is not what
    // this file tests — the wiring behind a refusal is.
    classifier = createMockModel(['out_of_scope sr']);

    context = await createTestApp({
      agentModel: chatModel,
      classifierModel: classifier,
    });
    server = context.app.getHttpServer();

    // A real socket: supertest buffers the body, and the stream is the subject.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('guardrail'),
        password: PASSWORD,
        displayName: 'Guardrail E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  const chat = async (accessToken: string, message: string) => {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message }),
    });

    const body = await response.text();

    return { response, body, threadId: response.headers.get('x-thread-id') };
  };

  it('answers an out-of-scope message with a fixed redirect', async () => {
    const session = await register();

    const { response, body } = await chat(
      session.accessToken,
      'Napiši mi recept za sarmu',
    );

    // A refusal is a normal, successful turn: the request was well-formed and
    // the product declined to answer it. It is not an error envelope, and it
    // could not be one anyway — the response has already begun streaming.
    expect(response.status).toBe(200);

    // The whole reason `withFixedRefusal` exists. Without it the stream carries
    // a data part and no text, and the client renders a blank reply.
    expect(body).toContain('text-delta');
    expect(body).toMatch(/putovanj/i);

    // Serbian, because the classifier said `sr` — the language token doing its
    // job across the whole chain rather than in a unit assertion.
    expect(body).not.toMatch(/I can only help with travel/);
  });

  it('never reaches the main model', async () => {
    const session = await register();
    const before = chatModel.doStreamCalls.length;

    await chat(session.accessToken, 'Koliko je 17 puta 23?');

    // The measurable result this stage exists for (plan §8): an out-of-scope
    // turn costs one Flash-Lite classification and zero main-model tokens.
    // Asserted on the call count rather than on a token total, because a call
    // that happened is unambiguous while a token count is a trace lookup that
    // can be flaky about when it is written.
    expect(chatModel.doStreamCalls.length).toBe(before);
  });

  it('keeps the tripwire part on the wire beside the text', async () => {
    const session = await register();

    const { body } = await chat(session.accessToken, 'Prevedi mi ovu pesmu');

    // Kept rather than swallowed, so the phase-4 client can render a decline
    // differently from an answer without parsing the prose.
    expect(body).toContain(TRIPWIRE_CHUNK_TYPE);
  });

  it('writes nothing to the transcript', async () => {
    const session = await register();

    // Into a thread the user already owns, rather than one this turn creates.
    // A refused first turn now has its thread withdrawn and reports no
    // `X-Thread-Id` at all, and counting rows against a null id would pass this
    // test for the wrong reason — vacuously, while asserting nothing.
    const created = await request(server)
      .post('/api/v1/agent/threads')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ title: 'Postojeći razgovor' });

    expect(created.status).toBe(201);
    const threadId = (created.body as { id: string }).id;

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: 'Objasni mi kvantnu mehaniku',
        threadId,
      }),
    });
    await response.text();

    const messages = await context.db.execute<{ count: string }>(
      sql`select count(*)::text as count from mastra_messages where thread_id = ${threadId}`,
    );

    // Mastra bails before the save step, and this stage keeps that rather than
    // persisting the exchange itself (plan stage 6, departures). Two
    // consequences worth having asserted: the refused turn does not survive a
    // reload, and off-topic text never enters the `lastMessages: 10` window the
    // model reads on every later turn.
    expect(messages.rows[0]?.count).toBe('0');
  });

  /**
   * Polls until the caller owns no threads, because the withdrawal is fired
   * unawaited after the reply has been delivered — the same shape as
   * `waitForTitle` in `agent-threads.e2e-spec.ts`, and for the same reason:
   * there is no response left to await, so the only honest observation is the
   * database.
   */
  const waitForNoThreads = async (userId: string, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      const rows = await context.db.execute<{ id: string }>(
        sql`select id from mastra_threads where "resourceId" = ${userId}`,
      );

      if (rows.rows.length === 0) {
        return;
      }

      if (Date.now() > deadline) {
        throw new Error(
          `User ${userId} still owned ${rows.rows.length} thread(s) after ${timeoutMs}ms`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  it('withdraws the thread it invented for a refused first turn', async () => {
    const session = await register();

    const { response } = await chat(session.accessToken, 'Ko je pobedio 1998?');

    // `ChatService` creates the thread before the agent runs, so a refusal used
    // to leave an empty untitled one behind — indistinguishable in the sidebar
    // from a conversation the user actually started, and permanent, since
    // nothing was persisted for a later turn to build on. It is withdrawn now
    // (plan 03 stage 0).
    await waitForNoThreads(session.user.id);

    // Withheld deliberately, and this is the half that would otherwise be a
    // regression: announcing an id that is about to be deleted hands the client
    // a thread whose next message answers 404.
    expect(response.headers.get('x-thread-id')).toBeNull();
  });

  it('keeps an existing conversation when a later turn is refused', async () => {
    const session = await register();

    const created = await request(server)
      .post('/api/v1/agent/threads')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ title: 'Rim u aprilu' });

    expect(created.status).toBe(201);
    const threadId = (created.body as { id: string }).id;

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Ko je pobedio 1998?', threadId }),
    });
    await response.text();

    // The other side of the rule. Withdrawal is scoped to a thread *this
    // request* invented; one the user owns survives an off-topic turn, keeps
    // its title, and reports its id as normal.
    expect(response.headers.get('x-thread-id')).toBe(threadId);

    const rows = await context.db.execute<{ title: string | null }>(
      sql`select title from mastra_threads where id = ${threadId}`,
    );

    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.title).toBe('Rim u aprilu');
  });

  describe('when the classifier lets the turn through', () => {
    let permissive: TestApp;
    let permissiveUrl: string;
    let permissiveServer: App;
    let permissiveChat: MockLanguageModelV3;

    beforeAll(async () => {
      permissiveChat = createMockModel(REPLY);
      permissive = await createTestApp({
        agentModel: permissiveChat,
        classifierModel: createMockModel(['in_scope sr']),
      });
      permissiveServer = permissive.app.getHttpServer();
      await permissive.app.listen(0);
      permissiveUrl = await permissive.app.getUrl();
    });

    afterAll(async () => {
      await permissive.close();
    });

    it('answers normally and persists the exchange', async () => {
      const registered = await request(permissiveServer)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('guardrail-ok'),
          password: PASSWORD,
          displayName: 'Guardrail E2E',
        });

      const session = registered.body as SessionBody;
      permissive.track(session.user.id);

      const response = await fetch(`${permissiveUrl}/api/v1/agent/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'Predloži mi tri dana u Rimu' }),
      });
      const body = await response.text();

      // The regression that would matter most: a guardrail that refuses
      // everything is indistinguishable from a broken product, and every other
      // agent spec runs through the same default `in_scope` path.
      expect(response.status).toBe(200);
      expect(body).toContain('odlična');
      expect(body).not.toContain(TRIPWIRE_CHUNK_TYPE);
      expect(permissiveChat.doStreamCalls.length).toBeGreaterThan(0);
    });
  });
});
