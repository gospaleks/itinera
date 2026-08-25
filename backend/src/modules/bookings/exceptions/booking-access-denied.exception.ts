import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The booking exists but belongs to another user.
 *
 * 403 rather than folding into 404, for the reason `TripAccessDeniedException`
 * and `ThreadAccessDeniedException` both give: ids are UUIDv7, so refusing to
 * distinguish "not yours" from "not there" buys no secrecy an attacker could not
 * already assume, and costs every honest client a legible error. Answering it
 * the same way across all three owned-resource families is itself the point — a
 * client should not have to learn which resources collapse the distinction.
 *
 * **The agent-facing path deliberately does not raise this.**
 * `createUserBookingStore` collapses "unknown" and "not yours" into `null`,
 * exactly as `createUserTripSource.read` does (CLAUDE.md §4.6.65), because a
 * tool has no status vocabulary and the model must not be handed a channel that
 * distinguishes the two. That is not an inconsistency: this exception serves a
 * client that has authenticated as the owner, and the store serves a model.
 */
export class BookingAccessDeniedException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.FORBIDDEN;
  readonly httpStatus = 403;

  constructor() {
    super('Booking belongs to another user');
  }
}
