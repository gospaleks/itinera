import { DomainException, ERROR_CODES, type ErrorCode } from '../../common';

/**
 * The model provider refused or failed the turn.
 *
 * 503 rather than 500, because nothing is wrong with this server or with the
 * request: an upstream dependency is unavailable, and the honest reading for a
 * client is "try again later" rather than "you found a bug". On a free tier the
 * overwhelmingly common cause is the provider's own quota, which is temporary
 * by definition.
 *
 * **It can only ever be thrown before the first byte of the stream.** Once
 * `pipeUIMessageStreamToResponse` has written the status line,
 * `AllExceptionsFilter` returns early on `headersSent` and no envelope is
 * possible (CLAUDE.md §4.5.17) — a failure after that point stays an `error`
 * part inside the stream. `peekUpstreamFailure` in `../model-failure` is what
 * moves the common case to the near side of that line.
 */
export class ModelUnavailableException extends DomainException {
  readonly code: ErrorCode = ERROR_CODES.MODEL_UNAVAILABLE;
  readonly httpStatus = 503;

  constructor(
    /** The upstream status, when the provider gave one. Logged, never returned. */
    readonly upstreamStatus?: number,
  ) {
    super(
      upstreamStatus === 429
        ? 'The travel assistant has reached its usage limit. Please try again shortly.'
        : 'The travel assistant is temporarily unavailable. Please try again shortly.',
    );
  }
}
