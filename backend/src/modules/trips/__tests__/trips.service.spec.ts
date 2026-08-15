import type { PinoLogger } from 'nestjs-pino';

import type { Trip } from '../../../database/schema/trips';
import { ItinerarySchema } from '../dto/itinerary.schema';
import {
  TripAccessDeniedException,
  TripItineraryUnreadableException,
  TripNotFoundException,
} from '../exceptions';
import type { TripsRepository, TripSummaryRow } from '../trips.repository';
import { TripsService } from '../trips.service';

/**
 * The trip service's two jobs, neither of which the repository does.
 *
 * **Ownership**, which is the whole of hard rule 4 for this table: five HTTP
 * routes and two agent tools all reach `trips` through `requireOwned`, so a hole
 * here is a hole everywhere. And **the read/write asymmetry** on the itinerary
 * document, which is the deliberate inverse of how preferences behave and would
 * otherwise read as an inconsistency somebody later "fixes".
 *
 * **Faked:** the repository, as a plain object. It is SQL with no logic in it,
 * and the questions here are about which id was compared with which — a real
 * database would answer them more slowly and no more convincingly.
 * `test/trips.e2e-spec.ts` is what proves the SQL against real PostgreSQL.
 */

const OWNER = '0199f2f0-0000-7000-8000-000000000001';
const STRANGER = '0199f2f0-0000-7000-8000-000000000002';
const TRIP_ID = '0198f2c1-4a10-7b3e-9c22-6f1d4a8e0001';

const itinerary = () => ItinerarySchema.parse({ destination: 'Rome' });

const tripRow = (overrides: Partial<Trip> = {}): Trip => ({
  id: TRIP_ID,
  userId: OWNER,
  title: 'Rim',
  status: 'draft',
  itinerary: itinerary(),
  createdAt: new Date('2026-04-02T09:15:00.000Z'),
  updatedAt: new Date('2026-04-02T09:15:00.000Z'),
  ...overrides,
});

/** A logger that records nothing and swallows everything. */
const silentLogger = {
  setContext: () => undefined,
  info: () => undefined,
  error: () => undefined,
} as unknown as PinoLogger;

function serviceWith(repository: Partial<TripsRepository>): TripsService {
  return new TripsService(repository as TripsRepository, silentLogger);
}

describe('TripsService', () => {
  describe('requireOwned', () => {
    it('returns the trip when the caller owns it', async () => {
      const service = serviceWith({
        findById: () => Promise.resolve(tripRow()),
      });

      await expect(service.requireOwned(OWNER, TRIP_ID)).resolves.toMatchObject(
        { id: TRIP_ID },
      );
    });

    it('answers 404 for a trip that is not there', async () => {
      const service = serviceWith({ findById: () => Promise.resolve(null) });

      await expect(service.requireOwned(OWNER, TRIP_ID)).rejects.toBeInstanceOf(
        TripNotFoundException,
      );
    });

    it('answers 403 for somebody else’s trip, not 404', async () => {
      // **The decision this file exists to pin down.** Scoping the query by
      // `(id, userId)` in SQL would make this a 404 and would be marginally
      // stronger, and it was rejected: `/agent/threads/{id}` answers 403 for the
      // same situation, and a client should not have to learn which owned
      // resources collapse the distinction. The existence of *someone's* row at
      // an unguessable UUIDv7 is not a fact worth protecting; its contents are,
      // and those never leave.
      const service = serviceWith({
        findById: () => Promise.resolve(tripRow({ userId: STRANGER })),
      });

      await expect(service.requireOwned(OWNER, TRIP_ID)).rejects.toBeInstanceOf(
        TripAccessDeniedException,
      );
    });
  });

  describe('guarding every entry point', () => {
    // Enumerated rather than spot-checked: a method added later that forgets
    // `requireOwned` is precisely the regression this table catches, and the
    // cost of listing them is one line each.
    const strangerRepository = {
      findById: () => Promise.resolve(tripRow({ userId: STRANGER })),
      update: () => Promise.resolve(tripRow()),
      remove: () => Promise.resolve(true),
    };

    it.each([
      ['get', (s: TripsService) => s.get(OWNER, TRIP_ID)],
      ['update', (s: TripsService) => s.update(OWNER, TRIP_ID, { title: 'X' })],
      ['remove', (s: TripsService) => s.remove(OWNER, TRIP_ID)],
    ])('%s refuses somebody else’s trip', async (_name, call) => {
      await expect(
        call(serviceWith(strangerRepository)),
      ).rejects.toBeInstanceOf(TripAccessDeniedException);
    });

    it('writes nothing when update is refused', async () => {
      const updates: string[] = [];

      const service = serviceWith({
        findById: () => Promise.resolve(tripRow({ userId: STRANGER })),
        update: (id) => {
          updates.push(id);
          return Promise.resolve(tripRow());
        },
      });

      await expect(
        service.update(OWNER, TRIP_ID, { title: 'X' }),
      ).rejects.toThrow();
      expect(updates).toEqual([]);
    });

    it('deletes nothing when remove is refused', async () => {
      const removals: string[] = [];

      const service = serviceWith({
        findById: () => Promise.resolve(tripRow({ userId: STRANGER })),
        remove: (id) => {
          removals.push(id);
          return Promise.resolve(true);
        },
      });

      await expect(service.remove(OWNER, TRIP_ID)).rejects.toThrow();
      expect(removals).toEqual([]);
    });
  });

  describe('create', () => {
    it('parses the itinerary before storing it', async () => {
      // The write is strict at the boundary of the module that owns the column,
      // rather than only in the two DTOs — which is what makes "nothing invalid
      // is ever stored" a property of the table rather than of its callers.
      const service = serviceWith({
        create: () => Promise.resolve(tripRow()),
      });

      await expect(
        service.create(OWNER, {
          title: 'Rim',
          itinerary: { destination: 'Rome', invented: true } as never,
        }),
      ).rejects.toThrow();
    });

    it('stores the completed document, not the sparse one it was given', async () => {
      let stored: Record<string, unknown> | undefined;

      const service = serviceWith({
        create: (input) => {
          stored = input.itinerary;
          return Promise.resolve(tripRow());
        },
      });

      await service.create(OWNER, {
        title: 'Rim',
        itinerary: { destination: 'Rome' } as never,
      });

      expect(stored).toMatchObject({
        schemaVersion: 1,
        destination: 'Rome',
        startDate: null,
        days: [],
      });
    });
  });

  describe('reading a stored itinerary', () => {
    it('refuses loudly when the stored document does not parse', async () => {
      // **The inverse of `parseStoredPreferences`, asserted so it is not
      // "fixed".** Preferences fall back to the empty document because they are
      // advisory; an itinerary is the product, and serving half a plan as though
      // it were the plan is worse than saying it could not be read. Unreachable
      // today — both write paths parse first — and reachable the first time
      // `ITINERARY_SCHEMA_VERSION` moves without a branch for the older number.
      const service = serviceWith({
        findById: () =>
          Promise.resolve(tripRow({ itinerary: { notAnItinerary: true } })),
      });

      await expect(service.get(OWNER, TRIP_ID)).rejects.toBeInstanceOf(
        TripItineraryUnreadableException,
      );
    });

    it('returns the trip and its parsed plan together', async () => {
      const service = serviceWith({
        findById: () => Promise.resolve(tripRow()),
      });

      const { trip, itinerary: parsed } = await service.get(OWNER, TRIP_ID);

      expect(trip.id).toBe(TRIP_ID);
      expect(parsed.destination).toBe('Rome');
    });
  });

  describe('list', () => {
    it('maps a repository row to the wire shape, dates included', async () => {
      // `z.iso.datetime()` rejects a `Date` instance, so a forgotten conversion
      // would fail through the serialiser rather than here — which is exactly
      // why the mapper is explicit and this asserts it.
      const row: TripSummaryRow = {
        id: TRIP_ID,
        userId: OWNER,
        title: 'Rim',
        status: 'completed',
        createdAt: new Date('2026-04-02T09:15:00.000Z'),
        updatedAt: new Date('2026-04-03T09:15:00.000Z'),
        destination: 'Rome',
        startDate: '2026-04-10',
        endDate: '2026-04-12',
        dayCount: 2,
      };

      const service = serviceWith({ listByUser: () => Promise.resolve([row]) });

      expect(await service.list(OWNER, 20)).toEqual([
        {
          id: TRIP_ID,
          title: 'Rim',
          status: 'completed',
          destination: 'Rome',
          startDate: '2026-04-10',
          endDate: '2026-04-12',
          dayCount: 2,
          createdAt: '2026-04-02T09:15:00.000Z',
          updatedAt: '2026-04-03T09:15:00.000Z',
        },
      ]);
    });

    it('never parses an itinerary, so one bad row cannot take the list down', async () => {
      // The projection carries no itinerary at all, which is the structural
      // version of that claim: there is nothing on this path to fail parsing.
      const service = serviceWith({ listByUser: () => Promise.resolve([]) });

      await expect(service.list(OWNER, 20)).resolves.toEqual([]);
    });
  });
});
