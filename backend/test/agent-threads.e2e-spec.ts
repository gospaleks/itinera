import type { MockLanguageModelV3 } from 'ai/test';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { createMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const PASSWORD = 'correct horse battery staple';
const REPLY = ['Rim ', 'je ', 'odlična ', 'ideja.'];
const TITLE = 'Tri dana u Rimu';

/** How long the title model takes to answer. See the note in `beforeAll`. */
const TITLE_DELAY_MS = 1000;

/** A thread id that parses as a UUID but names nothing. */
const ABSENT_THREAD_ID = '0199c0de-0000-7000-8000-00000000dead';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface ThreadBody {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ThreadListBody {
  threads: ThreadBody[];
}

interface MessagesBody {
  messages: { id: string; role: string; parts: { type: string }[] }[];
  total: number;
  page: number;
  perPage: number;
  hasMore: boolean;
}

describe('Agent threads (e2e)', () => {
  let context: TestApp;
  let server: App;
  let model: MockLanguageModelV3;

  beforeAll(async () => {
    model = createMockModel(REPLY);

    // Two mocks, deliberately. The title model is the one this suite asserts
    // on, and keeping it separate is also what stops title calls from landing
    // in `model.doStreamCalls` (test/support/test-app.ts).
    //
    // It answers slowly on purpose. `'stays deleted when the title arrives
    // after the delete'` needs the title to land *after* the delete every time,
    // not merely usually — an instant mock makes that a coin toss and the test
    // would pass against the very bug it exists to catch. Everything else here
    // reaches the title through `waitForTitle`, which polls, so the delay costs
    // those specs nothing but the wait itself.
    context = await createTestApp({
      agentModel: model,
      titleModel: createMockModel([TITLE], { generateDelayMs: TITLE_DELAY_MS }),
    });

    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('threads'),
        password: PASSWORD,
        displayName: 'Threads E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  const createThread = async (accessToken: string, title?: string) => {
    const response = await request(server)
      .post('/api/v1/agent/threads')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(title ? { title } : {});

    expect(response.status).toBe(201);

    return response.body as ThreadBody;
  };

  /** One turn, buffered — this suite never asserts on chunk boundaries. */
  const chat = async (
    accessToken: string,
    message: string,
    threadId?: string,
  ) => {
    const response = await request(server)
      .post('/api/v1/agent/chat')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(threadId ? { message, threadId } : { message });

    expect(response.status).toBe(200);

    return response.headers['x-thread-id'] as string;
  };

  const listThreads = async (accessToken: string) => {
    const response = await request(server)
      .get('/api/v1/agent/threads')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(response.status).toBe(200);

    return (response.body as ThreadListBody).threads;
  };

  /**
   * Title generation is fire-and-forget — Mastra kicks it off with `.then()`
   * after the reply is already streaming — so there is no response to await and
   * the only honest way to observe it is to poll, exactly as the mail helper
   * polls Mailpit for a message that was dispatched unawaited.
   */
  const waitForTitle = async (threadId: string, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      const rows = await context.db.execute<{ title: string | null }>(
        sql`select title from mastra_threads where id = ${threadId}`,
      );
      const title = rows.rows[0]?.title;

      if (title) {
        return title;
      }

      if (Date.now() > deadline) {
        throw new Error(`Thread ${threadId} had no title after ${timeoutMs}ms`);
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  describe('creating and listing', () => {
    it('creates an untitled thread owned by the caller', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken);

      expect(thread.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      // Null, not '': Mastra stores an untitled thread as an empty string, and
      // the mapper is what turns that into something a client can branch on.
      expect(thread.title).toBeNull();

      const rows = await context.db.execute<{ resourceId: string }>(
        sql`select "resourceId" from mastra_threads where id = ${thread.id}`,
      );
      expect(rows.rows[0]?.resourceId).toBe(session.user.id);
    });

    it('accepts a title on creation', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken, 'Zimovanje');

      expect(thread.title).toBe('Zimovanje');
    });

    it('lists only the caller’s own threads', async () => {
      const mine = await register();
      const theirs = await register();

      const own = await createThread(mine.accessToken, 'Moja nit');
      const other = await createThread(theirs.accessToken, 'Tuđa nit');

      const listed = await listThreads(mine.accessToken);
      const ids = listed.map((thread) => thread.id);

      expect(ids).toContain(own.id);
      expect(ids).not.toContain(other.id);
    });

    it('includes a thread the chat endpoint created implicitly', async () => {
      const session = await register();
      const threadId = await chat(session.accessToken, 'Zdravo');

      const ids = (await listThreads(session.accessToken)).map(
        (thread) => thread.id,
      );

      expect(ids).toContain(threadId);
    });
  });

  describe('renaming', () => {
    it('renames a thread and the list reflects it', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken);

      const response = await request(server)
        .patch(`/api/v1/agent/threads/${thread.id}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ title: 'Leto u Grčkoj' });

      expect(response.status).toBe(200);
      expect((response.body as ThreadBody).title).toBe('Leto u Grčkoj');

      const listed = await listThreads(session.accessToken);
      expect(listed.find((t) => t.id === thread.id)?.title).toBe(
        'Leto u Grčkoj',
      );
    });

    it('keeps metadata that the rename did not mention', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken);

      // `updateThread` takes `metadata` as a **required** field and the store
      // overwrites rather than merges, so a rename that forgot to pass the
      // existing value would silently erase it. Nothing this application writes
      // puts anything there yet, so the metadata is seeded directly — the point
      // is the overwrite, and Mastra's own keys are what would be lost.
      await context.db.execute(
        sql`update mastra_threads set metadata = '{"seeded":true}'::jsonb where id = ${thread.id}`,
      );

      await request(server)
        .patch(`/api/v1/agent/threads/${thread.id}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ title: 'Novo ime' })
        .expect(200);

      const after = await context.db.execute<{ metadata: string | null }>(
        sql`select metadata::text as metadata from mastra_threads where id = ${thread.id}`,
      );

      expect(JSON.parse(after.rows[0]?.metadata ?? 'null')).toEqual({
        seeded: true,
      });
    });
  });

  describe('deleting', () => {
    it('deletes the thread and every message in it', async () => {
      const session = await register();
      const threadId = await chat(session.accessToken, 'Šta da vidim u Nišu?');

      // Settling the turn first, because this test is about deleting a
      // *finished* conversation. Deleting an unfinished one is the next test,
      // and until stage 7 it produced a resurrected thread.
      await waitForTitle(threadId);

      const before = await context.db.execute<{ count: string }>(
        sql`select count(*)::text as count from mastra_messages where thread_id = ${threadId}`,
      );
      expect(Number(before.rows[0]?.count)).toBeGreaterThan(0);

      await request(server)
        .delete(`/api/v1/agent/threads/${threadId}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(204);

      // Not a foreign-key cascade: @mastra/pg deletes the messages itself, in
      // one transaction with the thread row.
      const after = await context.db.execute<{ count: string }>(
        sql`select count(*)::text as count from mastra_messages where thread_id = ${threadId}`,
      );
      expect(Number(after.rows[0]?.count)).toBe(0);

      const ids = (await listThreads(session.accessToken)).map((t) => t.id);
      expect(ids).not.toContain(threadId);
    });

    it('stays deleted when the title arrives after the delete', async () => {
      const session = await register();

      // Deleted immediately after the reply, without waiting for the title —
      // the exact window that used to resurrect the thread. Mastra wrote the
      // finished title with `memory.createThread`, whose store call is an
      // unconditional upsert, so the row came back: titled, empty, and at the
      // top of the list. `TitlesService` writes with `updateThread` instead,
      // which throws for a row that is gone (CLAUDE.md §4.5.36).
      const threadId = await chat(
        session.accessToken,
        'Idem u Rim na tri dana',
      );

      await request(server)
        .delete(`/api/v1/agent/threads/${threadId}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(204);

      // The title model is deliberately slow (`TITLE_DELAY_MS`), so the delete
      // above is guaranteed to win the race and the write that used to
      // resurrect the row is guaranteed to be attempted afterwards. Waiting
      // past that is the only honest shape here: there is no event to await for
      // something that must never happen.
      await new Promise((resolve) => setTimeout(resolve, TITLE_DELAY_MS * 3));

      const rows = await context.db.execute<{ count: string }>(
        sql`select count(*)::text as count from mastra_threads where id = ${threadId}`,
      );

      expect(rows.rows[0]?.count).toBe('0');
      expect(
        (await listThreads(session.accessToken)).map((t) => t.id),
      ).not.toContain(threadId);
    });
  });

  describe('history', () => {
    it('returns the turn as AI SDK UI messages', async () => {
      const session = await register();
      const threadId = await chat(session.accessToken, 'Idem u Rim');

      const response = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/messages`)
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(response.status).toBe(200);

      const body = response.body as MessagesBody;
      const roles = body.messages.map((message) => message.role);

      expect(roles).toContain('user');
      expect(roles).toContain('assistant');

      // The shape is the contract with the phase-4 client: parts survive
      // serialisation rather than being stripped by the response schema.
      expect(body.messages[0]?.parts[0]?.type).toBe('text');
      expect(JSON.stringify(body.messages)).toContain('Idem u Rim');
      expect(body.hasMore).toBe(false);
    });

    it('paginates backwards from the newest page', async () => {
      const session = await register();
      const threadId = await chat(session.accessToken, 'Prva poruka');

      const newest = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/messages`)
        .query({ page: 0, perPage: 1 })
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(newest.status).toBe(200);

      const first = newest.body as MessagesBody;

      expect(first.messages).toHaveLength(1);
      expect(first.perPage).toBe(1);
      expect(first.total).toBeGreaterThan(1);
      expect(first.hasMore).toBe(true);

      // Page 0 is the *newest* page, so one message deep into a two-message
      // turn is the reply, not the question. `recall` fetches newest-first and
      // reverses the page, which is the order a chat client opens on — the
      // endpoint passes it through rather than reversing it back.
      expect(first.messages[0]?.role).toBe('assistant');

      const older = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/messages`)
        .query({ page: 1, perPage: 1 })
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(older.status).toBe(200);
      expect((older.body as MessagesBody).messages[0]?.role).toBe('user');
    });

    it('rejects a perPage above the ceiling', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken);

      const response = await request(server)
        .get(`/api/v1/agent/threads/${thread.id}/messages`)
        .query({ perPage: 1000 })
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });
  });

  describe('title generation', () => {
    it('names a new thread with the lite model, without blocking the reply', async () => {
      const session = await register();
      const threadId = await chat(session.accessToken, 'Predloži mi Rim');

      expect(await waitForTitle(threadId)).toBe(TITLE);

      const listed = await listThreads(session.accessToken);
      expect(listed.find((t) => t.id === threadId)?.title).toBe(TITLE);
    });

    it('leaves a renamed thread alone', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken, 'Ime koje ostaje');

      await chat(session.accessToken, 'Predloži mi Rim', thread.id);

      // Generation runs only while the title is empty. Polling here would
      // succeed immediately on the title the user set, so the assertion has to
      // be that it *stays* that one.
      await new Promise((resolve) => setTimeout(resolve, 500));

      const listed = await listThreads(session.accessToken);
      expect(listed.find((t) => t.id === thread.id)?.title).toBe(
        'Ime koje ostaje',
      );
    });
  });

  describe('ownership', () => {
    it('refuses every route that names another user’s thread', async () => {
      const mine = await register();
      const theirs = await register();

      const thread = await createThread(theirs.accessToken, 'Tuđa nit');
      const auth = `Bearer ${mine.accessToken}`;

      const responses = await Promise.all([
        request(server)
          .get(`/api/v1/agent/threads/${thread.id}/messages`)
          .set('Authorization', auth),
        request(server)
          .patch(`/api/v1/agent/threads/${thread.id}`)
          .set('Authorization', auth)
          .send({ title: 'Preuzimam' }),
        request(server)
          .delete(`/api/v1/agent/threads/${thread.id}`)
          .set('Authorization', auth),
      ]);

      for (const response of responses) {
        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'FORBIDDEN' });
      }

      // And the refusal was real: the thread is still there, still named.
      const listed = await listThreads(theirs.accessToken);
      expect(listed.find((t) => t.id === thread.id)?.title).toBe('Tuđa nit');
    });

    it('answers 404 for a thread that does not exist', async () => {
      const session = await register();

      const response = await request(server)
        .get(`/api/v1/agent/threads/${ABSENT_THREAD_ID}/messages`)
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('answers 400 for a malformed thread id', async () => {
      const session = await register();

      const response = await request(server)
        .delete('/api/v1/agent/threads/not-a-uuid')
        .set('Authorization', `Bearer ${session.accessToken}`);

      // 400 rather than 404: the id never reaches the database, because the
      // param schema rejects it at the boundary.
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('refuses an unauthenticated caller on every route', async () => {
      // Sequential, and it must stay that way. `createTestApp` calls
      // `app.init()` and never `listen()`, so the server this drives is not
      // listening and supertest starts it per request — but only the FIRST
      // `Test` does (`supertest/lib/test.js:63`, guarded by `if (!addr)`),
      // and that same one calls `server.close()` when its response ends
      // (`:143`). Under `Promise.all` the other four are therefore using a
      // server the first will close out from under them: whichever has not
      // established its socket by then fails with `read ECONNRESET`.
      //
      // It passes locally because five sockets opened in one tick are all in
      // flight before the first completes. It failed on a CI runner, where they
      // are not. There is nothing concurrent about the claim being made here —
      // "each of these routes refuses an unauthenticated caller" — so the
      // parallelism was only ever incidental.
      const routes = [
        () => request(server).get('/api/v1/agent/threads'),
        () => request(server).post('/api/v1/agent/threads').send({}),
        () =>
          request(server)
            .patch(`/api/v1/agent/threads/${ABSENT_THREAD_ID}`)
            .send({ title: 'x' }),
        () =>
          request(server).delete(`/api/v1/agent/threads/${ABSENT_THREAD_ID}`),
        () =>
          request(server).get(
            `/api/v1/agent/threads/${ABSENT_THREAD_ID}/messages`,
          ),
      ];

      for (const call of routes) {
        const response = await call();

        expect(response.status).toBe(401);
        expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
      }
    });

    it('rejects an empty and an over-long title', async () => {
      const session = await register();
      const thread = await createThread(session.accessToken);

      for (const title of ['   ', 'x'.repeat(121)]) {
        const response = await request(server)
          .patch(`/api/v1/agent/threads/${thread.id}`)
          .set('Authorization', `Bearer ${session.accessToken}`)
          .send({ title });

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      }
    });
  });
});
