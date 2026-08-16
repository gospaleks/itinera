import { useMutation } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"

/**
 * Sends a fresh verification email to the signed-in user.
 *
 * 204 either way, including on an already-verified account — where nothing is
 * issued and nothing is sent (`docs/04-api-contract.md` §3.8). So the UI cannot
 * read "sent" out of the status, and must not claim more than it knows: the
 * confirmation says a link is on its way if the address still needs confirming.
 *
 * Limited to **3 per hour**, one of the tightest limits in the API, so a 429 here
 * is genuinely reachable by an impatient user rather than only by abuse. Callers
 * branch on `code === "RATE_LIMITED"` and write their own copy — never the
 * throttler's own message (conventions §9.7).
 */
export function useResendVerification() {
  return useMutation({
    mutationFn: async () => {
      await api.post(toPath(apiRoutes.auth.resendVerification()))
    },
  })
}
