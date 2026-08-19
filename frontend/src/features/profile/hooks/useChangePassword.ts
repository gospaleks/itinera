import { useMutation } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"
import type { ChangePasswordFormValues } from "@/features/profile/api/schemas"

/**
 * Changing the account password.
 *
 * It lives in `profile/` rather than `auth/` because a mutation belongs to the
 * feature whose page fires it (conventions §3), and the security section is part
 * of `/profile`. It borrows only auth's *schema*, which is that feature's public
 * surface.
 *
 * ## Three things a caller will otherwise get wrong
 *
 * **A wrong current password is `INVALID_CREDENTIALS` (401), not
 * `VALIDATION_FAILED`** — the server answers that way deliberately, because
 * saying "invalid" would disclose that the stored password no longer satisfies
 * current policy. The axios interceptor refreshes only on `UNAUTHENTICATED`, so
 * this 401 reaches the form rather than looping (conventions §9.4). The caller
 * puts it on the `currentPassword` field.
 *
 * **The limit is five an hour.** A 429 here arrives in a couple of milliseconds
 * and looks exactly like a dead button, which is why it gets its own sentence
 * rather than the throttler's internal message (§9.7).
 *
 * **This session survives.** The server revokes every *other* refresh token and
 * spares the one that made the request — it emits no `Set-Cookie` at all — so
 * the copy says other devices, not "you have been signed out".
 */
export function useChangePassword() {
  return useMutation({
    mutationFn: async (values: ChangePasswordFormValues) => {
      await api.post(toPath(apiRoutes.auth.changePassword()), {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      })
    },
    onSuccess: () => {
      toast.add({
        title: "Password changed",
        description:
          "Every other device has been signed out. This one has not.",
        type: "success",
      })
    },
    onError: (error) => {
      // A wrong current password is the form's to show, on the field it belongs
      // to; the caller stays mounted, so it handles that one itself.
      if (error.code === "INVALID_CREDENTIALS") return

      toast.add({
        title: "Could not change your password",
        description:
          error.code === "RATE_LIMITED"
            ? "You can change your password five times an hour. Try again later."
            : error.message,
        type: "error",
      })
    },
  })
}
