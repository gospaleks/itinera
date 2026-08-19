import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"

import { apiRoutes } from "@/config/apiRoutes"
import { appRoutes } from "@/config/appRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"

/**
 * Deletes a conversation and its transcript. Irreversible; nothing is archived.
 *
 * ## Why the navigation is in the hook
 *
 * Deleting the conversation the user is *reading* unmounts the page that asked
 * for the deletion, and React Query only runs `mutate(vars, { onSuccess })`
 * while the observer still has listeners (`mutationObserver.js:77`). A
 * `navigate()` passed at the call site would therefore be skipped exactly when
 * it is needed — the same shape of bug that silently swallowed the logout-all
 * toast and the post-login redirect (conventions §9.8).
 *
 * The redirect is conditional rather than unconditional: deleting some *other*
 * conversation from the sidebar must leave the reader where they are.
 */
export function useDeleteThread() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: async ({
      threadId,
    }: {
      threadId: string
      isActive: boolean
    }) => {
      await api.delete(toPath(apiRoutes.agent.thread(threadId)))
    },
    onSuccess: (_result, { threadId, isActive }) => {
      // Removed rather than invalidated: the thread is gone, so refetching its
      // messages would answer 404 and surface an error for a resource the user
      // deliberately destroyed.
      queryClient.removeQueries({
        queryKey: apiRoutes.agent.thread(threadId),
      })
      void queryClient.invalidateQueries({
        queryKey: apiRoutes.agent.threads(),
      })

      if (isActive) {
        void navigate(appRoutes.chat, { replace: true })
      }

      toast.add({ title: "Conversation deleted", type: "success" })
    },
    onError: (error) => {
      toast.add({
        title: "Could not delete this conversation",
        description:
          // 403 and 404 are told apart by the backend on purpose, and the
          // difference is worth keeping: one means somebody else's, the other
          // means already gone.
          error.code === "NOT_FOUND"
            ? "It has already been deleted."
            : error.message,
        type: "error",
      })
    },
  })
}
