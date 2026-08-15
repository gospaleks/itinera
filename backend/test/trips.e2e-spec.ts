import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { schema } from '../src/database';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

const { trips } = schema;

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

/** The plan every spec here saves, unless it is testing a rejection. */
const ITINERARY = {
  destination: 'Rome',
  startDate: '2026-09-12',
  endDate: '2026-09-14',
  currency: 'EUR',
  days: [
    {
      day: 1,
      date: '2026-09-12',
      summary: 'Centro storico',
      items: [
        {
          title: 'Pantheon',
          startTime: '10:30',
          place: 'Piazza della Rotonda',
          lat: 41.8986,
          lon: 12.4769,
          cost: 5,
        },
      ],
    },
    { day: 2, date: '2026-09-13', items: [{ title: 'Vatican Museums' }] },
  ],
};

/**
 * The `/trips` route family against real PostgreSQL.
 *
 * **What this defends that the unit specs cannot.** The SQL: `uuidv7()` primary
 * keys, the `trip_status` enum, the `on delete cascade` from `users`, and above
 * all the derived summary columns — `destination`, `startDate`, `endDate` and
 * `dayCount` are computed out of the jsonb document by PostgreSQL, and there are
 * deliberately no columns holding them (see the note on the `trips` table). A
 * fake repository would happily return whatever a spec wrote.
 *
 * And ownership end to end: 403 for another user's trip, 404 for one that does
 * not exist, with two real accounts in one application.
 */
describe('Trips (e2e)', () => {
  let context: TestApp;
  let server: App;

  beforeAll(async () => {
    context = await createTestApp();
    server = context.app.getHttpServer();
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async (prefix = 'trips') => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail(prefix),
        password: PASSWORD,
        displayName: 'Trips E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  const auth = (accessToken: string) => `Bearer ${accessToken}`;

  const save = async (accessToken: string, title = 'Rim, septembar') => {
    const response = await request(server)
      .post('/api/v1/trips')
      .set('Authorization', auth(accessToken))
      .send({ title, itinerary: ITINERARY });

    expect(response.status).toBe(201);

    return response.body as { id: string; title: string; status: string };
  };

  describe('POST /trips', () => {
    it('stores the plan and answers it in full', async () => {
      const session = await register();

      const response = await request(server)
        .post('/api/v1/trips')
        .set('Authorization', auth(session.accessToken))
        .send({ title: 'Rim, septembar', itinerary: ITINERARY });

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        title: 'Rim, septembar',
        // A new trip is always a draft: `status` is not accepted on create, so
        // nothing can mark a plan `completed` on the way in.
        status: 'draft',
        itinerary: { destination: 'Rome', schemaVersion: 1 },
      });
    });

    it('completes a sparse itinerary rather than storing it sparse', async () => {
      const session = await register();

      const response = await request(server)
        .post('/api/v1/trips')
        .set('Authorization', auth(session.accessToken))
        .send({ title: 'Minimal', itinerary: { destination: 'Ohrid' } });

      expect(response.status).toBe(201);
      // Dense everywhere, exactly as the preferences document is: an unset
      // scalar is `null` and an unset list `[]`, never absent, so a client never
      // has to distinguish the two.
      expect(response.body).toMatchObject({
        itinerary: {
          schemaVersion: 1,
          destination: 'Ohrid',
          startDate: null,
          endDate: null,
          currency: null,
          days: [],
        },
      });
    });

    it('rejects a field the itinerary schema does not declare', async () => {
      const session = await register();

      const response = await request(server)
        .post('/api/v1/trips')
        .set('Authorization', auth(session.accessToken))
        .send({
          title: 'Rim',
          itinerary: { destination: 'Rome', budgetInEuros: 500 },
        });

      expect(response.status).toBe(400);
      expect((response.body as { code: string }).code).toBe(
        'VALIDATION_FAILED',
      );
    });

    it('rejects a body carrying a userId', async () => {
      // Hard rule 4 at the HTTP boundary. `strictObject` means the field is an
      // error rather than a silently ignored one, so a client cannot even
      // *appear* to write against somebody else's account.
      const session = await register();

      const response = await request(server)
        .post('/api/v1/trips')
        .set('Authorization', auth(session.accessToken))
        .send({
          title: 'Rim',
          itinerary: ITINERARY,
          userId: '0199f2f0-0000-7000-8000-000000000009',
        });

      expect(response.status).toBe(400);
    });

    it('rejects a status supplied on create', async () => {
      const session = await register();

      const response = await request(server)
        .post('/api/v1/trips')
        .set('Authorization', auth(session.accessToken))
        .send({ title: 'Rim', itinerary: ITINERARY, status: 'completed' });

      expect(response.status).toBe(400);
    });

    it('needs authentication', async () => {
      const response = await request(server)
        .post('/api/v1/trips')
        .send({ title: 'Rim', itinerary: ITINERARY });

      expect(response.status).toBe(401);
    });
  });

  describe('GET /trips', () => {
    it('derives destination, dates and length from the stored document', async () => {
      // **The assertion this file exists for.** There are no `destination`,
      // `start_date` or `end_date` columns; the repository reads all three out
      // of the jsonb with `->>` and counts the days with
      // `jsonb_array_length`. If somebody later "helpfully" adds columns, this
      // keeps passing — but it is the check that proves the derivation works at
      // all, which is what let the columns be left out.
      const session = await register();
      await save(session.accessToken);

      const response = await request(server)
        .get('/api/v1/trips')
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(200);

      const body = response.body as {
        trips: {
          destination: string;
          startDate: string;
          endDate: string;
          dayCount: number;
          itinerary?: unknown;
        }[];
      };

      expect(body.trips).toHaveLength(1);
      expect(body.trips[0]).toMatchObject({
        destination: 'Rome',
        startDate: '2026-09-12',
        endDate: '2026-09-14',
        dayCount: 2,
      });
    });

    it('leaves the itinerary body out of a list row', async () => {
      // A list of twenty trips must not ship twenty full plans to draw twenty
      // lines of text, and `@ZodSerializerDto` is the mechanism: the summary
      // schema does not declare `itinerary`, so it is stripped.
      const session = await register();
      await save(session.accessToken);

      const response = await request(server)
        .get('/api/v1/trips')
        .set('Authorization', auth(session.accessToken));

      const body = response.body as { trips: Record<string, unknown>[] };
      expect(body.trips[0]).not.toHaveProperty('itinerary');
    });

    it('answers an empty list for an account with no trips', async () => {
      const session = await register();

      const response = await request(server)
        .get('/api/v1/trips')
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ trips: [] });
    });

    it('shows one user nothing of another’s', async () => {
      const owner = await register('trips-owner');
      const stranger = await register('trips-stranger');

      await save(owner.accessToken, 'Owner’s trip');

      const response = await request(server)
        .get('/api/v1/trips')
        .set('Authorization', auth(stranger.accessToken));

      expect(response.body).toEqual({ trips: [] });
    });

    it('returns the newest first', async () => {
      const session = await register();

      await save(session.accessToken, 'First');
      await save(session.accessToken, 'Second');

      const response = await request(server)
        .get('/api/v1/trips')
        .set('Authorization', auth(session.accessToken));

      const body = response.body as { trips: { title: string }[] };
      expect(body.trips.map((trip) => trip.title)).toEqual(['Second', 'First']);
    });
  });

  describe('GET /trips/{id}', () => {
    it('answers the whole plan', async () => {
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .get(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: created.id,
        itinerary: { destination: 'Rome', days: [{ day: 1 }, { day: 2 }] },
      });
    });

    it('answers 403 for another user’s trip', async () => {
      // Not 404. The same distinction `/agent/threads/{id}` makes, and it is
      // deliberate: trip ids are UUIDv7, so collapsing it would buy no secrecy
      // an attacker could not already assume and would cost every honest client
      // a legible error.
      const owner = await register('trips-owner');
      const stranger = await register('trips-stranger');
      const created = await save(owner.accessToken);

      const response = await request(server)
        .get(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(stranger.accessToken));

      expect(response.status).toBe(403);
      expect((response.body as { code: string }).code).toBe('FORBIDDEN');
    });

    it('answers 404 for a trip that does not exist', async () => {
      const session = await register();

      const response = await request(server)
        .get('/api/v1/trips/0198f2c1-4a10-7b3e-9c22-6f1d4a8effff')
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(404);
    });

    it('answers 400 for an id that is not a uuid', async () => {
      const session = await register();

      const response = await request(server)
        .get('/api/v1/trips/not-a-uuid')
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(400);
    });
  });

  describe('PATCH /trips/{id}', () => {
    it('renames a trip and moves its status', async () => {
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .patch(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken))
        .send({ title: 'Rim, novi naziv', status: 'planned' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        title: 'Rim, novi naziv',
        status: 'planned',
        // Untouched, which is the point of the next assertion too.
        itinerary: { destination: 'Rome' },
      });
    });

    it('refuses to rewrite the itinerary', async () => {
      // **The write model in one assertion.** There is exactly one way the plan
      // inside a trip changes: the agent proposes a new one and the user
      // approves it through `POST /agent/chat/approval`. A PATCH that could
      // rewrite `itinerary` would be a second door into the same document that
      // skips the approval gate.
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .patch(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken))
        .send({ itinerary: { destination: 'Somewhere else' } });

      expect(response.status).toBe(400);
    });

    it('rejects an empty body', async () => {
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .patch(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken))
        .send({});

      expect(response.status).toBe(400);
    });

    it('rejects a status outside the enum', async () => {
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .patch(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken))
        .send({ status: 'imminent' });

      expect(response.status).toBe(400);
    });

    it('answers 403 for another user’s trip', async () => {
      const owner = await register('trips-owner');
      const stranger = await register('trips-stranger');
      const created = await save(owner.accessToken);

      const response = await request(server)
        .patch(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(stranger.accessToken))
        .send({ title: 'Mine now' });

      expect(response.status).toBe(403);
    });
  });

  describe('DELETE /trips/{id}', () => {
    it('removes the row', async () => {
      const session = await register();
      const created = await save(session.accessToken);

      const response = await request(server)
        .delete(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(204);

      const rows = await context.db
        .select({ id: trips.id })
        .from(trips)
        .where(eq(trips.id, created.id));

      expect(rows).toEqual([]);
    });

    it('answers 404 for a trip that does not exist', async () => {
      // Rather than succeeding silently: the caller asked about a specific plan,
      // and a 204 would let a client believe it removed one that was never there.
      const session = await register();

      const response = await request(server)
        .delete('/api/v1/trips/0198f2c1-4a10-7b3e-9c22-6f1d4a8effff')
        .set('Authorization', auth(session.accessToken));

      expect(response.status).toBe(404);
    });

    it('answers 403 for another user’s trip, and leaves it there', async () => {
      const owner = await register('trips-owner');
      const stranger = await register('trips-stranger');
      const created = await save(owner.accessToken);

      const response = await request(server)
        .delete(`/api/v1/trips/${created.id}`)
        .set('Authorization', auth(stranger.accessToken));

      expect(response.status).toBe(403);

      const rows = await context.db
        .select({ id: trips.id })
        .from(trips)
        .where(eq(trips.id, created.id));

      expect(rows).toHaveLength(1);
    });
  });
});
