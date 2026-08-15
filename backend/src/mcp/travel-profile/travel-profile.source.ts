import { toTripResponse } from '../../modules/trips/dto';
// Deep import rather than the `modules/trips` barrel: the barrel pulls
// `TripsModule` and its controller, and all this file needs is two exception
// classes whose own closure is the common layer.
import {
  TripAccessDeniedException,
  TripNotFoundException,
} from '../../modules/trips/exceptions';
import type {
  CreateTripRequest,
  TripResponse,
  TripSummary,
} from '../../modules/trips/dto';
import type { TripsService } from '../../modules/trips';
import type { UsersService } from '../../modules/users';
import type {
  TravelPreferences,
  UpdatePreferencesRequest,
} from '../../modules/users/dto';
import { TRIP_LIST_LIMIT } from './travel-profile.constants';
import type {
  TravelProfileSource,
  TravelTripSource,
} from './travel-profile.types';

/**
 * The real source: one signed-in user's own row, and nobody else's.
 *
 * Reads application data through the module that owns the table rather than by
 * querying it (docs/01-architecture.md §3.2), and adds no query of its own —
 * `findPreferences` is the non-throwing read the agent already uses, and
 * `updatePreferences` already merges inside a transaction under
 * `SELECT … FOR UPDATE`.
 *
 * **`UsersService` is imported as a type only, which is load-bearing.** The
 * import is erased at compile time, so this file compiles to something that
 * mentions no Nest provider — but the stdio entry point still must not import
 * *this* module, because the closure it would pull in at the call site is the
 * whole users module. That is why the demo source lives in
 * `travel-profile.demo.ts` and this one does not.
 *
 * An absent `userId` answers `null` rather than falling back to anything. On the
 * agent path the id comes from `MASTRA_RESOURCE_ID_KEY`, so its absence means a
 * wiring fault, and the one thing that must not happen then is serving somebody
 * a document that looks like theirs.
 */
export function createUserProfileSource(
  users: UsersService,
): TravelProfileSource {
  return {
    read: async (
      userId: string | undefined,
    ): Promise<TravelPreferences | null> => {
      if (!userId) {
        return null;
      }

      // The non-throwing read, deliberately: an account deleted inside its
      // token's window answers with the empty document rather than raising a
      // 404 from inside the model pipeline, where the error envelope cannot
      // reach it (CLAUDE.md §4.5.33).
      return users.findPreferences(userId);
    },

    update: async (
      userId: string | undefined,
      patch: UpdatePreferencesRequest,
    ): Promise<TravelPreferences | null> => {
      if (!userId) {
        return null;
      }

      return users.updatePreferences(userId, patch);
    },
  };
}

/**
 * The real trip source: one signed-in user's own trips, and nobody else's.
 *
 * The same shape as `createUserProfileSource`, with one difference worth stating
 * because it is where hard rule 4 is actually enforced for this table.
 * `TripsService.requireOwned` throws `TripNotFoundException` for an unknown id
 * and `TripAccessDeniedException` for somebody else's — the vocabulary five HTTP
 * routes need. Here there is no such vocabulary and no response to put it in, so
 * `read` **catches both and answers `null`**, which collapses the distinction on
 * purpose: a resource read that told a client apart "no such trip" from "not
 * yours" would be a probe for the existence of other users' trips, and unlike
 * the HTTP route it is reachable by a model rather than by a person.
 *
 * The catch is also what keeps the never-throw contract: a tool runs inside a
 * reply that has already begun streaming (CLAUDE.md §4.5.39). It is deliberately
 * narrow — only the two ownership exceptions are swallowed, so a genuine database
 * fault still propagates to the tool's own `catch`, which reports that something
 * went wrong rather than that the trip does not exist.
 */
export function createUserTripSource(trips: TripsService): TravelTripSource {
  return {
    list: async (userId: string | undefined): Promise<TripSummary[] | null> => {
      if (!userId) {
        return null;
      }

      return trips.list(userId, TRIP_LIST_LIMIT);
    },

    read: async (
      userId: string | undefined,
      tripId: string,
    ): Promise<TripResponse | null> => {
      if (!userId) {
        return null;
      }

      try {
        const { trip, itinerary } = await trips.get(userId, tripId);

        return toTripResponse(trip, itinerary);
      } catch (error) {
        if (isOwnershipFailure(error)) {
          return null;
        }

        throw error;
      }
    },

    save: async (
      userId: string | undefined,
      input: CreateTripRequest,
    ): Promise<TripResponse | null> => {
      if (!userId) {
        return null;
      }

      const trip = await trips.create(userId, input);

      // The itinerary the service parsed is the one it stored, so echoing the
      // input avoids a second read purely to serialise what we just sent.
      return toTripResponse(trip, input.itinerary);
    },
  };
}

/** "This trip is not available to this caller", in either of its two forms. */
function isOwnershipFailure(error: unknown): boolean {
  return (
    error instanceof TripNotFoundException ||
    error instanceof TripAccessDeniedException
  );
}
