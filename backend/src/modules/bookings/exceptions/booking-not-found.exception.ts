import { DomainException, ERROR_CODES, type ErrorCode } from '../../../common';

/** No booking with that id. */
export class BookingNotFoundException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('Booking not found');
  }
}
