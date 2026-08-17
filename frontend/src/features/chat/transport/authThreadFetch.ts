import type { HttpChatTransportInitOptions, UIMessage } from "ai"

import { getAccessToken } from "@/lib/authToken"
import { ApiError, toApiError, toApiErrorFromResponse } from "@/lib/errors"
import { refreshAccessToken } from "@/lib/session"

/**
 * The chat endpoint's `fetch`, and the only place the streaming contract's
 * awkward parts are handled.
 *
 * Plan 04 D7: chat cannot go through axios. The Bearer token must travel in a
 * header rather than a URL, and the body must stay a stream rather than being
 * buffered into `response.data`. So the AI SDK's transport is given this
 * function, which the SDK calls in place of the global `fetch` and whose
 * `Response` it then consumes (`ai/dist/index.mjs:13653`).
 *
 * Three things happen here that cannot happen anywhere else, each because of
 * where the boundary between "before the stream" and "after the stream" falls.
 */

/** Named so the header cannot be misspelled in two places. */
export const THREAD_ID_HEADER = "X-Thread-Id"

/**
 * The SDK's own type for the `fetch` option.
 *
 * Derived from the transport's options rather than imported: `ai` re-exports
 * `HttpChatTransportInitOptions` but **not** `FetchFunction`, which it only
 * imports from `@ai-sdk/provider-utils` for internal use. Reaching into that
 * package directly would depend on a transitive dependency; deriving it from
 * the public type cannot drift from what the transport actually accepts.
 */
type ChatFetch = NonNullable<HttpChatTransportInitOptions<UIMessage>["fetch"]>

export interface AuthThreadFetchOptions {
  /**
   * Called with `X-Thread-Id` when the server sent one.
   *
   * It is **withheld** on the one turn that both started a conversation and was
   * refused as out of scope, because the thread created for that turn is
   * withdrawn again (CLAUDE.md §4.7.2). So this callback not firing is
   * meaningful: the caller must not create a sidebar entry, and must send no
   * `threadId` on the next message.
   */
  onThreadId?: (threadId: string) => void
}

/** Bearer, rebuilt from the live token rather than from whatever was captured. */
function withBearer(init: RequestInit | undefined, token: string): RequestInit {
  const headers = new Headers(init?.headers)
  headers.set("Authorization", `Bearer ${token}`)
  return { ...init, headers }
}

export function createAuthThreadFetch({
  onThreadId,
}: AuthThreadFetchOptions = {}): ChatFetch {
  return async (input, init) => {
    // 1. Pre-flight. A 401 *after* the response has begun streaming has no
    //    error envelope and cannot be recovered — `AllExceptionsFilter` returns
    //    early once headers are sent (CLAUDE.md §4.5.17). So authentication is
    //    resolved before the request rather than reacted to during it.
    //
    //    `refreshAccessToken` is imported from `lib/session` on purpose: it is
    //    the *same* single-flight promise the axios interceptor uses. A second
    //    implementation here would be a second racer, and a replayed refresh is
    //    treated as theft and revokes the whole token family.
    let token = getAccessToken()
    if (!token) {
      token = await refreshAccessToken()
    }

    let response: Response
    try {
      response = await fetch(input, withBearer(init, token))
    } catch (error) {
      // A dropped connection or a DNS failure. `fetch` rejects with a bare
      // `TypeError`; normalising it here means `onError` sees the same
      // `ApiError` shape every other failure produces.
      throw toApiError(error)
    }

    // 2. A pre-stream 401 is recoverable, and only this one is. Branching on
    //    the status alone would be a bug rather than a simplification: the API
    //    answers 401 with `INVALID_CREDENTIALS` in places where refreshing then
    //    retrying loops forever (frontend conventions §9.4). One retry, never
    //    more — the request carries `__retried` in spirit, and a second failure
    //    means the session is genuinely over.
    if (response.status === 401) {
      const failure = await toApiErrorFromResponse(response)

      if (failure.code === "UNAUTHENTICATED") {
        const renewed = await refreshAccessToken()
        response = await fetch(input, withBearer(init, renewed))
      } else {
        throw failure
      }
    }

    // 3. Build the error here, while the `Response` still exists.
    //
    //    Left alone, the SDK answers a non-ok response with
    //    `new Error(await response.text())` — the envelope JSON as a bare
    //    string, headers discarded. `onError` would then be unable to tell a
    //    429 from a 503, and `Retry-After` would be gone entirely. Throwing
    //    from inside this function means the SDK never reaches that branch and
    //    `onError` receives a real `ApiError`.
    if (!response.ok) {
      throw await toApiErrorFromResponse(response)
    }

    const threadId = response.headers.get(THREAD_ID_HEADER)
    if (threadId) {
      onThreadId?.(threadId)
    }

    // The `Response` is returned untouched. Reading `response.body` here would
    // lock the stream the SDK is about to consume; only headers are inspected,
    // and the error path above reads a `clone()`.
    return response
  }
}

/** Re-exported so callers need one import for the transport's failure type. */
export { ApiError }
