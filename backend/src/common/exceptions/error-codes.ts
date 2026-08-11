/**
 * The stable, machine-readable failure vocabulary of this API.
 *
 * The frontend branches on `code`, never on `message` — messages are for humans
 * and may be reworded at any time. Keep this in step with the table in
 * docs/04-api-contract.md §2.
 */
export const ERROR_CODES = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  EMAIL_ALREADY_REGISTERED: 'EMAIL_ALREADY_REGISTERED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  RATE_LIMITED: 'RATE_LIMITED',
  /**
   * The language-model provider could not serve the turn — most often its own
   * quota, sometimes an outage.
   *
   * Deliberately **not** `RATE_LIMITED`. That code means *this* server's
   * throttler and comes with a `Retry-After` the client can obey; telling a
   * client it exceeded a limit it never approached would send it into a backoff
   * for a fault it cannot influence. The two failures look identical in a status
   * code and are completely different to act on, which is exactly what the
   * `code` field exists to distinguish.
   */
  MODEL_UNAVAILABLE: 'MODEL_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** The single error envelope every failed request returns. */
export interface ErrorResponse {
  statusCode: number;
  code: ErrorCode;
  message: string;
  timestamp: string;
  path: string;
  requestId?: string;
  /** Field-level detail; present for VALIDATION_FAILED only. */
  details?: { field: string; message: string }[];
}
