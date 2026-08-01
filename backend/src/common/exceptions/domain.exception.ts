import type { ErrorCode } from './error-codes';

/**
 * Base class for failures that come from business rules rather than from HTTP.
 *
 * Services throw these; `AllExceptionsFilter` maps them to a status code. The
 * indirection is what keeps services callable from somewhere other than a
 * controller — in phase 2 the same services run inside agent tools, where there
 * is no request, no response, and no status code to throw.
 *
 * Concrete subclasses live with the module that throws them, and arrive with
 * the stage that first needs them.
 */
export abstract class DomainException extends Error {
  /** Stable and machine-readable; part of the API contract. */
  abstract readonly code: ErrorCode;

  /** How the filter should surface this over HTTP. */
  abstract readonly httpStatus: number;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
