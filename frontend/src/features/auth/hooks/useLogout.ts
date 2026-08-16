import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { clearAccessToken } from "@/lib/authToken"

/**
 * Signs out of this device.
 *
 * The local teardown runs in `onSettled`, not `onSuccess`, and that is the point:
 * the route is idempotent and answers 204 even for a missing or invalid cookie,
 * so a failure here is almost always the network. Leaving the user signed in
 * because the sign-out request did not arrive would be the wrong half to keep —
 * the token in memory is the only thing standing between them and a signed-out
 * app, and dropping it is exactly what they asked for.
 *
 * It clears the token directly rather than calling `endSession()`. That helper
 * fires the session-expired handler, and signing out is a navigation the user
 * chose, not an expiry to be announced back to them (conventions §9.5).
 *
 * **The redirect is `ProtectedRoute`'s, and the caller must not add its own.**
 * Clearing the token unmounts the sidebar that called this, and React Query
 * skips `mutate(vars, { onSettled })` once the observer has no listeners
 * (`mutationObserver.js:77`) — so a `navigate()` passed there never runs. It
 * looks like it works only because `ProtectedRoute` redirects anyway. See
 * `useLogoutAll` for the version of this that cost a visible bug.
 *
 * No toast: the user asked for this and the screen change is the confirmation.
 */
export function useLogout() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      await api.post(toPath(apiRoutes.auth.logout()))
    },
    onSettled: () => {
      clearAccessToken()
      // Every cached query belongs to the account that just left. `clear()`
      // rather than `removeQueries` per key, so a query added by a later stage
      // cannot be forgotten here and leak into the next session's screens.
      queryClient.clear()
    },
  })
}
