import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/**
 * The thread exists but belongs to another user.
 *
 * 403 rather than folding into 404: thread ids are UUIDv7, so refusing to
 * distinguish "not yours" from "not there" would buy no secrecy an attacker
 * could not already assume, and it would cost every honest client a legible
 * error. The existence of *someone's* thread at a random UUID is not a fact
 * worth protecting; the contents are, and those never leave.
 */
export class ThreadAccessDeniedException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.FORBIDDEN;
  readonly httpStatus = 403;

  constructor() {
    super('Thread belongs to another user');
  }
}
