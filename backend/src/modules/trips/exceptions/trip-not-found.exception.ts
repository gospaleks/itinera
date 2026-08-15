import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/** No trip with that id. */
export class TripNotFoundException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('Trip not found');
  }
}
