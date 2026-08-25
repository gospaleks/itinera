import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/**
 * Nothing in this conversation is waiting for the traveller to choose.
 *
 * 404 and the existing `NOT_FOUND` code, for the reasons
 * `NoPendingApprovalException` gives and on the same evidence: the selection is
 * genuinely a resource that does not exist — it was never raised, it has already
 * been answered, or the run finished and Mastra deleted its snapshot. A client
 * recovers the same way in all three cases, by reading
 * `GET /agent/threads/{id}/pending-selection`, so a code per cause would oblige
 * every client to learn a distinction it cannot act on.
 *
 * Reachable only *after* `requireOwned` has succeeded, so being indistinguishable
 * from `ThreadNotFoundException` in the envelope discloses nothing about a
 * thread the caller does not own.
 *
 * **Separate from the approval exception rather than shared with it**, even
 * though the two produce an identical envelope. They are answered on different
 * routes and recovered from through different endpoints, and a caller that
 * confused them would send the traveller's choice to the approval route. The
 * distinction costs one file and removes a whole class of mistake.
 */
export class NoPendingSelectionException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.NOT_FOUND;
  readonly httpStatus = 404;

  constructor() {
    super('No tool call in this conversation is waiting for a selection');
  }
}
