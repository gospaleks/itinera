import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * The email is already in use.
 *
 * Registration necessarily reveals whether an address is taken; the alternative
 * is a sign-up that silently does nothing. That trade-off is accepted and
 * documented rather than hidden (docs/04-api-contract.md §3.2), and it is why
 * `forgot-password` — which has no such excuse — answers 204 unconditionally.
 *
 * It lives here rather than in `AuthModule` because `UsersService` is what
 * decides a duplicate is an error, and that holds for a seed script or a phase-2
 * agent tool just as much as for the registration endpoint.
 */
export class EmailAlreadyRegisteredException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.EMAIL_ALREADY_REGISTERED;
  readonly httpStatus = 409;

  constructor() {
    super('An account with this email already exists');
  }
}
