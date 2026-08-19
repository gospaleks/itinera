import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"
import { UserSchema } from "@/features/auth/api/schemas"
import type { UpdateProfileFormValues } from "@/features/profile/api/schemas"

/**
 * The two things about an account a person may change themselves.
 *
 * Email is not one of them, and neither is `emailVerified` — those are the
 * system's. An empty body is a 400 rather than a no-op, so the form disables
 * submit while nothing is dirty.
 *
 * The response is the same `UserResponse` login returns, so it is written
 * straight into the cache `useAuth` reads: the sidebar's user menu updates
 * without a second request.
 */
export function useUpdateProfile() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (patch: Partial<UpdateProfileFormValues>) => {
      const { data } = await api.patch(toPath(apiRoutes.users.me()), patch)

      return UserSchema.parse(data)
    },
    onSuccess: (user) => {
      queryClient.setQueryData(apiRoutes.users.me(), user)

      toast.add({ title: "Profile saved", type: "success" })
    },
    onError: (error) => {
      toast.add({
        title: "Could not save your profile",
        description:
          error.code === "RATE_LIMITED"
            ? "Too many requests. Try again in a moment."
            : error.message,
        type: "error",
      })
    },
  })
}
