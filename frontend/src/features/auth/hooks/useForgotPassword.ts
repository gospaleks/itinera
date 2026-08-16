import { useMutation } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type { ForgotPasswordFormValues } from "@/features/auth/api/schemas"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"

/**
 * Starts password recovery.
 *
 * **204 always, whether or not the account exists**, and the UI must preserve
 * that. The backend goes to real lengths here — both branches do exactly one
 * indexed lookup, mail is dispatched without awaiting delivery so response time
 * cannot disclose which branch ran, and the rate limit is keyed on the submitted
 * address rather than the caller so the counter advances identically for a real
 * and an invented address (`docs/04-api-contract.md` §3.9).
 *
 * A client that rendered "no account with that email" would hand back the
 * enumeration oracle the whole endpoint is shaped to close. The page shows one
 * neutral confirmation for every address.
 */
export function useForgotPassword() {
  return useMutation({
    mutationFn: async (values: ForgotPasswordFormValues) => {
      await api.post(toPath(apiRoutes.auth.forgotPassword()), values)
    },
  })
}
