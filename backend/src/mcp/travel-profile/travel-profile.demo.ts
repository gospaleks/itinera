// Deep imports, never the `modules/trips/dto` barrel: the barrel re-exports
// `trip.dto.ts`, which value-imports the Drizzle schema for `TRIP_STATUSES` and
// would pull `drizzle-orm` into a subprocess that opens no connection.
// `__tests__/stdio-entrypoint.spec.ts` is what would catch a lapse here.
import { ItinerarySchema } from '../../modules/trips/dto/itinerary.schema';
import type { CreateTripRequest } from '../../modules/trips/dto/create-trip.dto';
import type {
  TripResponse,
  TripSummary,
} from '../../modules/trips/dto/trip.dto';
import {
  TravelPreferencesSchema,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../modules/users/dto';
import { TRIP_LIST_LIMIT } from './travel-profile.constants';
import type {
  TravelProfileSource,
  TravelTripSource,
} from './travel-profile.types';

/**
 * The profile the server serves when nobody is signed in — which, over stdio, is
 * always.
 *
 * **In its own file, and that is not tidiness.** The stdio entry point imports
 * this module and nothing else that touches data. Keeping
 * `createUserProfileSource` out of it means the stdio process has no import path
 * to `UsersService`, to Drizzle or to `pg` — so it could not read a real user's
 * row even if a bug asked it to. `__tests__/stdio-entrypoint.spec.ts` asserts
 * that closure statically, the same way `process-env-boundary.spec.ts` asserts
 * its own.
 */

/**
 * A plausible traveller, not an empty document.
 *
 * An empty profile would make the Inspector demo prove less than nothing:
 * `renderTravelProfile` returns `null` for one (CLAUDE.md §4.5.35), and a
 * `resources/read` answering all-nulls cannot show that the shape carries
 * meaning. Filled in enough that every field family — scalars, enums, lists —
 * has at least one example a reader can recognise.
 */
export const DEMO_PROFILE: TravelPreferences = TravelPreferencesSchema.parse({
  homeCity: 'Niš',
  homeAirport: 'INI',
  budgetTier: 'mid',
  currency: 'RSD',
  interests: ['food', 'history', 'nature'],
  pace: 'relaxed',
  mornings: 'late',
  dietary: ['vegetarian'],
  accommodationType: 'apartment',
  mobility: 'moderate',
  avoid: ['crowded markets'],
});

/**
 * A source backed by one in-memory document, ignoring the caller entirely.
 *
 * `userId` is accepted and discarded rather than removed from the signature,
 * because the interface is what makes the two sources substitutable — and
 * because discarding it here is the honest statement of what stdio can offer.
 * There is no caller to scope to.
 *
 * Writes are kept, so an Inspector session can call `update_preferences` and see
 * `traveler://profile` change, which is the whole point of exposing a write tool
 * on a demo document. They live for the lifetime of the subprocess and are lost
 * with it; each spec and each Inspector run therefore gets a clean copy, because
 * the factory clones rather than sharing `DEMO_PROFILE`.
 */
export function createDemoProfileSource(): TravelProfileSource {
  let document: TravelPreferences = { ...DEMO_PROFILE };

  return {
    read: (): Promise<TravelPreferences> => Promise.resolve({ ...document }),

    update: (
      _userId: string | undefined,
      patch: UpdatePreferencesRequest,
    ): Promise<TravelPreferences> => {
      // The same merge the real source performs, and for the same reason it is a
      // plain spread: the stored shape is dense, so a key present in the patch
      // wins and `null` clears a scalar without needing a rule
      // (CLAUDE.md §4.5.28). Validating the *merged* document, not the patch, is
      // what keeps a demo write from producing a shape the schema would reject.
      document = TravelPreferencesSchema.parse({ ...document, ...patch });

      return Promise.resolve({ ...document });
    },
  };
}

/**
 * Two saved trips, and they exist so that a capability can be *demonstrated*
 * rather than merely declared.
 *
 * `traveler://trips/{id}` is a resource template, and a template on its own is
 * unreadable: `resources/read` matches the requested URI against what
 * `listResources` returned and never against the template list
 * (`TRIP_RESOURCE_TEMPLATE`). So the server enumerates one concrete
 * `traveler://trips/<id>` per trip — and over stdio these are the trips there
 * are. With an empty demo set the template would list, every read would fail,
 * and the Inspector session that is supposed to prove the primitive would prove
 * the opposite.
 *
 * Fixed ids rather than generated ones, so a client configuration or a
 * screenshot that names one keeps working across restarts. They are UUIDv7-shaped
 * because the real ones are, and a demo whose ids look nothing like production's
 * is a demo that hides an id-parsing bug.
 *
 * One trip is `completed` and one `planned`: `list_past_trips` is named for the
 * past, and a demo in which every trip has the same status cannot show that the
 * status means anything.
 */
export const DEMO_TRIPS: TripResponse[] = [
  {
    id: '0198f2c1-4a10-7b3e-9c22-6f1d4a8e0001',
    title: 'Rim, produženi vikend',
    status: 'completed',
    createdAt: '2026-04-02T09:15:00.000Z',
    updatedAt: '2026-04-02T09:15:00.000Z',
    itinerary: ItinerarySchema.parse({
      destination: 'Rome',
      startDate: '2026-04-10',
      endDate: '2026-04-12',
      currency: 'EUR',
      days: [
        {
          day: 1,
          date: '2026-04-10',
          summary: 'Centro storico on foot',
          items: [
            {
              title: 'Pantheon',
              startTime: '10:30',
              place: 'Piazza della Rotonda',
              lat: 41.8986,
              lon: 12.4769,
              cost: 5,
            },
            {
              title: 'Lunch in Trastevere',
              startTime: '13:00',
              place: 'Trastevere',
              notes: 'Vegetarian menu; the profile says no early mornings.',
              cost: 22,
            },
          ],
        },
        {
          day: 2,
          date: '2026-04-11',
          summary: 'Vatican, then a slow afternoon',
          items: [
            {
              title: 'Vatican Museums',
              startTime: '11:00',
              place: 'Viale Vaticano',
              lat: 41.9065,
              lon: 12.4536,
              cost: 20,
            },
          ],
        },
      ],
    }),
  },
  {
    id: '0198f2c1-4a10-7b3e-9c22-6f1d4a8e0002',
    title: 'Kopaonik, zimski odmor',
    status: 'planned',
    createdAt: '2026-07-21T18:40:00.000Z',
    updatedAt: '2026-08-01T07:05:00.000Z',
    itinerary: ItinerarySchema.parse({
      destination: 'Kopaonik',
      startDate: '2027-01-16',
      endDate: '2027-01-19',
      currency: 'RSD',
      days: [
        {
          day: 1,
          date: '2027-01-16',
          summary: 'Drive up and settle in',
          items: [
            {
              title: 'Drive from Niš',
              startTime: '11:00',
              place: 'Niš',
              lat: 43.3209,
              lon: 21.8958,
              notes: 'Roughly three hours in winter conditions.',
            },
          ],
        },
      ],
    }),
  },
];

/** A list row, from the full document. The real source does this in SQL. */
function summarise(trip: TripResponse): TripSummary {
  return {
    id: trip.id,
    title: trip.title,
    status: trip.status,
    destination: trip.itinerary.destination,
    startDate: trip.itinerary.startDate,
    endDate: trip.itinerary.endDate,
    dayCount: trip.itinerary.days.length,
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
  };
}

/**
 * A trip source backed by an in-memory list, ignoring the caller entirely.
 *
 * The same posture as `createDemoProfileSource`: `userId` is accepted and
 * discarded, because over stdio there is no caller to scope to and pretending
 * otherwise would be the lie the two-source design exists to prevent. Writes are
 * kept for the lifetime of the subprocess, so an Inspector session can call
 * `save_trip` and then read the new `traveler://trips/<id>` — which is the only
 * way to show that the enumeration is dynamic rather than a hard-coded pair.
 *
 * Each factory call clones, so one spec's writes cannot reach another's.
 */
export function createDemoTripSource(): TravelTripSource {
  const stored: TripResponse[] = DEMO_TRIPS.map((trip) => ({ ...trip }));
  let sequence = 0;

  return {
    list: (): Promise<TripSummary[]> =>
      Promise.resolve(stored.slice(0, TRIP_LIST_LIMIT).map(summarise)),

    read: (
      _userId: string | undefined,
      tripId: string,
    ): Promise<TripResponse | null> =>
      Promise.resolve(stored.find((trip) => trip.id === tripId) ?? null),

    save: (
      _userId: string | undefined,
      input: CreateTripRequest,
    ): Promise<TripResponse> => {
      sequence += 1;
      const now = new Date().toISOString();

      const trip: TripResponse = {
        id: `0198f2c1-4a10-7b3e-9c22-6f1d4a8e1${String(sequence).padStart(3, '0')}`,
        title: input.title,
        // The column defaults to `draft` and nothing in the create path may set
        // a status, so the demo must not either — a demo that could produce a
        // state the real write cannot is a demo that misleads.
        status: 'draft',
        itinerary: ItinerarySchema.parse(input.itinerary),
        createdAt: now,
        updatedAt: now,
      };

      // Newest first, matching the real source's `order by created_at desc`.
      stored.unshift(trip);

      return Promise.resolve({ ...trip });
    },
  };
}
