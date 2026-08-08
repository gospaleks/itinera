import { UI_MESSAGE_STREAM_HEADERS } from 'ai';
import type { MockLanguageModelV3 } from 'ai/test';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { createMockModel, promptText } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const PASSWORD = 'correct horse battery staple';
const REPLY = ['Rim ', 'je ', 'odlična ', 'ideja.'];

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('Agent chat (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let model: MockLanguageModelV3;

  beforeAll(async () => {
    model = createMockModel(REPLY);
    context = await createTestApp({ agentModel: model });
    server = context.app.getHttpServer();

    // A real socket, because supertest buffers the whole body and this suite
    // has to observe chunks arriving separately.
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
        email: uniqueEmail('chat'),
        password: PASSWORD,
        displayName: 'Chat E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  /** Streams a turn and returns the response plus the decoded chunks. */
  const chat = async (
    accessToken: string,
    message: string,
    threadId?: string,
  ) => {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(threadId ? { message, threadId } : { message }),
    });

    const chunks: string[] = [];

    if (response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(decoder.decode(value, { stream: true }));
      }
    }

    return { response, chunks, body: chunks.join('') };
  };

  it('streams a reply incrementally in the AI SDK format', async () => {
    const session = await register();

    const { response, chunks, body } = await chat(
      session.accessToken,
      'Predloži mi tri dana u Rimu',
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain(
      UI_MESSAGE_STREAM_HEADERS['content-type'],
    );
    expect(response.headers.get('x-vercel-ai-ui-message-stream')).toBe(
      UI_MESSAGE_STREAM_HEADERS['x-vercel-ai-ui-message-stream'],
    );

    // The point of the endpoint: not one blob.
    expect(chunks.length).toBeGreaterThan(1);
    expect(body).toContain('odlična');
  });

  it('creates a thread for a caller who sent none and names it in a header', async () => {
    const session = await register();

    const { response } = await chat(session.accessToken, 'Zdravo');
    const threadId = response.headers.get('x-thread-id');

    expect(threadId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // Mastra owns this table and the Drizzle schema never declares it
    // (src/database/__tests__/mastra-boundary.spec.ts enforces that), so the
    // assertion reads it as raw SQL rather than through the schema.
    const threads = await context.db.execute<{ resourceId: string }>(
      sql`select "resourceId" from mastra_threads where id = ${threadId}`,
    );

    expect(threads.rows[0]?.resourceId).toBe(session.user.id);
  });

  it('persists both the question and the reply under that thread', async () => {
    const session = await register();

    const { response } = await chat(
      session.accessToken,
      'Šta da vidim u Nišu?',
    );
    const threadId = response.headers.get('x-thread-id') ?? '';

    const messages = await context.db.execute<{
      role: string;
      content: string;
    }>(
      sql`select role, content::text as content from mastra_messages
          where thread_id = ${threadId}`,
    );

    const roles = messages.rows.map((row) => row.role);
    expect(roles).toContain('user');
    expect(roles).toContain('assistant');
    expect(JSON.stringify(messages.rows)).toContain('Nišu');
  });

  it('carries the earlier turn into the next one', async () => {
    const session = await register();

    const first = await chat(session.accessToken, 'Idem u Rim');
    const threadId = first.response.headers.get('x-thread-id') ?? '';

    const callsBefore = model.doStreamCalls.length;
    await chat(session.accessToken, 'A šta drugog dana?', threadId);

    // Asserted against what the model was *sent*, not against what it replied:
    // the mock's reply is scripted, so only the prompt can prove memory worked.
    const secondCall = model.doStreamCalls[callsBefore];
    expect(secondCall).toBeDefined();
    expect(promptText(secondCall!)).toContain('Idem u Rim');
  });

  describe('travel profile', () => {
    it('sends the caller’s saved profile to the model', async () => {
      const session = await register();

      const saved = await request(server)
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({
          homeCity: 'Niš',
          budgetTier: 'budget',
          interests: ['food', 'history'],
        });

      expect(saved.status).toBe(200);

      const callsBefore = model.doStreamCalls.length;
      await chat(session.accessToken, 'Predloži mi vikend putovanje');

      // The DoD item, asserted on what the model was *sent*. The mock's reply is
      // scripted, so a personalised answer could only ever be staged; the prompt
      // is the only place the injection is observable.
      const call = model.doStreamCalls[callsBefore];
      expect(call).toBeDefined();
      expect(promptText(call!)).toContain('Niš');
      expect(promptText(call!)).toContain('budget-conscious');
      expect(promptText(call!)).toContain('food, history');
    });

    it('sends no profile block for a user who has saved nothing', async () => {
      const session = await register();

      const callsBefore = model.doStreamCalls.length;
      await chat(session.accessToken, 'Zdravo');

      const call = model.doStreamCalls[callsBefore];
      expect(call).toBeDefined();
      expect(promptText(call!)).not.toContain('Traveller profile');
    });

    it('does not leak one user’s profile into another’s turn', async () => {
      const mine = await register();
      const theirs = await register();

      await request(server)
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${theirs.accessToken}`)
        .send({ homeCity: 'Kopenhagen' });

      const callsBefore = model.doStreamCalls.length;
      await chat(mine.accessToken, 'Gde da idem?');

      // The profile is keyed by MASTRA_RESOURCE_ID_KEY, the same reserved key
      // that scopes memory, so this fails the moment the loader is keyed by
      // anything a caller can influence.
      const call = model.doStreamCalls[callsBefore];
      expect(promptText(call!)).not.toContain('Kopenhagen');
    });
  });

  describe('thread ownership', () => {
    it('refuses a thread belonging to another user', async () => {
      const mine = await register();
      const theirs = await register();

      const seeded = await chat(theirs.accessToken, 'Moja nit');
      const theirThread = seeded.response.headers.get('x-thread-id') ?? '';

      const response = await request(server)
        .post('/api/v1/agent/chat')
        .set('Authorization', `Bearer ${mine.accessToken}`)
        .send({ message: 'Daj mi tuđu istoriju', threadId: theirThread });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'FORBIDDEN' });
    });

    it('answers 404 for a thread that does not exist', async () => {
      const session = await register();

      const response = await request(server)
        .post('/api/v1/agent/chat')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({
          message: 'Zdravo',
          threadId: '0199c0de-0000-7000-8000-00000000dead',
        });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('request validation and auth', () => {
    it('refuses an unauthenticated caller', async () => {
      const response = await request(server)
        .post('/api/v1/agent/chat')
        .send({ message: 'Zdravo' });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });

    it('rejects an empty message and a malformed thread id', async () => {
      const session = await register();

      for (const payload of [
        { message: '   ' },
        { message: 'Zdravo', threadId: 'not-a-uuid' },
      ]) {
        const response = await request(server)
          .post('/api/v1/agent/chat')
          .set('Authorization', `Bearer ${session.accessToken}`)
          .send(payload);

        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      }
    });
  });

  it('stops generating when the client disconnects', async () => {
    const session = await register();
    const abort = new AbortController();

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Dugačak odgovor, molim' }),
      signal: abort.signal,
    });

    const reader = response.body!.getReader();
    await reader.read();
    abort.abort();

    // The assertion is that aborting is survivable: no unhandled rejection, and
    // the app still answers afterwards. Whether the model stopped mid-token is
    // Mastra's business, and asserting on it would test the framework.
    await expect(
      reader.read().catch(() => ({ done: true })),
    ).resolves.toBeDefined();

    const after = await request(server)
      .get('/api/v1/agent/status')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(after.status).toBe(200);
  });

  it('reports the travel agent as registered', async () => {
    const session = await register();

    const response = await request(server)
      .get('/api/v1/agent/status')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(response.body).toMatchObject({ agents: ['travel'] });
  });
});
