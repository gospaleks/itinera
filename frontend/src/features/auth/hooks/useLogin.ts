import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import {
  AuthSessionSchema,
  type LoginFormValues,
} from "@/features/auth/api/schemas"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { setAccessToken } from "@/lib/authToken"

/**
 * Opens a session.
 *
 * Two things happen on success and both matter. The access token goes into the
 * module holder, which is what every later request reads. And the user object the
 * response already carries is written straight into the `/users/me` cache — the
 * shapes are identical by backend decision (one `UserResponseSchema` across the
 * API), so priming it saves a round trip and, more usefully, means the shell has
 * a user the instant it mounts rather than one frame later.
 *
 * The refresh token is not here and cannot be: it is an httpOnly cookie the
 * browser stores from `Set-Cookie` and JavaScript never sees.
 */
export function useLogin() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (values: LoginFormValues) => {
      const { data } = await api.post(toPath(apiRoutes.auth.login()), values)

      return AuthSessionSchema.parse(data)
    },
    onSuccess: (session) => {
      setAccessToken(session.accessToken)
      queryClient.setQueryData(apiRoutes.users.me(), session.user)
    },
  })
}
