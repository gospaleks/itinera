import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The email or the password is wrong.
 *
 * One exception for three situations — unknown email, wrong password, and an
 * account with no password set — and one message for all of them. The vagueness
 * is the feature: distinguishing them would answer "does this address have an
 * account here?" for anyone who asks (docs/03-backend-conventions.md §4). Its
 * timing counterpart is the dummy verification in `AuthService`.
 */
export class InvalidCredentialsException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.INVALID_CREDENTIALS;
  readonly httpStatus = 401;

  constructor() {
    super('Invalid email or password');
  }
}
