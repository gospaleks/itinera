import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The stored `option_snapshot` does not satisfy `StayOptionSchema`.
 *
 * **A 500, and it is `TripItineraryUnreadableException`'s twin rather than a new
 * idea.** The pair of behaviours this project keeps is deliberate and reads as
 * an inconsistency unless it is stated: `parseStoredPreferences` falls back to
 * the empty document because preferences are *advisory*, while an itinerary —
 * and now a booking snapshot — **is** the thing the user asked for. Serving a
 * half-read record of what somebody reserved is worse than saying it could not
 * be read.
 *
 * `INTERNAL_ERROR` because it can only ever be our fault: the one write path
 * parses before inserting, so nothing a client or a model sends can produce a
 * row this cannot read. It becomes reachable the first time the option shape
 * changes without a branch for the older one — which is exactly when a loud
 * failure is worth more than a quiet fallback, because by then real bookings
 * exist.
 *
 * **Neither list path can raise it, by two different mechanisms**, and the
 * difference is worth knowing because it is the same question answered for two
 * audiences:
 *
 * - `GET /bookings` projects the three fields a row needs — the option's name,
 *   kind and neighbourhood — out of the jsonb **in SQL**, exactly as
 *   `TRIP_SUMMARY_COLUMNS` derives a trip's destination and dates. Nothing on
 *   that path parses a snapshot, so one unreadable row cannot take the list down.
 *   (A booking list genuinely needs those fields, where a trip list does not
 *   need its itinerary — so this is the same convention reaching a different
 *   amount of the document, not a looser application of it.)
 * - `BookingStore.list`, which serves the model and the MCP resource, **skips**
 *   a row it cannot parse. Fewer rows is the only honest degradation available
 *   there: every method on that interface is forbidden to throw, because it runs
 *   inside a reply that has already begun streaming (CLAUDE.md §4.5.17).
 */
export class BookingSnapshotUnreadableException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.INTERNAL_ERROR;
  readonly httpStatus = 500;

  constructor(bookingId: string) {
    super(`Stored option snapshot for booking ${bookingId} is unreadable`);
  }
}
