import request from 'supertest';
import type { App } from 'supertest/types';

import {
  CREATE_BOOKING_TOOL_ID,
  createMemoryBookingStore,
  createSimulatedSupplySource,
  createUserBookingStore,
} from '../src/mcp';
import { BookingsService } from '../src/modules/bookings';
import { TripsService } from '../src/modules/trips';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * `create_booking` through the approval gate, end to end.
 *
 * **The claim under test is that nothing is written until a human says so.** It
 * is the third approval-gated write this project ships, and the only one whose
 * absence of a REST creator makes the gate the *sole* path — so a spec that
 * merely proved the row appears after approval would miss the half that matters.
 * Every case here checks the table on both sides of the answer.
 *
 * The supply source is the **real seeded catalogue** rather than a fixture, and
 * the booking store is the **real one over `bookings`**. That is deliberate:
 * what is being proved is that the whole chain — tool, source, store, service,
 * table — agrees, and a fake anywhere in it would leave the join untested. Only
 * the model is a mock, because the alternative is a networked, rate-limited,
 * non-deterministic dependency in a suite that runs on every change.
 */

const PASSWORD = 'correct horse battery staple';

/** Matches the catalogue's own ids, so the option really exists. */
const OPTION_ID = 'stay_lisbon_00';

const BOOKING_INPUT = {
  optionId: OPTION_ID,
  checkIn: '2026-10-10',
  nights: 3,
  guests: 2,
};

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface BookingListBody {
  bookings: { id: string; status: string; tripId: string | null }[];
}

describe('Agent booking through the approval gate (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let bookings: BookingsService;

  let token: string;
  let userId: string;

  const bookingModel = (input: Record<string, unknown> = BOOKING_INPUT) =>
    createToolCallingMockModel(CREATE_BOOKING_TOOL_ID, JSON.stringify(input), [
      'Rezervisano. ',
      'Javljam vam detalje.',
    ]);

  beforeAll(async () => {
    context = await createTestApp({
      agentModel: bookingModel(),
      // The real catalogue, wired to the real table through the application's
      // own store — see the note above.
      supplySource: ({ bookings: service }) =>
        createSimulatedSupplySource({
          seed: 42,
          bookingStore: createUserBookingStore(service),
        }),
    });

    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();
    bookings = context.app.get(BookingsService);

    const registered = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('agent-booking'),
        password: PASSWORD,
        displayName: 'Booking E2E',
      })
      .expect(201);

    const body = registered.body as SessionBody;
    context.track(body.user.id);
    token = body.accessToken;
    userId = body.user.id;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function chat(message: string): Promise<string> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ message }),
    });

    expect(response.status).toBe(200);
    await response.text();

    return response.headers.get('x-thread-id') ?? '';
  }

  async function answer(threadId: string, approved: boolean): Promise<string> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat/approval`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ threadId, approved }),
    });

    expect(response.status).toBe(200);

    return response.text();
  }

  const rows = async () =>
    (
      await request(server)
        .get('/api/v1/bookings')
        .set('authorization', `Bearer ${token}`)
        .expect(200)
    ).body as BookingListBody;

  describe('approving it', () => {
    let threadId: string;
    let before: number;

    beforeAll(async () => {
      before = (await rows()).bookings.length;
      threadId = await chat('Rezerviši mi taj smeštaj u Lisabonu.');
    });

    /**
     * The half a "does the row appear?" spec would miss. The gate is only a gate
     * if the write is genuinely deferred, so this runs *between* the suspend and
     * the answer.
     */
    it('writes nothing while the approval is still pending', async () => {
      const pending = await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      expect(
        (pending.body as { pending: { toolName: string } | null }).pending
          ?.toolName,
      ).toBe(CREATE_BOOKING_TOOL_ID);

      expect((await rows()).bookings).toHaveLength(before);
    });

    it('writes a confirmed booking once approved', async () => {
      await answer(threadId, true);

      const listed = (await rows()).bookings;

      expect(listed).toHaveLength(before + 1);
      expect(listed[0]?.status).toBe('confirmed');
    });

    it('stores what was booked, not a reference to the catalogue', async () => {
      const [row] = (await rows()).bookings;

      const detail = await request(server)
        .get(`/api/v1/bookings/${row?.id}`)
        .set('authorization', `Bearer ${token}`)
        .expect(200);

      const body = detail.body as {
        optionId: string;
        option: { id: string; name: string; pricePerNight: number };
      };

      // The snapshot is the point: the catalogue can be re-rolled under a
      // different seed, or replaced outright, and this still says what was
      // booked.
      expect(body.optionId).toBe(OPTION_ID);
      expect(body.option.id).toBe(OPTION_ID);
      expect(typeof body.option.name).toBe('string');
      expect(body.option.pricePerNight).toBeGreaterThan(0);
    });
  });

  describe('declining it', () => {
    it('writes nothing at all', async () => {
      const before = (await rows()).bookings.length;
      const threadId = await chat('Rezerviši mi nešto drugo u Lisabonu.');

      const declined = await answer(threadId, false);

      // Mastra marks a declined call `output-denied` and enqueues no chunk, so
      // the absence of an approval request in the continuation is what says the
      // gate closed rather than re-opened.
      expect(declined).not.toContain('tool-approval-request');
      expect((await rows()).bookings).toHaveLength(before);
    });
  });

  describe('a hold that has lapsed', () => {
    /**
     * `create_booking` confirms a live hold rather than re-booking, which is the
     * whole reason `hold_option` exists — the traveller keeps the price they
     * were quoted. A hold that has **lapsed** must not be quietly confirmed at
     * whatever today's number is, so the booking is written fresh instead.
     */
    it('is not confirmed at its old price', async () => {
      const held = await bookings.create(userId, {
        option: (await createSimulatedSupplySource({
          seed: 42,
        }).checkAvailability(
          { now: new Date('2026-09-01T09:00:00.000Z'), currency: 'EUR' },
          {
            optionId: OPTION_ID,
            checkIn: BOOKING_INPUT.checkIn,
            nights: BOOKING_INPUT.nights,
          },
        ))!,
        optionId: OPTION_ID,
        checkIn: BOOKING_INPUT.checkIn,
        nights: BOOKING_INPUT.nights,
        guests: BOOKING_INPUT.guests,
        total: 100,
        currency: 'EUR',
        status: 'held',
        expiresAt: '2020-01-01T00:00:00.000Z',
        tripId: null,
      });

      expect(held?.status).toBe('held');

      // Read at any clock after that instant: the hold is settled on read, so
      // it can never be found live again.
      expect(
        await bookings.findActiveHold(userId, OPTION_ID, new Date()),
      ).toBeNull();

      const after = await bookings.get(userId, held!.id, new Date());

      expect(after.booking.status).toBe('expired');
    });
  });

  /**
   * The trip link, and the case that proves the tool checks it rather than the
   * store swallowing it.
   *
   * A tool has no status vocabulary — it cannot answer 403 — so another
   * traveller's trip id must come back as a *declined* call with a reason the
   * agent can say, never as an exception and never as a booking filed nowhere.
   */
  describe('a trip that is not the traveller’s', () => {
    let otherTripId: string;

    beforeAll(async () => {
      const other = await request(server)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('agent-booking-trip'),
          password: PASSWORD,
          displayName: 'Other',
        })
        .expect(201);

      const body = other.body as SessionBody;
      context.track(body.user.id);

      const trip = await context.app.get(TripsService).create(body.user.id, {
        title: 'Someone else’s trip',
        itinerary: {
          destination: 'Lisbon',
          days: [],
        } as never,
      });

      otherTripId = trip.id;
    });

    it('declines the booking and files nothing', async () => {
      const before = (await rows()).bookings.length;

      const declining = await createTestApp({
        agentModel: bookingModel({ ...BOOKING_INPUT, tripId: otherTripId }),
        supplySource: ({ bookings: service }) =>
          createSimulatedSupplySource({
            seed: 42,
            bookingStore: createUserBookingStore(service),
          }),
      });

      try {
        await declining.app.listen(0);

        const url = await declining.app.getUrl();
        const session = await request(declining.app.getHttpServer())
          .post('/api/v1/auth/register')
          .send({
            email: uniqueEmail('agent-booking-decliner'),
            password: PASSWORD,
            displayName: 'Decliner',
          })
          .expect(201);

        const declinerBody = session.body as SessionBody;
        declining.track(declinerBody.user.id);

        const started = await fetch(`${url}/api/v1/agent/chat`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${declinerBody.accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ message: 'Rezerviši i dodaj na moj plan.' }),
        });

        await started.text();
        const thread = started.headers.get('x-thread-id') ?? '';

        const continued = await fetch(`${url}/api/v1/agent/chat/approval`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${declinerBody.accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ threadId: thread, approved: true }),
        });

        // The turn completes — the tool declined, it did not throw. That is the
        // never-throw invariant: an exception here would truncate the reply and
        // could never become an error envelope.
        expect(continued.status).toBe(200);
        await continued.text();

        const declinerRows = (
          await request(declining.app.getHttpServer())
            .get('/api/v1/bookings')
            .set('authorization', `Bearer ${declinerBody.accessToken}`)
            .expect(200)
        ).body as BookingListBody;

        expect(declinerRows.bookings).toHaveLength(0);
      } finally {
        await declining.close();
      }

      // And nothing landed on the original traveller either.
      expect((await rows()).bookings).toHaveLength(before);
    });
  });

  /**
   * The demo binding, asserted here rather than left to `verify:supply-server`.
   *
   * The memory store is what the stdio server uses, and it **forces `tripId` to
   * null** because that process has no caller and therefore no trips. A spec
   * keeps that honest without spawning a subprocess.
   */
  describe('the memory binding', () => {
    it('files nothing against a trip, whatever it is handed', async () => {
      const store = createMemoryBookingStore();

      const stored = await store.create('ignored-user', {
        status: 'held',
        option: (await createSimulatedSupplySource({
          seed: 42,
        }).checkAvailability(
          { now: new Date('2026-09-01T09:00:00.000Z'), currency: 'EUR' },
          {
            optionId: OPTION_ID,
            checkIn: BOOKING_INPUT.checkIn,
            nights: BOOKING_INPUT.nights,
          },
        ))!,
        checkIn: BOOKING_INPUT.checkIn,
        nights: BOOKING_INPUT.nights,
        guests: BOOKING_INPUT.guests,
        total: 100,
        currency: 'EUR',
        expiresAt: null,
        tripId: 'a-trip-it-cannot-check',
      });

      expect(stored?.tripId).toBeNull();
    });
  });
});
