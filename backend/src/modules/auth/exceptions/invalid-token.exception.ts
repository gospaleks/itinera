import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * A single-use email verification or password reset token could not be redeemed.
 *
 * 400 rather than 401: the caller is not failing to authenticate, they are
 * presenting a malformed or spent capability. `docs/04-api-contract.md` §2 fixes
 * the status, and the frontend branches on the code to decide whether to offer
 * "send me a new link".
 *
 * As with the refresh token, unknown, expired, wrong-type and already-used all
 * collapse into this one exception; a redemption endpoint that distinguished
 * them would confirm which tokens had once been valid.
 */
export class InvalidTokenException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.INVALID_TOKEN;
  readonly httpStatus = 400;

  constructor() {
    super('Token is invalid, has expired, or has already been used');
  }
}
