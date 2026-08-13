import request from 'supertest';
import type { App } from 'supertest/types';

import { GET_TRAVELER_PROFILE_TOOL_ID } from '../src/mcp';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The user-scoped profile tool, driven through a whole authenticated HTTP turn.
 *
 * **What this defends, and why nothing smaller could.** `get_traveler_profile`
 * is the first tool in this project that reads a *specific user's* row, so it is
 * the first place hard rule 4 could actually be broken rather than merely
 * asserted. The claim is that the row it reads is chosen by the JWT and by
 * nothing else — and every link in that chain is real here: a registered
 * account, a signed access token, `JwtStrategy`, `createAgentRequestContext`,
 * Mastra's `RequestContext`, the tool's `execute`, `UsersService`, and
 * PostgreSQL. A unit spec can prove the tool reads the context key; only this
 * can prove the context key holds the right user.
 *
 * **Faked:** the language model, and only it. The mock is scripted to call the
 * tool, because a real model choosing to call it would make the spec depend on a
 * networked, quota-metered, non-deterministic decision.
 *
 * The corresponding proof for the *MCP* face of the same tools — the protocol
 * handlers, the resources and the prompts — is
 * `src/mcp/travel-profile/__tests__/travel-profile.server.spec.ts`, which drives
 * a real client over an in-memory transport, and `npm run verify:mcp-server`,
 * which drives MCP Inspector against a spawned subprocess.
 */

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

async function registerUser(
  server: App,
  context: TestApp,
  prefix: string,
): Promise<SessionBody> {
  const registered = await request(server)
    .post('/api/v1/auth/register')
    .send({
      email: uniqueEmail(prefix),
      password: PASSWORD,
      displayName: 'Profile Tool E2E',
    });

  expect(registered.status).toBe(201);

  const session = registered.body as SessionBody;
  context.track(session.user.id);

  return session;
}

describe('Agent profile tool (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;

  beforeAll(async () => {
    context = await createTestApp({
      // One tool call, then an answer. The input is `{}` because the tool takes
      // none — which is itself the point: there is no argument through which a
      // model could name a user.
      agentModel: createToolCallingMockModel(
        GET_TRAVELER_PROFILE_TOOL_ID,
        JSON.stringify({}),
        ['Prema tvom profilu, ', 'planiram opušteno.'],
      ),
    });

    server = context.app.getHttpServer();

    // A real socket: supertest buffers the body, and the stream is the subject.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
  });

  afterAll(async () => {
    await context.close();
  });

  const chat = async (accessToken: string, message: string) => {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message }),
    });

    return { status: response.status, body: await response.text() };
  };

  describe('a turn that reads the caller’s saved profile', () => {
    let body: string;
    let session: SessionBody;

    beforeAll(async () => {
      session = await registerUser(server, context, 'profile-tool');

      // Written through the public HTTP route rather than seeded into the
      // table, so the spec covers the same document a user would actually have
      // produced — including the merge and the schema version the route writes.
      const saved = await request(server)
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ homeCity: 'Niš', pace: 'relaxed', interests: ['history'] });

      expect(saved.status).toBe(200);

      ({ body } = await chat(session.accessToken, 'Šta znaš o meni?'));
    });

    it('puts the tool name on the wire under its own id', () => {
      // The record key is the wire name (§4.5.40), and this tool is registered
      // under its id in `createTravelProfileTools`.
      expect(body).toContain(GET_TRAVELER_PROFILE_TOOL_ID);
    });

    it('returns the preferences this user saved', () => {
      expect(body).toContain('Niš');
      expect(body).toContain('relaxed');
      expect(body).toContain('history');
    });

    it('keeps the assistant reply', () => {
      expect(body).toContain('opušteno');
    });
  });

  describe('two users in one application', () => {
    it('never lets one caller see another’s profile', async () => {
      // The assertion the whole stage is for. Both accounts exist in the same
      // process, against the same Mastra instance and the same connection pool;
      // the only thing separating them is the token on the request.
      const alice = await registerUser(server, context, 'profile-tool-a');
      const bob = await registerUser(server, context, 'profile-tool-b');

      await request(server)
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${alice.accessToken}`)
        .send({ homeCity: 'Subotica' })
        .expect(200);

      await request(server)
        .patch('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${bob.accessToken}`)
        .send({ homeCity: 'Kragujevac' })
        .expect(200);

      const forBob = await chat(bob.accessToken, 'Šta znaš o meni?');

      expect(forBob.status).toBe(200);
      expect(forBob.body).toContain('Kragujevac');
      expect(forBob.body).not.toContain('Subotica');
    });
  });

  describe('an unauthenticated caller', () => {
    it('cannot reach the tool at all, because it cannot reach the route', async () => {
      // The tool's own `null`-caller branch is a defence against a wiring fault,
      // not the primary control. The primary control is that `POST /agent/chat`
      // is behind the global `JwtAuthGuard`, so there is no way to invoke the
      // tool without an identity in the first place.
      await request(server)
        .post('/api/v1/agent/chat')
        .send({ message: 'Šta znaš o meni?' })
        .expect(401);
    });
  });
});
