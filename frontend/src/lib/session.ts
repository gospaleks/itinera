import axios from "axios"
import { z } from "zod"

import { apiRoutes } from "@/config/apiRoutes"
import { API_URL } from "@/config/env"
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from "@/lib/authToken"
import { toPath } from "@/lib/apiPath"
import { toApiError } from "@/lib/errors"

/**
 * Renewing the access token, exactly once at a time.
 *
 * ## Why single-flight is a correctness requirement, not an optimisation
 *
 * `POST /auth/refresh` **rotates** the refresh cookie: the token presented is
 * spent the moment the response is written, whether or not it reaches us. The
 * backend treats replaying a spent token as **theft** and revokes the entire
 * token family — every descendant refresh token for that lineage
 * (`backend/src/modules/auth/token.service.ts:275-291`, proven end to end in
 * `backend/test/auth.e2e-spec.ts:241-267`).
 *
 * So if three requests 401 at once and each fires its own refresh, one succeeds
 * and the others are replays. The replays do not merely waste a request: they
 * destroy the session the first one just renewed, and the user is logged out
 * for no reason they can see. Collapsing every concurrent caller onto one
 * in-flight promise is what prevents that, and it is the whole reason this
 * module exists as a module rather than as a closure inside the interceptor.
 *
 * That last point matters for stage 3. Plan 04 D7 requires the chat transport's
 * custom `fetch` to use *the same* refresh as axios. Two independent
 * single-flight implementations are not single-flight — they are two racers.
 * Both consumers import `refreshAccessToken` from here.
 */

/**
 * A client with **no interceptors**, used only for the refresh call.
 *
 * Plan 04 proposes flagging the refresh request so the response interceptor
 * skips it. A separate client is better: it makes recursion structurally
 * impossible rather than conditionally avoided, and it breaks what would
 * otherwise be an import cycle between this module and `axios.ts`.
 *
 * `withCredentials` is mandatory — the refresh token is an httpOnly cookie
 * scoped to `/api/v1/auth`, and it is the request's only credential. There is
 * no body and no header the client could use instead.
 */
const refreshClient = axios.create({
  baseURL: API_URL,
  withCredentials: true,
})

/** The refresh response carries tokens only — never the user (`auth.e2e-spec.ts:205`). */
const RefreshResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number(),
})

let inFlight: Promise<string> | null = null

let onSessionExpired: (() => void) | null = null

/**
 * Registers what happens when the session ends involuntarily.
 *
 * Plan 04 has the interceptor "redirect to `/login`". It cannot: stage 1 has no
 * router, and assigning `window.location` would hard-navigate and throw away
 * the SPA's state along with any unsaved input. Stage 2's `AuthProvider`
 * registers a handler here that clears the user and lets `ProtectedRoute` do an
 * ordinary client-side redirect.
 */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler
}

/**
 * Ends the session because the server said so — a refresh that failed.
 *
 * Deliberately *not* what a deliberate logout calls: signing out is a normal
 * navigation, not an expiry, and firing the expiry handler for it would show
 * the user a "your session ended" affordance they just asked for. Stage 2's
 * logout clears the token itself.
 */
export function endSession(): void {
  clearAccessToken()
  onSessionExpired?.()
}

export function refreshAccessToken(): Promise<string> {
  // The entire mitigation, in one line: a second caller arriving while a
  // refresh is open gets the *same* promise rather than starting a rotation
  // that would invalidate the first.
  if (inFlight) return inFlight

  // A refresh speaks only for the session it set out to renew. Since the boot
  // refresh stopped gating the sign-in screens (`sessionHint.ts`), a refresh
  // can still be open — for ~25 s against a sleeping API — while the visitor
  // signs in, or signs out, by another route. Its answer is then about a
  // session that no longer exists: a 401 for a cookie that was never there must
  // not clear the token the sign-in just set, and a late success must not sign
  // back in somebody who has just signed out.
  const startedWith = getAccessToken()
  const superseded = () => getAccessToken() !== startedWith

  inFlight = refreshClient
    .post(toPath(apiRoutes.auth.refresh()))
    .then((response) => {
      const { accessToken } = RefreshResponseSchema.parse(response.data)
      if (superseded()) return getAccessToken() ?? accessToken
      setAccessToken(accessToken)
      return accessToken
    })
    .catch((error: unknown) => {
      // Every failure here is 401 INVALID_REFRESH_TOKEN and they are
      // deliberately indistinguishable — missing, expired, revoked, replayed
      // and family-revoked all look identical. The only correct reaction is to
      // drop the token and hand over to the expiry handler. Never retry: a
      // retry of a rotation failure is itself a replay.
      if (!superseded()) endSession()
      throw toApiError(error)
    })
    .finally(() => {
      // Cleared in `finally` rather than in each branch so a later 401 can open
      // a fresh cycle. Leaving a settled promise here would make every
      // subsequent refresh resolve instantly with a stale token.
      inFlight = null
    })

  return inFlight
}
