import request from 'supertest';
import type { App } from 'supertest/types';

import { loadConfiguration } from '../src/config';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface StatusBody {
  resourceId: string;
  agents: string[];
  capabilities: { maps: boolean; supply: boolean };
}

describe('Agent (e2e)', () => {
  let context: TestApp;
  let server: App;

  beforeAll(async () => {
    context = await createTestApp();
    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('agent'),
        password: PASSWORD,
        displayName: 'Agent E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  it('refuses an unauthenticated caller', async () => {
    const response = await request(server).get('/api/v1/agent/status');

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
      path: '/api/v1/agent/status',
    });
  });

  it('resolves the caller identity through the Mastra request context', async () => {
    const session = await register();

    const response = await request(server)
      .get('/api/v1/agent/status')
      .set('Authorization', `Bearer ${session.accessToken}`);

    const body = response.body as StatusBody;

    expect(response.status).toBe(200);
    expect(body.resourceId).toBe(session.user.id);
    // Empty until stage 2 registers the travel agent. Asserted as an array
    // rather than as [] so that stage does not have to edit this spec.
    expect(Array.isArray(body.agents)).toBe(true);
  });

  it('ignores an identity planted in the query or the body', async () => {
    // CLAUDE.md hard rule 4. `createAgentRequestContext` takes only the
    // verified user, so there is no parameter for these values to reach — this
    // asserts that end to end rather than trusting the signature.
    const mine = await register();
    const theirs = await register();

    const response = await request(server)
      .get('/api/v1/agent/status')
      .set('Authorization', `Bearer ${mine.accessToken}`)
      .query({ resourceId: theirs.user.id, userId: theirs.user.id })
      .send({ resourceId: theirs.user.id, userId: theirs.user.id });

    const body = response.body as StatusBody;

    expect(response.status).toBe(200);
    expect(body.resourceId).toBe(mine.user.id);
    expect(body.resourceId).not.toBe(theirs.user.id);
    // The response schema strips whatever it does not declare, so a spoofed
    // field cannot be echoed back either. Asserted as the **exact** key set
    // rather than as "does not contain userId", because that is what makes it a
    // test of the serialiser instead of a test of two names somebody thought of.
    expect(Object.keys(body).sort()).toEqual([
      'agents',
      'capabilities',
      'resourceId',
    ]);
  });

  it('reports what the deployment can do, from configuration', async () => {
    const session = await register();

    const body = (
      await request(server)
        .get('/api/v1/agent/status')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(200)
    ).body as StatusBody;

    // Booleans, always both present. A client that could not tell "off" from
    // "an older server that does not say" would have to guess, and both guesses
    // are wrong somewhere — so the schema makes them required and a server that
    // omits one fails serialisation here rather than confusing a client there.
    expect(Object.keys(body.capabilities).sort()).toEqual(['maps', 'supply']);

    // Compared against configuration rather than against a fixed `false`, and
    // the first draft learned why the hard way: it asserted `maps: false` on
    // the reasoning that the suite has no Mapbox server. It has no *server* —
    // `mcpTools` is overridden to the empty loader — but `npm test` loads the
    // same `.env` as development, so on a machine with a token configured the
    // assertion failed. A test whose result depends on whose laptop it runs on
    // is worse than no test.
    //
    // What is worth asserting is the **mapping**: the value the route reports
    // is the value configuration holds, which is what makes this route usable
    // as a capability probe. Deriving it from a *resolved tool set* instead is
    // what this design rejects — on a cold process that spawns
    // `npx @mapbox/mcp-server` and waits for a registry download
    // (CLAUDE.md §4.6.15), so a client polling status at boot would pay minutes
    // for a boolean.
    const config = loadConfiguration();

    expect(body.capabilities).toEqual({
      maps: config.mcp.mapboxToken !== undefined,
      supply: config.supply.provider !== 'off',
    });
  });

  it('gives two callers two identities', async () => {
    const first = await register();
    const second = await register();

    const [firstResponse, secondResponse] = await Promise.all([
      request(server)
        .get('/api/v1/agent/status')
        .set('Authorization', `Bearer ${first.accessToken}`),
      request(server)
        .get('/api/v1/agent/status')
        .set('Authorization', `Bearer ${second.accessToken}`),
    ]);

    expect((firstResponse.body as StatusBody).resourceId).toBe(first.user.id);
    expect((secondResponse.body as StatusBody).resourceId).toBe(second.user.id);
  });

  describe('with the agent module loaded', () => {
    // The regression the abandoned `MastraModule` mount would have caused: its
    // catch-all `@All('*')` registers at the global prefix and answers every
    // path under it. These assertions are close to vacuous with first-party
    // controllers, which is exactly the point of choosing them
    // (docs/adr/0002-first-party-agent-http-surface.md).
    it('leaves the existing routes resolving', async () => {
      const session = await register();

      await request(server).get('/api/v1/health/live').expect(200);
      await request(server)
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(200);
    });

    it('leaves unknown routes answering the standard 404 envelope', async () => {
      const unknown = await request(server).get('/api/v1/does-not-exist');

      expect(unknown.status).toBe(404);
      expect(unknown.body).toMatchObject({ code: 'NOT_FOUND' });
    });

    it('does not mount a wildcard under /agent', async () => {
      const session = await register();

      const response = await request(server)
        .get('/api/v1/agent/not-a-route')
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
    });
  });
});
