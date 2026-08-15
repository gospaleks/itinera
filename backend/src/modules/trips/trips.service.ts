import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { Trip } from '../../database/schema/trips';
import {
  ItinerarySchema,
  parseStoredItinerary,
  type CreateTripRequest,
  type Itinerary,
  type TripSummary,
  type UpdateTripRequest,
} from './dto';
import {
  TripAccessDeniedException,
  TripItineraryUnreadableException,
  TripNotFoundException,
} from './exceptions';
import { TripsRepository, type TripSummaryRow } from './trips.repository';

/**
 * How many trips `GET /trips` answers with.
 *
 * The agent's own, much smaller budget is `TRIP_LIST_LIMIT` in
 * `mcp/travel-profile/travel-profile.constants.ts` rather than here, because the
 * two are bounded by different things: this one by what a person will scroll,
 * that one by a context window.
 */
export const TRIP_LIST_LIMIT_HTTP = 100;

/** A trip and its parsed plan, which is what every full read produces. */
export interface TripWithItinerary {
  trip: Trip;
  itinerary: Itinerary;
}

/**
 * The only way into the `trips` table from outside this module
 * (docs/01-architecture.md §3.2).
 *
 * **Every method takes a plain `userId`, not an `AgentRequestContext`**, even
 * though the agent is one of its two callers. `src/modules/` must not import
 * `src/agent/`, and the layering is not the only reason: an
 * `AgentRequestContext` is a value only a chat turn has, while this service also
 * serves five HTTP routes that never build one. The agent-side adapter
 * (`createUserTripSource`) unwraps the context, exactly as
 * `createUserProfileSource` does for `UsersService`.
 *
 * **Ownership is checked here and nowhere else.** `requireOwned` fetches the row
 * and compares, which is the same shape as `ThreadsService.requireOwned` and is
 * chosen for that reason. The alternative — scoping every query by
 * `(id, userId)` in SQL, so another user's trip is indistinguishable from a
 * missing one — is genuinely stronger, and was rejected because it would make
 * `/trips` answer 404 where `/agent/threads` answers 403 for the same situation.
 * A client should not have to learn which owned resources collapse that
 * distinction, and the existence of *someone's* row at an unguessable UUIDv7 is
 * not a fact worth protecting (`TripAccessDeniedException`).
 */
@Injectable()
export class TripsService {
  constructor(
    private readonly trips: TripsRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TripsService.name);
  }

  /**
   * The one place a trip is proved to belong to the caller.
   *
   * Returns the row rather than its id, because every caller needs it and a
   * second fetch would be a race as well as a waste.
   *
   * @throws TripNotFoundException @throws TripAccessDeniedException
   */
  async requireOwned(userId: string, tripId: string): Promise<Trip> {
    const trip = await this.trips.findById(tripId);

    if (!trip) {
      throw new TripNotFoundException();
    }

    if (trip.userId !== userId) {
      throw new TripAccessDeniedException();
    }

    return trip;
  }

  /**
   * Saves a plan.
   *
   * The itinerary is re-parsed here rather than trusted from the caller, and
   * unlike the deliberate *absence* of a re-parse in `update_preferences` this
   * one can fail: `TripsService.create` is reachable from `POST /trips`, from
   * the `save_trip` tool, and — from a spec — directly, and only the first two
   * are behind a DTO. Parsing once at the boundary of the module that owns the
   * column is what makes "nothing invalid is ever stored" a property of this
   * table rather than of its callers.
   *
   * @throws ZodError when the itinerary does not satisfy the schema
   */
  async create(userId: string, input: CreateTripRequest): Promise<Trip> {
    const itinerary = ItinerarySchema.parse(input.itinerary);

    const trip = await this.trips.create({
      userId,
      title: input.title,
      itinerary,
    });

    this.logger.info(
      { userId, tripId: trip.id, days: itinerary.days.length },
      'trip.created',
    );

    return trip;
  }

  /** The caller's trips, newest first, without their itinerary bodies. */
  async list(userId: string, limit: number): Promise<TripSummary[]> {
    const rows = await this.trips.listByUser(userId, limit);

    return rows.map((row) => toSummary(row));
  }

  /**
   * One trip in full.
   *
   * @throws TripNotFoundException @throws TripAccessDeniedException
   * @throws TripItineraryUnreadableException
   */
  async get(userId: string, tripId: string): Promise<TripWithItinerary> {
    const trip = await this.requireOwned(userId, tripId);

    return { trip, itinerary: this.readItinerary(trip) };
  }

  /**
   * Renames a trip or moves its status. The plan itself is not patchable — the
   * only way it changes is a fresh `save_trip` behind the approval gate.
   *
   * @throws TripNotFoundException @throws TripAccessDeniedException
   * @throws TripItineraryUnreadableException
   */
  async update(
    userId: string,
    tripId: string,
    patch: UpdateTripRequest,
  ): Promise<TripWithItinerary> {
    await this.requireOwned(userId, tripId);

    const updated = await this.trips.update(tripId, patch);

    if (!updated) {
      // Deleted between the ownership check and the update. A 404 is the honest
      // answer; the caller's next read would produce one anyway.
      throw new TripNotFoundException();
    }

    this.logger.info({ userId, tripId }, 'trip.updated');

    return { trip: updated, itinerary: this.readItinerary(updated) };
  }

  /** @throws TripNotFoundException @throws TripAccessDeniedException */
  async remove(userId: string, tripId: string): Promise<void> {
    await this.requireOwned(userId, tripId);
    await this.trips.remove(tripId);

    this.logger.info({ userId, tripId }, 'trip.deleted');
  }

  /**
   * The stored document as an `Itinerary`, or a loud failure.
   *
   * See `TripItineraryUnreadableException` for why this refuses to guess where
   * `parseStoredPreferences` happily falls back.
   */
  private readItinerary(trip: Trip): Itinerary {
    const itinerary = parseStoredItinerary(trip.itinerary);

    if (!itinerary) {
      this.logger.error(
        { tripId: trip.id, userId: trip.userId },
        'trip.itinerary_unreadable',
      );

      throw new TripItineraryUnreadableException(trip.id);
    }

    return itinerary;
  }
}

/** A repository row as the wire shape. Dates out, everything else through. */
function toSummary(row: TripSummaryRow): TripSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    destination: row.destination,
    startDate: row.startDate,
    endDate: row.endDate,
    dayCount: row.dayCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
