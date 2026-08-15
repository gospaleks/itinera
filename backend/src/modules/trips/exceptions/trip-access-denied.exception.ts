import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The trip exists but belongs to another user.
 *
 * 403 rather than folding into 404, and the reasoning is
 * `ThreadAccessDeniedException`'s verbatim: trip ids are UUIDv7, so refusing to
 * distinguish "not yours" from "not there" buys no secrecy an attacker could not
 * already assume, and costs every honest client a legible error. Deciding it the
 * same way for both owned-resource families is itself the point — a client
 * should not have to learn which resources collapse the distinction.
 */
export class TripAccessDeniedException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.FORBIDDEN;
  readonly httpStatus = 403;

  constructor() {
    super('Trip belongs to another user');
  }
}
