import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/**
 * No user with that id.
 *
 * Reachable on an authenticated route because an access token is stateless and
 * outlives the row it names: a subject deleted mid-window still presents a valid
 * signature for up to the access-token TTL (docs/adr/0001). 404 is the honest
 * answer — the credential is fine, the resource is gone.
 */
export class UserNotFoundException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('User not found');
  }
}
