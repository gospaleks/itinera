import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The stored itinerary does not satisfy `ItinerarySchema`.
 *
 * **A 500, and that is the deliberate opposite of how preferences behave.**
 * `parseStoredPreferences` falls back to the empty document, because preferences
 * are advisory and planning a trip without knowing somebody likes museums beats
 * failing the turn. An itinerary is not advisory — it is the thing the user
 * asked for — so serving an empty or half-parsed plan as though it were the plan
 * is worse than saying it could not be read.
 *
 * `INTERNAL_ERROR` rather than a 4xx because it can only ever be our fault: the
 * two write paths both `.parse` before inserting, so nothing a client sends can
 * produce a row this cannot read. It becomes reachable the first time
 * `ITINERARY_SCHEMA_VERSION` moves without a branch for the older number, which
 * is exactly when a loud failure is worth more than a quiet fallback.
 */
export class TripItineraryUnreadableException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.INTERNAL_ERROR;
  readonly httpStatus = 500;

  constructor(tripId: string) {
    super(`Stored itinerary for trip ${tripId} does not match the schema`);
  }
}
