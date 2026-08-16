import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import {
  AuthSessionSchema,
  RegisterRequestSchema,
  type RegisterFormValues,
} from "@/features/auth/api/schemas"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { setAccessToken } from "@/lib/authToken"

/**
 * Creates an account and signs in, in one request.
 *
 * Registration returns a full session, so there is no "now sign in" step and no
 * verification wall: the address is confirmed later through a link, and the
 * account is usable immediately (`docs/04-api-contract.md` §3.2). The unverified
 * state is surfaced by the shell's banner, not by blocking the app.
 *
 * `confirmPassword` is stripped by `RegisterRequestSchema` rather than by hand.
 * The backend's DTO is a closed object, so sending the extra key would be a 400
 * — and the transform means the stripping cannot be forgotten at a call site.
 */
export function useRegister() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (values: RegisterFormValues) => {
      const body = RegisterRequestSchema.parse(values)
      const { data } = await api.post(toPath(apiRoutes.auth.register()), body)

      return AuthSessionSchema.parse(data)
    },
    onSuccess: (session) => {
      setAccessToken(session.accessToken)
      queryClient.setQueryData(apiRoutes.users.me(), session.user)
    },
  })
}
