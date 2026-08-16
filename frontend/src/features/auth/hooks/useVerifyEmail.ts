import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { VerifyEmailResponseSchema } from "@/features/auth/api/schemas"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"

/**
 * Redeems the token out of a verification link.
 *
 * The response is deliberately the narrow `{ emailVerified }` and not the user:
 * the route is public, reached from an emailed link with no access token, so
 * answering with an address or a display name would turn a leaked link into a
 * disclosure about the account behind it (`docs/04-api-contract.md` §3.7).
 *
 * `INVALID_TOKEN` (a **400**, not a 401) covers unknown, expired, wrong-type and
 * already-spent as one indistinguishable code — telling them apart would confirm
 * which links had once been valid. The page therefore treats it as "this link no
 * longer works", not as an error to apologise for; a second click on a link that
 * already worked lands here and is benign.
 *
 * The `/users/me` invalidation matters for the signed-in case: the banner and the
 * user-menu badge both read `emailVerified` from that query, and nothing else
 * would tell them the flag just moved.
 */
export function useVerifyEmail() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (token: string) => {
      const { data } = await api.post(toPath(apiRoutes.auth.verifyEmail()), {
        token,
      })

      return VerifyEmailResponseSchema.parse(data)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: apiRoutes.users.me() })
    },
  })
}
