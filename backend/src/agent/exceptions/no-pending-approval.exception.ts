import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/**
 * Nothing in this conversation is waiting for an approval.
 *
 * 404 and the existing `NOT_FOUND` code rather than a new one. The approval is
 * genuinely a resource that does not exist: either it was never raised, it has
 * already been answered, or the run finished and Mastra deleted its snapshot.
 * Minting a code for it would oblige every client to learn a distinction it
 * cannot act on differently — it retries by reading
 * `GET /agent/threads/{id}/pending-approval` either way.
 *
 * It is deliberately indistinguishable from `ThreadNotFoundException` in the
 * envelope, but it is only reachable *after* `requireOwned` has succeeded, so it
 * discloses nothing about a thread the caller does not own.
 */
export class NoPendingApprovalException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('No tool call in this conversation is waiting for approval');
  }
}
