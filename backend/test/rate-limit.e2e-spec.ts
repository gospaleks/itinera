import request from 'supertest';
import type { App } from 'supertest/types';

import {
  THROTTLE_CHAT,
  THROTTLE_FORGOT_PASSWORD,
  THROTTLE_LOGIN,
} from '../src/config';
import { createMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The one spec that runs the real, documented limits.
 *
 * It gets its own file because `ThrottlerStorage` is one instance per
 * application: this app owns its own counters, so exercising them cannot poison
 * any other spec. Deliberately confined to a single route, and to a route that
 * needs no account, so it stays fast.
 */
describe('Rate limiting (e2e)', () => {
  let context: TestApp;
  let server: App;

  beforeAll(async () => {
    context = await createTestApp({ throttling: true });
    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    await context.close();
  });

  it('answers 429 with Retry-After once the login limit is spent', async () => {
    const email = uniqueEmail('throttle');
    const attempt = () =>
      request(server)
        .post('/api/v1/auth/login')
        .send({ email, password: 'wrong password entirely' });

    for (let i = 0; i < THROTTLE_LOGIN.limit; i += 1) {
      // Every one of these is a genuine failure; the limiter is what stops the
      // next one, not the credentials.
      await expect(attempt().then((r) => r.status)).resolves.toBe(401);
    }

    const blocked = await attempt();

    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: 'RATE_LIMITED' });

    // Bare `Retry-After`, not `Retry-After-<name>`. ThrottlerGuard suffixes the
    // header with the throttler's name unless it is `default`, and
    // docs/04-api-contract.md §2 promises the unsuffixed one — which is why
    // every @Throttle override targets `default`.
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  describe('forgot-password, the one limit keyed on the body', () => {
    const forget = (email: string) =>
      request(server).post('/api/v1/auth/forgot-password').send({ email });

    const spend = async (email: string) => {
      for (let i = 0; i < THROTTLE_FORGOT_PASSWORD.limit; i += 1) {
        await expect(forget(email).then((r) => r.status)).resolves.toBe(204);
      }
    };

    it('counts per address, and shares a counter across spellings', async () => {
      const email = uniqueEmail('forgot');

      // Spelled differently every time. The tracker normalises before it keys,
      // because guards run before pipes and `EmailSchema` has not lowered the
      // case yet — without that, 3 per hour would be 3 per spelling.
      await expect(forget(email).then((r) => r.status)).resolves.toBe(204);
      await expect(
        forget(email.toUpperCase()).then((r) => r.status),
      ).resolves.toBe(204);
      await expect(forget(`  ${email}  `).then((r) => r.status)).resolves.toBe(
        204,
      );

      const blocked = await forget(email);

      expect(blocked.status).toBe(429);
      expect(blocked.body).toMatchObject({ code: 'RATE_LIMITED' });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('leaves a different address unaffected from the same client', async () => {
      const spent = uniqueEmail('forgot');
      await spend(spent);
      await expect(forget(spent).then((r) => r.status)).resolves.toBe(429);

      // The discriminating assertion: same IP, same connection, different
      // address, still allowed. A per-client tracker would have blocked this,
      // and the contract publishes the limit as per email
      // (docs/04-api-contract.md §3.1).
      await expect(
        forget(uniqueEmail('forgot')).then((r) => r.status),
      ).resolves.toBe(204);
    });
  });

  describe('the chat limit, sized against the model provider', () => {
    let chatContext: TestApp;
    let chatServer: App;
    let accessToken: string;

    beforeAll(async () => {
      // Its own application, because the throttler's counters are per app and
      // this one is about to spend a whole bucket. The models are mocked as
      // everywhere else — the point is our limiter, not a real turn.
      chatContext = await createTestApp({
        throttling: true,
        agentModel: createMockModel(['ok']),
      });
      chatServer = chatContext.app.getHttpServer();

      // Exactly one account. Registration is itself capped at 5/hour per IP,
      // and this file already spends part of that bucket above, so a spec that
      // registered per turn would 429 on the wrong endpoint and look like a
      // chat-limit failure.
      const registered = await request(chatServer)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('throttle-chat'),
          password: 'correct horse battery staple',
          displayName: 'Throttle E2E',
        });

      expect(registered.status).toBe(201);

      const body = registered.body as {
        accessToken: string;
        user: { id: string };
      };

      chatContext.track(body.user.id);
      accessToken = body.accessToken;
    });

    afterAll(async () => {
      await chatContext.close();
    });

    it('answers 429 with the envelope once the chat limit is spent', async () => {
      const turn = () =>
        request(chatServer)
          .post('/api/v1/agent/chat')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({ message: 'Predloži mi nešto' });

      for (let i = 0; i < THROTTLE_CHAT.limit; i += 1) {
        await expect(turn().then((r) => r.status)).resolves.toBe(200);
      }

      const blocked = await turn();

      // The limit exists to protect the *provider's* quota, not this server:
      // one turn fans out into a scope classification, the reply, and on a
      // first message a title. Converting our 429 into Gemini's would be
      // later, less clear, and would already have spent part of a daily cap.
      expect(blocked.status).toBe(429);
      expect(blocked.body).toMatchObject({ code: 'RATE_LIMITED' });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });
  });

  it('does not rate-limit the health probes', async () => {
    // An orchestrator polls these on a schedule and reads a 429 as a failing
    // dependency, so they opt out with @SkipThrottle().
    for (let i = 0; i < THROTTLE_LOGIN.limit + 5; i += 1) {
      await request(server).get('/api/v1/health/live').expect(200);
    }
  });
});
