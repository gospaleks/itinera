import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/**
 * The answer does not fit the call it claims to answer.
 *
 * 400 `VALIDATION_FAILED`, because every one of its three causes is a bad
 * request rather than a missing resource: the pending call wants an approval and
 * not a choice, the `resumeData` does not satisfy the tool's own `resumeSchema`,
 * or the chosen option was never among the ones offered.
 *
 * **Why the last one is checked here at all**, when Mastra validates `resumeData`
 * against `resumeSchema` itself (`tool-qGw4ZhYO.js:667-670`): that validation
 * happens *inside* the resumed run, which is past `writeHead`, where
 * `AllExceptionsFilter` returns early on `headersSent` (CLAUDE.md §4.5.17). A
 * failure there arrives as an error object buried in a tool result rather than
 * as a status a client can branch on. Checking before `resumeStream` is what
 * buys the error envelope — and the option-id check has no framework equivalent
 * at all, since only the run's own snapshot knows what was offered.
 *
 * Carries a message rather than three subclasses: the causes differ in what the
 * developer should look at and not in what the client should do, and the client
 * cannot retry any of them without a different body.
 */
export class InvalidSelectionException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.VALIDATION_FAILED;
  readonly httpStatus = 400;

  constructor(message: string) {
    super(message);
  }
}
