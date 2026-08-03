import request from 'supertest';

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
