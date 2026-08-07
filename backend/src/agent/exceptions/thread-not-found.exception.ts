import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/** No conversation thread with that id. */
export class ThreadNotFoundException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('Thread not found');
  }
}
