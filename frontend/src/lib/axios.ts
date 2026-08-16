import axios, { type InternalAxiosRequestConfig } from "axios"

import { API_URL } from "@/config/env"
import { getAccessToken } from "@/lib/authToken"
import { ApiError, toApiError } from "@/lib/errors"
import { refreshAccessToken } from "@/lib/session"

/**
 * The HTTP client every non-streaming request goes through.
 *
 * Streaming chat does not: it uses `fetch` so the bearer stays in a header and
 * out of the URL, and because a response that has begun streaming has no error
 * envelope to interpret (plan 04 D7, stage 3).
 */

/**
 * Marks a request that has already been replayed after a refresh, so one
 * request can trigger at most one renewal. Without it, a token that is somehow
 * rejected immediately after being minted would refresh, replay, 401, refresh,
 * and loop until the 30/min limit answered 429.
 */
interface RetryableConfig extends InternalAxiosRequestConfig {
  __retried?: boolean
}

export const api = axios.create({
  baseURL: API_URL,
  // Required for the refresh cookie. Harmless elsewhere — the cookie's path is
  // `/api/v1/auth`, so the browser does not attach it to any other route.
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const token = getAccessToken()

  if (token) {
    config.headers.set("Authorization", `Bearer ${token}`)
  }

  return config
})

api.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    const apiError = toApiError(error)
    const config = axios.isAxiosError(error)
      ? (error.config as RetryableConfig | undefined)
      : undefined

    if (!config || config.__retried) {
      throw apiError
    }

    // Three codes share status 401 and want opposite handling, so branching on
    // the status alone is wrong:
    //
    //   UNAUTHENTICATED       the access token expired  → renew and replay
    //   INVALID_CREDENTIALS   the password was wrong    → the form's problem
    //   INVALID_REFRESH_TOKEN the session is over       → already handled
    //
    // This is not hypothetical. `POST /auth/change-password` answers 401 with
    // *either* UNAUTHENTICATED or INVALID_CREDENTIALS, so an interceptor keyed
    // on the status would refresh, replay, get the same wrong-password 401,
    // and loop there indefinitely.
    if (apiError.status !== 401 || apiError.code !== "UNAUTHENTICATED") {
      throw apiError
    }

    config.__retried = true

    let token: string
    try {
      token = await refreshAccessToken()
    } catch (refreshError: unknown) {
      // `session.ts` has already cleared the token and notified the expiry
      // handler, so nothing more is owed here.
      //
      // The refresh's failure is surfaced in preference to the original 401,
      // because it is the more useful of the two: INVALID_REFRESH_TOKEN tells a
      // component the session ended, where UNAUTHENTICATED would suggest this
      // one request was unauthorised. Falling back to `apiError` only covers
      // the case where something non-ApiError escaped.
      throw refreshError instanceof ApiError ? refreshError : apiError
    }

    config.headers.set("Authorization", `Bearer ${token}`)

    return api.request(config)
  }
)
