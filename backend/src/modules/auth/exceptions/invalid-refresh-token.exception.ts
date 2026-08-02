import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The presented refresh token cannot be exchanged.
 *
 * Deliberately one exception for four different situations — absent, expired,
 * revoked, and replayed after rotation. A caller holding a token has no
 * legitimate need to learn which, and telling them apart would let an attacker
 * probing stolen tokens distinguish "never existed" from "existed and was
 * rotated", which is exactly the signal reuse detection exists to deny them
 * (docs/04-api-contract.md §2).
 */
export class InvalidRefreshTokenException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.INVALID_REFRESH_TOKEN;
  readonly httpStatus = 401;

  constructor() {
    super('Refresh token is invalid or has expired');
  }
}
