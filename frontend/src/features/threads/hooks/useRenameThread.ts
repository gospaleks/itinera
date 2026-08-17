import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"
import {
  ThreadSchema,
  type RenameThreadFormValues,
} from "@/features/chat/api/schemas"

/**
 * Renames a conversation.
 *
 * `title` is **required** by the backend's DTO rather than optional, because a
 * PATCH with an empty body would otherwise be a successful no-op that reads as
 * a bug at the call site.
 *
 * The side effect worth knowing about is not an error case: **a renamed thread
 * is never auto-titled again.** Generation runs only while a thread's title is
 * empty, so a rename opts that conversation out permanently (CLAUDE.md
 * §4.5.25). That is product behaviour, and the dialog says so.
 */
export function useRenameThread(threadId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ title }: RenameThreadFormValues) => {
      const { data } = await api.patch(
        toPath(apiRoutes.agent.thread(threadId)),
        { title },
      )
      return ThreadSchema.parse(data)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: apiRoutes.agent.threads(),
      })
    },
    onError: (error) => {
      toast.add({
        title: "Could not rename this conversation",
        description:
          error.code === "RATE_LIMITED"
            ? "Too many requests. Try again in a moment."
            : error.message,
        type: "error",
      })
    },
  })
}
