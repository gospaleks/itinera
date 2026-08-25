import request from 'supertest';
import type { App } from 'supertest/types';

import { BookingsService } from '../src/modules/bookings';
import { createSimulatedSupplySource, type StayOption } from '../src/mcp';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The bookings REST surface, and the expiry rule underneath it.
 *
 * **What only an e2e can prove here is the expiry**, because it is a property of
 * the SQL rather than of the TypeScript around it: `expireDueHolds` is one
 * conditional `UPDATE` that both decides and writes, and a unit test against a
 * fake repository would be testing the fake. The clock is a parameter
 * throughout, so the fifteen-minute window is crossed by arithmetic rather than
 * by waiting — which is the whole reason `now` is passed rather than read.
 *
 * `BookingsService` is driven directly for the write side, because **there is no
 * `POST /bookings` and that absence is deliberate**: a booking takes exactly one
 * path into existence, through the approval-gated tool. A spec needing a row has
 * to use the service, which is also a reminder of why the surface looks like
 * this.
 */

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface BookingListBody {
  bookings: {
    id: string;
    status: string;
    optionName: string | null;
    optionKind: string | null;
    optionDestination: string | null;
    tripId: string | null;
    total: number;
    expiresAt: string | null;
  }[];
}

describe('Bookings (e2e)', () => {
  let context: TestApp;
  let server: App;
  let bookings: BookingsService;

  let token: string;
  let userId: string;
  let otherToken: string;

  /** A real catalogue option, so the snapshot stored is a real one. */
  let option: StayOption;

  beforeAll(async () => {
    context = await createTestApp();
    server = context.app.getHttpServer();
    bookings = context.app.get(BookingsService);

    ({ token, userId } = await register('bookings'));
    ({ token: otherToken } = await register('bookings-other'));

    // Straight from the seeded catalogue rather than hand-written: the snapshot
    // a booking stores has to be a document `StayOptionSchema` accepts, and a
    // fixture that drifted from the real shape would make every read here pass
    // against something the application never produces.
    const source = createSimulatedSupplySource({ seed: 42 });
    const [found] = await source.searchStays(
      { now: new Date('2026-09-01T09:00:00.000Z'), currency: 'EUR' },
      {
        destination: 'Lisbon',
        checkIn: '2026-10-10',
        nights: 3,
        guests: 2,
      },
    );

    if (!found) {
      throw new Error('the catalogue returned nothing for the fixture query');
    }

    option = found;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function register(
    prefix: string,
  ): Promise<{ token: string; userId: string }> {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail(prefix),
        password: PASSWORD,
        displayName: 'Bookings E2E',
      })
      .expect(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return { token: body.accessToken, userId: body.user.id };
  }

  /** A row, written the only way one can be written. */
  async function seed(
    overrides: {
      status?: 'held' | 'confirmed';
      expiresAt?: string | null;
      tripId?: string | null;
      owner?: string;
    } = {},
  ) {
    const row = await bookings.create(overrides.owner ?? userId, {
      option,
      optionId: option.id,
      checkIn: '2026-10-10',
      nights: 3,
      guests: 2,
      total: option.total,
      currency: option.currency,
      status: overrides.status ?? 'confirmed',
      expiresAt: overrides.expiresAt ?? null,
      tripId: overrides.tripId ?? null,
    });

    if (!row) {
      throw new Error('the fixture booking was not written');
    }

    return row;
  }

  describe('GET /bookings', () => {
    it('lists the caller’s bookings with the option read out of the snapshot', async () => {
      const created = await seed();

      const response = await request(server)
        .get('/api/v1/bookings')
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const body = response.body as BookingListBody;
      const row = body.bookings.find((b) => b.id === created.id);

      expect(row).toBeDefined();
      expect(row?.status).toBe('confirmed');
      // Derived in SQL with `->>`, never stored in a column of its own.
      expect(row?.optionName).toBe(option.name);
      expect(row?.optionKind).toBe(option.kind);
      expect(row?.total).toBe(option.total);
      // **The city, and it is only on the summary.** `StayOptionCard` has no
      // destination — a card is rendered in a conversation that has just named
      // one — so a booking list is the one place that has to read it back out of
      // the stored `StayOption`. Without it a row says "Alfama" and never Lisbon.
      expect(row?.optionDestination).toBe(option.destinationName);
    });

    /**
     * The list is a *summary*: it carries the three fields a card needs and not
     * the whole snapshot, so twenty bookings do not ship twenty option
     * documents. It is also what keeps one unreadable snapshot from taking the
     * list down, since nothing on this path parses one.
     */
    it('does not ship the whole option document in a list row', async () => {
      await seed();

      const response = await request(server)
        .get('/api/v1/bookings')
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const [row] = (response.body as BookingListBody).bookings;

      expect(row).not.toHaveProperty('option');
      expect(row).not.toHaveProperty('optionSnapshot');
      // And never the owner: a response is not the place to learn whose row it is.
      expect(row).not.toHaveProperty('userId');
    });

    it('shows the caller nothing of another traveller’s', async () => {
      const mine = await seed();

      const response = await request(server)
        .get('/api/v1/bookings')
        .set('authorization', `Bearer ${otherToken}`)
        .expect(200);

      const ids = (response.body as BookingListBody).bookings.map((b) => b.id);

      expect(ids).not.toContain(mine.id);
    });
  });

  describe('GET /bookings/{id}', () => {
    it('carries the option exactly as it was when reserved', async () => {
      const created = await seed();

      const response = await request(server)
        .get(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const body = response.body as {
        id: string;
        option: Record<string, unknown>;
      };

      expect(body.id).toBe(created.id);
      expect(body.option).toMatchObject({
        id: option.id,
        name: option.name,
        pricePerNight: option.pricePerNight,
      });
      // The card projection: the ranking fields stay on the row and out of the
      // response, because a confirmed booking has no further use for them.
      expect(body.option).not.toHaveProperty('minimumNights');
      expect(body.option).not.toHaveProperty('distanceToCentreKm');
    });

    it('answers 403 for another traveller’s booking and 404 for an unknown one', async () => {
      const created = await seed();

      await request(server)
        .get(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(403);

      await request(server)
        .get('/api/v1/bookings/0199c0de-0000-7000-8000-000000000000')
        .set('authorization', `Bearer ${token}`)
        .expect(404);
    });
  });

  describe('DELETE /bookings/{id}', () => {
    it('cancels rather than deletes, so the record survives', async () => {
      const created = await seed();

      await request(server)
        .delete(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(204);

      const response = await request(server)
        .get(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect((response.body as { status: string }).status).toBe('cancelled');
    });

    it('is idempotent, because the outcome already holds', async () => {
      const created = await seed();

      await request(server)
        .delete(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(204);

      await request(server)
        .delete(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(204);
    });

    it('cannot be used on another traveller’s booking', async () => {
      const created = await seed();

      await request(server)
        .delete(`/api/v1/bookings/${created.id}`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(403);
    });
  });

  /**
   * The rule the whole table is shaped around.
   *
   * Nothing sweeps `bookings`. A hold lapses the moment somebody reads it,
   * evaluated against the clock the caller passes — so these specs cross the
   * fifteen-minute window by arithmetic, which is precisely what a timer-based
   * design could not be tested for without waiting.
   */
  describe('a hold, and the moment it lapses', () => {
    const HELD_UNTIL = '2026-09-01T10:15:00.000Z';
    const BEFORE = new Date('2026-09-01T10:14:59.000Z');
    const AFTER = new Date('2026-09-01T10:15:01.000Z');

    it('is live right up to its expiry', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      const found = await bookings.findActiveHold(userId, option.id, BEFORE);

      expect(found?.booking.id).toBe(held.id);
      expect(found?.booking.status).toBe('held');
    });

    it('is gone a second later, and is not merely hidden', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      expect(
        await bookings.findActiveHold(userId, option.id, AFTER),
      ).toBeNull();

      // **The transition was written back**, not computed on the way out. That
      // is the property that matters: a later reader at any clock sees the same
      // answer, so two reads cannot disagree about whether a hold was live.
      const after = await bookings.get(userId, held.id, AFTER);

      expect(after.booking.status).toBe('expired');
      expect(after.booking.expiresAt).toBeNull();
    });

    it('is reported as expired rather than omitted from the list', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      // Settled through the service, because the HTTP route reads the wall
      // clock and this spec must not depend on today's date.
      await bookings.list(userId, AFTER);

      const response = await request(server)
        .get('/api/v1/bookings')
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const row = (response.body as BookingListBody).bookings.find(
        (b) => b.id === held.id,
      );

      // A booking that silently disappeared would be worse than one that says
      // what became of it — the agent has to be able to explain this.
      expect(row?.status).toBe('expired');
    });

    it('is confirmed while live', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      const confirmed = await bookings.confirm(userId, held.id, BEFORE);

      expect(confirmed?.booking.status).toBe('confirmed');
      // A confirmed booking does not lapse, so it carries no expiry at all.
      expect(confirmed?.booking.expiresAt).toBeNull();
    });

    /**
     * **A lapsed hold is never silently confirmed**, which is the point of
     * having an expiry at all: the traveller was quoted a price, and confirming
     * afterwards would book at a number that may have moved.
     */
    it('cannot be confirmed once it has lapsed', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      expect(await bookings.confirm(userId, held.id, AFTER)).toBeNull();
    });

    /**
     * The single-statement transition doing its job. Both callers issue the same
     * conditional `UPDATE`; exactly one matches a row still `held`, and the
     * loser gets `null` rather than a second confirmation.
     */
    it('is confirmed exactly once under two concurrent attempts', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });

      const [first, second] = await Promise.all([
        bookings.confirm(userId, held.id, BEFORE),
        bookings.confirm(userId, held.id, BEFORE),
      ]);

      expect([first, second].filter((r) => r !== null)).toHaveLength(1);
    });

    it('is not another traveller’s to confirm', async () => {
      const held = await seed({ status: 'held', expiresAt: HELD_UNTIL });
      const { userId: otherId } = await register('bookings-confirmer');

      expect(await bookings.confirm(otherId, held.id, BEFORE)).toBeNull();
    });
  });
});
