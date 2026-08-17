import { isAxiosError } from "axios"
import { z } from "zod"

/**
 * One error type for the whole application, and a normaliser that never throws.
 *
 * ## The envelope is not what plan 04 says it is
 *
 * The plan (§"Wire contract", and again in stage 1) describes
 * `{ statusCode, errorCode, message, details? }`. Verified against
 * `backend/src/common/exceptions/error-codes.ts:36-45`, the field is **`code`**,
 * not `errorCode`, and there are three more fields. A schema written from the
 * plan would reject every error the backend sends and degrade all of them to
 * "unrecognised", which is exactly the failure this module exists to prevent.
 *
 * `backend/openapi.json` cannot settle this either way: every `>= 400` response
 * in it is description-only, with no schema, so a generated client types error
 * bodies as `unknown`. The backend's TypeScript interface is the authority.
 */

/** The backend's `ErrorCode` union, mirrored. */
export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "INVALID_CREDENTIALS",
  "UNAUTHENTICATED",
  "INVALID_REFRESH_TOKEN",
  "FORBIDDEN",
  "NOT_FOUND",
  "EMAIL_ALREADY_REGISTERED",
  "INVALID_TOKEN",
  "RATE_LIMITED",
  "MODEL_UNAVAILABLE",
  "INTERNAL_ERROR",
] as const

export type ServerErrorCode = (typeof ERROR_CODES)[number]

/**
 * Conditions that never reached the server, kept deliberately distinct from the
 * server's vocabulary. A dropped connection is not an `INTERNAL_ERROR`, and
 * collapsing the two would make "the server failed" and "you are offline"
 * indistinguishable in the UI — which are the two cases a user most needs told
 * apart.
 */
export type ClientErrorCode = "NETWORK" | "TIMEOUT" | "CANCELED" | "UNKNOWN"

export type ApiErrorCode = ServerErrorCode | ClientErrorCode

export interface FieldError {
  field: string
  message: string
}

/**
 * `code` is `z.string()` rather than `z.enum(ERROR_CODES)` on purpose: an
 * unrecognised code from a newer backend should still parse as an error with a
 * usable message, not fall through to the "no envelope" branch and lose it.
 * `isServerErrorCode` narrows where a caller actually needs the union.
 */
export const ErrorEnvelopeSchema = z.object({
  statusCode: z.number(),
  code: z.string(),
  message: z.string(),
  timestamp: z.string().optional(),
  path: z.string().optional(),
  requestId: z.string().optional(),
  details: z
    .array(z.object({ field: z.string(), message: z.string() }))
    .optional(),
})

export function isServerErrorCode(code: string): code is ServerErrorCode {
  return (ERROR_CODES as readonly string[]).includes(code)
}

/**
 * A class extending `Error`, not a plain object: React Query stores it as the
 * query's `error`, error boundaries re-throw it, and `instanceof` is how a
 * component tells our failures from a genuine programming bug.
 */
export class ApiError extends Error {
  /** HTTP status, or 0 when the request never got a response. */
  readonly status: number
  readonly code: ApiErrorCode
  /** Per-field messages — only ever present on `VALIDATION_FAILED`. */
  readonly details?: FieldError[]
  /** Correlates with the backend log line for the same request. */
  readonly requestId?: string
  /** Seconds, from `Retry-After`. Only ever set on `RATE_LIMITED`. */
  readonly retryAfterSeconds?: number

  constructor(init: {
    message: string
    status: number
    code: ApiErrorCode
    details?: FieldError[]
    requestId?: string
    retryAfterSeconds?: number
  }) {
    super(init.message)
    this.name = "ApiError"
    this.status = init.status
    this.code = init.code
    this.details = init.details
    this.requestId = init.requestId
    this.retryAfterSeconds = init.retryAfterSeconds
  }

  /** True when the caller should give up rather than retry. */
  get isClientFault(): boolean {
    return this.status >= 400 && this.status < 500
  }
}

/** `Retry-After` is emitted as integer seconds, never as an HTTP date. */
function readRetryAfter(headers: unknown): number | undefined {
  if (typeof headers !== "object" || headers === null) return undefined

  const raw = (headers as Record<string, unknown>)["retry-after"]
  const seconds = Number(raw)

  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
}

/**
 * A status the backend maps to a code, for responses that carry no envelope —
 * a proxy's HTML error page, for instance. Mirrors `STATUS_TO_CODE` in
 * `all-exceptions.filter.ts:21-27`.
 *
 * Note the backend itself does *not* guarantee this correspondence: an
 * unmapped framework status keeps its status but reports `INTERNAL_ERROR`, so
 * a caller must read `code` and `status` independently rather than deriving one
 * from the other. This function is the last resort, used only when there is no
 * `code` to read.
 */
function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return "VALIDATION_FAILED"
    case 401:
      return "UNAUTHENTICATED"
    case 403:
      return "FORBIDDEN"
    case 404:
      return "NOT_FOUND"
    case 429:
      return "RATE_LIMITED"
    default:
      return "INTERNAL_ERROR"
  }
}

/**
 * Normalises anything that can be thrown into an `ApiError`.
 *
 * It must survive, without throwing: a well-formed envelope; the health
 * probes' completely different body (Terminus's `{ status, info, error,
 * details }`, which has no `code` and whose `details` is an object rather than
 * an array); an HTML error page; a network failure with no response at all; a
 * timeout; and an aborted request. Anything this function throws would be
 * thrown from inside a `catch`, replacing the real failure with a second one.
 */
/**
 * The same normalisation, for a `fetch` `Response` instead of an axios error.
 *
 * The streaming chat endpoint is the only thing in this application that does
 * not go through axios (plan 04 D7 — the token must stay in a header and the
 * body must stay a stream), so its failures arrive as a `Response` object and
 * `toApiError` cannot see them.
 *
 * **This exists because of what the AI SDK does otherwise.** On a non-ok
 * response `HttpChatTransport.sendMessages` throws
 * `new Error(await response.text())` (`ai/dist/index.mjs:13664-13668`) — a bare
 * `Error` whose *message* is the envelope JSON as a string, with the headers
 * discarded. `useChat`'s `onError` would then have no `code` to branch on and no
 * `Retry-After` at all, so a 429 could not show a countdown and a 503
 * `MODEL_UNAVAILABLE` could not be told from a genuine fault. The transport's
 * custom `fetch` therefore builds the error itself, while it still holds the
 * real `Response`, and throws that instead.
 *
 * Reads a clone, so the caller's response body stays untouched.
 */
export async function toApiErrorFromResponse(
  response: Response,
): Promise<ApiError> {
  // `?? undefined` is load-bearing: `headers.get` answers `null` for an absent
  // header, and `Number(null)` is `0` — which is finite and non-negative, so a
  // response with no `Retry-After` would report a retry delay of zero seconds.
  // The axios path never hits this because a missing key reads as `undefined`.
  const retryAfterSeconds = readRetryAfter({
    "retry-after": response.headers.get("retry-after") ?? undefined,
  })

  let body: unknown
  try {
    body = await response.clone().json()
  } catch {
    // An empty body, an HTML error page, or a truncated one. Not a failure —
    // the status still carries a usable answer, which is what the fallback
    // below is for.
    body = undefined
  }

  const parsed = ErrorEnvelopeSchema.safeParse(body)

  if (parsed.success) {
    const envelope = parsed.data
    return new ApiError({
      message: envelope.message,
      status: response.status,
      code: isServerErrorCode(envelope.code)
        ? envelope.code
        : codeForStatus(response.status),
      details: envelope.details,
      requestId: envelope.requestId,
      retryAfterSeconds,
    })
  }

  return new ApiError({
    message: "The server returned an unexpected response.",
    status: response.status,
    code: codeForStatus(response.status),
    retryAfterSeconds,
  })
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error

  if (isAxiosError(error)) {
    if (error.code === "ERR_CANCELED") {
      return new ApiError({
        message: "The request was cancelled.",
        status: 0,
        code: "CANCELED",
      })
    }

    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return new ApiError({
        message: "The request timed out.",
        status: 0,
        code: "TIMEOUT",
      })
    }

    const response = error.response

    if (!response) {
      return new ApiError({
        message: "Could not reach the server. Check your connection.",
        status: 0,
        code: "NETWORK",
      })
    }

    const retryAfterSeconds = readRetryAfter(response.headers)
    const parsed = ErrorEnvelopeSchema.safeParse(response.data)

    if (parsed.success) {
      const envelope = parsed.data
      return new ApiError({
        // The 429 message is the throttler library's internal string
        // ("ThrottlerException: Too Many Requests") and is not user-facing
        // copy. Callers branch on `code` and supply their own wording; the raw
        // message is kept here only so a log or a bug report can show it.
        message: envelope.message,
        status: response.status,
        code: isServerErrorCode(envelope.code)
          ? envelope.code
          : codeForStatus(response.status),
        details: envelope.details,
        requestId: envelope.requestId,
        retryAfterSeconds,
      })
    }

    // A response with no envelope: a health probe, a proxy error page, or
    // something upstream of the application entirely.
    return new ApiError({
      message: error.message || "The server returned an unexpected response.",
      status: response.status,
      code: codeForStatus(response.status),
      retryAfterSeconds,
    })
  }

  if (error instanceof Error) {
    return new ApiError({
      message: error.message,
      status: 0,
      code: "UNKNOWN",
    })
  }

  return new ApiError({
    message: "An unexpected error occurred.",
    status: 0,
    code: "UNKNOWN",
  })
}
