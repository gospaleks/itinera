import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"
import {
  TravelPreferencesSchema,
  type PreferencesPatch,
} from "@/features/profile/api/schemas"

/**
 * Saves a change to the travel profile the agent reads.
 *
 * ## Why the patch is sparse
 *
 * The endpoint **merges**: an omitted field keeps its stored value, `null`
 * clears a scalar, and a list is replaced wholesale. Sending all eleven fields
 * would therefore be a full replace dressed as a patch — and the agent can
 * rewrite this same document mid-session through its approval-gated
 * `update_preferences` tool, so a full replace would silently undo a change the
 * user had approved and never saw on this screen.
 *
 * So the form sends only what it made dirty. That also keeps the empty-patch 400
 * unreachable: with nothing dirty there is nothing to submit and the button is
 * disabled.
 *
 * The change takes effect on the **next agent turn** with nothing else to send —
 * the profile is injected into the system prompt per turn, not carried in the
 * conversation.
 */
export function useUpdatePreferences() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (patch: PreferencesPatch) => {
      const { data } = await api.patch(
        toPath(apiRoutes.users.preferences()),
        patch
      )

      return TravelPreferencesSchema.parse(data)
    },
    onSuccess: (preferences) => {
      // The response is the whole merged document, so there is nothing left to
      // go and fetch.
      queryClient.setQueryData(apiRoutes.users.preferences(), preferences)

      toast.add({
        title: "Preferences saved",
        description: "Itinera uses them from your next message.",
        type: "success",
      })
    },
    onError: (error) => {
      toast.add({
        title: "Could not save your preferences",
        description:
          error.code === "RATE_LIMITED"
            ? "Too many requests. Try again in a moment."
            : error.message,
        type: "error",
      })
    },
  })
}
