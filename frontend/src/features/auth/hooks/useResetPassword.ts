import { useMutation } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type { ResetPasswordRequest } from "@/features/auth/api/schemas"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"

/**
 * Completes password recovery.
 *
 * 204 with no body and no tokens: a reset link cannot be turned directly into a
 * session, so the page sends the user to sign in rather than into the app
 * (`docs/04-api-contract.md` §3.10). Every refresh token for the account was just
 * revoked in the same transaction, which is why there is nothing to keep.
 *
 * Redeeming the link also **confirms the address**, because a link delivered to
 * the mailbox proves control of it exactly as a verification token does. So an
 * account that never opened its verification email reports
 * `emailVerified: true` after this — the banner disappearing without the user
 * having clicked "verify" is correct, not a bug.
 */
export function useResetPassword() {
  return useMutation({
    mutationFn: async (body: ResetPasswordRequest) => {
      await api.post(toPath(apiRoutes.auth.resetPassword()), body)
    },
  })
}
