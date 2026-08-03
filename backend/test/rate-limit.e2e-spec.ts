import request from 'supertest';
import type { App } from 'supertest/types';

import { THROTTLE_LOGIN } from '../src/config';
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

  it('does not rate-limit the health probes', async () => {
    // An orchestrator polls these on a schedule and reads a 429 as a failing
    // dependency, so they opt out with @SkipThrottle().
    for (let i = 0; i < THROTTLE_LOGIN.limit + 5; i += 1) {
      await request(server).get('/api/v1/health/live').expect(200);
    }
  });
});
