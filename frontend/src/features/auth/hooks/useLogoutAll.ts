import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { clearAccessToken } from "@/lib/authToken"
import { toast } from "@/components/ui/toast"

/**
 * Revokes every refresh token for the account, this device's included.
 *
 * What it does **not** do is invalidate access tokens already issued: verifying
 * one reads no database ([ADR-0001](../../../../docs/adr/0001-no-database-lookup-when-verifying-an-access-token.md)),
 * so the guarantee is "no new access token can be minted" and the window is
 * bounded by `JWT_ACCESS_TTL`. Another device stays usable until its current
 * token expires. The UI must not promise more than that — the menu item says
 * "Log out of all devices", not "end all sessions now".
 *
 * Unlike `useLogout` this one tears down on success only. It is authenticated
 * (Bearer, not the cookie) and not idempotent in the same way, so a failure means
 * the other sessions are still live; signing this device out then would hide that
 * from the only person who can retry it.
 *
 * ## Why the toast is here and not at the call site
 *
 * **This mutation unmounts its own caller.** `clearAccessToken()` flips
 * `AuthProvider` to unauthenticated, `ProtectedRoute` redirects, and the sidebar
 * — with the `UserMenu` that called `mutate()` — comes off the tree. React Query
 * only runs the callbacks passed to `mutate(vars, { onSuccess })` while the
 * observer still has listeners (`mutationObserver.js:77`,
 * `if (this.#mutateOptions && this.hasListeners())`), so anything put there is
 * **silently skipped**. That is not a subtle failure to reason about later: it
 * was observed as "it signs me out but no toast appears", and the sign-out still
 * happened because `ProtectedRoute` did it rather than the skipped callback.
 *
 * Hook-level callbacks belong to the mutation, not to whoever rendered it, and
 * always run. Any outcome a *self-unmounting* mutation must report goes here.
 */
export function useLogoutAll() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async () => {
      await api.post(toPath(apiRoutes.auth.logoutAll()))
    },
    onSuccess: () => {
      toast.add({
        title: "Signed out everywhere",
        description:
          // Not "all sessions ended". Access tokens already issued stay valid
          // until they expire, because verifying one reads no database
          // (ADR-0001), and this was confirmed on the wire. Promising more than
          // that would be a lie the UI cannot keep.
          "No device can renew its session. Any that are open will drop within the hour.",
        type: "success",
      })

      clearAccessToken()
      queryClient.clear()
    },
    onError: (error) => {
      // Safe to report from here too, and consistent: a failure leaves the
      // caller mounted, but keeping both outcomes in one place is what stops
      // the next person reintroducing the bug above.
      toast.add({
        title: "Could not sign out everywhere",
        description:
          error.code === "RATE_LIMITED"
            ? "Too many attempts. Try again later."
            : error.message,
        type: "error",
      })
    },
  })
}
