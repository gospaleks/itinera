import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { schema } from '../src/database';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const { travelProfiles } = schema;

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('Users preferences (e2e)', () => {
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
        email: uniqueEmail('prefs'),
        password: PASSWORD,
        displayName: 'Prefs E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  const read = (accessToken: string) =>
    request(server)
      .get('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${accessToken}`);

  const patch = (accessToken: string, payload: unknown) =>
    request(server)
      .patch('/api/v1/users/me/preferences')
      .set('Authorization', `Bearer ${accessToken}`)
      .send(payload);

  describe('GET /users/me/preferences', () => {
    it('answers the empty document for a fresh account', async () => {
      const session = await register();

      const response = await read(session.accessToken);

      expect(response.status).toBe(200);
      // Not a 404 and not `{}`: the profile row exists from registration, and
      // every field is present so a client can render a form from one response.
      expect(response.body).toEqual({
        schemaVersion: 1,
        homeCity: null,
        homeAirport: null,
        budgetTier: null,
        currency: null,
        interests: [],
        pace: null,
        mornings: null,
        dietary: [],
        accommodationType: null,
        mobility: null,
        avoid: [],
      });
    });

    it('refuses an unauthenticated caller', async () => {
      const response = await request(server).get(
        '/api/v1/users/me/preferences',
      );

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  describe('PATCH /users/me/preferences', () => {
    it('round-trips a full profile through the database', async () => {
      const session = await register();

      const written = await patch(session.accessToken, {
        homeCity: 'Niš',
        homeAirport: 'ini',
        budgetTier: 'mid',
        currency: 'eur',
        interests: ['food', 'history', 'nature'],
        pace: 'relaxed',
        mornings: 'late',
        dietary: ['vegetarian'],
        accommodationType: 'apartment',
        mobility: 'moderate',
        avoid: ['gužve'],
      });

      expect(written.status).toBe(200);
      // Normalised by the schema on the way in, so the response and the stored
      // document both carry the upper-cased codes rather than what was sent.
      expect(written.body).toMatchObject({
        homeAirport: 'INI',
        currency: 'EUR',
      });

      const readBack = await read(session.accessToken);
      expect(readBack.body).toEqual(written.body);

      const [profile] = await context.db
        .select()
        .from(travelProfiles)
        .where(eq(travelProfiles.userId, session.user.id))
        .limit(1);

      expect(profile?.preferences).toEqual(written.body);
    });

    it('merges rather than replaces', async () => {
      const session = await register();
      await patch(session.accessToken, { homeCity: 'Niš', budgetTier: 'mid' });

      const response = await patch(session.accessToken, { pace: 'packed' });

      expect(response.body).toMatchObject({
        homeCity: 'Niš',
        budgetTier: 'mid',
        pace: 'packed',
      });
    });

    it('clears a field with null and a list with an empty array', async () => {
      const session = await register();
      await patch(session.accessToken, {
        homeCity: 'Niš',
        interests: ['food'],
      });

      const response = await patch(session.accessToken, {
        homeCity: null,
        interests: [],
      });

      expect(response.body).toMatchObject({ homeCity: null, interests: [] });
    });

    it('rejects an empty patch rather than answering a 200 that did nothing', async () => {
      const session = await register();

      const response = await patch(session.accessToken, {});

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('rejects an unknown field instead of silently dropping it', async () => {
      const session = await register();

      const response = await patch(session.accessToken, {
        favouriteColour: 'blue',
      });

      // The closed schema is the contract phase 3's `update_preferences` tool
      // will be written against; stripping would let a caller believe it saved
      // something it did not.
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('refuses to let a client write schemaVersion', async () => {
      const session = await register();

      const response = await patch(session.accessToken, { schemaVersion: 2 });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('reports which field failed', async () => {
      const session = await register();

      const response = await patch(session.accessToken, {
        budgetTier: 'luxury',
      });

      const body = response.body as {
        code: string;
        details?: { field: string }[];
      };

      expect(response.status).toBe(400);
      expect(body.code).toBe('VALIDATION_FAILED');
      expect(body.details?.map((detail) => detail.field)).toContain(
        'budgetTier',
      );
    });

    it('rejects a code that is not three letters', async () => {
      const session = await register();

      const response = await patch(session.accessToken, {
        homeAirport: 'BEOGRAD',
      });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('keeps one account’s profile out of another’s', async () => {
      const mine = await register();
      const theirs = await register();

      await patch(mine.accessToken, { homeCity: 'Niš' });
      await patch(theirs.accessToken, { homeCity: 'Kopenhagen' });

      // The user id comes from the verified token and from nothing else, so
      // there is no parameter either caller could aim at the other's row.
      expect((await read(mine.accessToken)).body).toMatchObject({
        homeCity: 'Niš',
      });
      expect((await read(theirs.accessToken)).body).toMatchObject({
        homeCity: 'Kopenhagen',
      });
    });

    it('refuses an unauthenticated caller', async () => {
      const response = await request(server)
        .patch('/api/v1/users/me/preferences')
        .send({ homeCity: 'Niš' });

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    });
  });

  it('leaves the account routes answering their own shape', async () => {
    const session = await register();
    await patch(session.accessToken, { homeCity: 'Niš' });

    const me = await request(server)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    // Preferences live on their own routes on purpose: the account shape is not
    // the agent's context, and /users/me is called far more often than the
    // profile changes (docs/04-api-contract.md §4).
    expect(me.status).toBe(200);
    expect(me.body).not.toHaveProperty('preferences');
  });
});
