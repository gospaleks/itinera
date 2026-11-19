import request from 'supertest';

import { loadConfiguration } from '../src/config';
import { createTestApp, type TestApp } from './support/test-app';

describe('Health (e2e)', () => {
  let context: TestApp;

  beforeAll(async () => {
    context = await createTestApp();
  });

  afterAll(async () => {
    await context.close();
  });

  it('reports liveness', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/v1/health/live',
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });

  // The deploy workflow waits for this field to equal the release it just
  // deployed — that is how it tells the new container from the old one still
  // answering. Compared against the loaded configuration rather than a literal,
  // because `npm test` reads the developer's own `.env` (CLAUDE.md §4.10.12).
  it('reports which release is running', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/v1/health/live',
    );

    expect(response.body).toMatchObject({
      version: loadConfiguration().app.version,
    });
  });

  // Terminus defaults its options object as a whole, so switching its Swagger
  // off without restating `noCache` drops this header silently. A cached
  // liveness answer would let the deploy check read the previous version.
  it('is never cached', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/v1/health/live',
    );

    expect(response.headers['cache-control']).toBe(
      'no-cache, no-store, must-revalidate',
    );
  });

  it('reports readiness', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/v1/health/ready',
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });

  // Guards the error envelope itself: every failure, including one NestJS
  // raises before any controller runs, must come back in the documented shape.
  it('returns the standard error envelope for an unknown route', async () => {
    const response = await request(context.app.getHttpServer()).get(
      '/api/v1/does-not-exist',
    );

    const body = response.body as { timestamp?: unknown };

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      path: '/api/v1/does-not-exist',
    });
    expect(typeof body.timestamp).toBe('string');
  });
});
