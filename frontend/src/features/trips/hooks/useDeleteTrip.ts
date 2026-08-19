import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"

import { apiRoutes } from "@/config/apiRoutes"
import { appRoutes } from "@/config/appRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"

/**
 * Deletes a trip and its itinerary. Irreversible; nothing is archived.
 *
 * ## Why the navigation and the toast are in the hook
 *
 * Deleting the trip the user is *reading* unmounts the page that asked for the
 * deletion, and React Query only runs `mutate(vars, { onSuccess })` while the
 * observer still has listeners (`mutationObserver.js:77`). Both would therefore
 * be skipped exactly when they are needed — the shape of bug that silently
 * swallowed the logout-all toast (conventions §9.8). `useDeleteThread` carries
 * the same note for the same reason.
 *
 * The redirect is unconditional here, unlike the thread version: a trip is
 * deleted only from its own detail page, so there is no "some other trip from
 * the sidebar" case to leave the reader in place for.
 */
export function useDeleteTrip() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: async (tripId: string) => {
      await api.delete(toPath(apiRoutes.trips.detail(tripId)))
    },
    onSuccess: (_result, tripId) => {
      // Removed rather than invalidated: refetching a trip the user deliberately
      // destroyed would answer 404 and surface it as an error.
      queryClient.removeQueries({ queryKey: apiRoutes.trips.detail(tripId) })
      void queryClient.invalidateQueries({ queryKey: apiRoutes.trips.all() })

      void navigate(appRoutes.trips, { replace: true })

      toast.add({ title: "Trip deleted", type: "success" })
    },
    onError: (error) => {
      toast.add({
        title: "Could not delete this trip",
        description:
          // The backend tells 403 and 404 apart on purpose and the difference is
          // worth keeping: one means somebody else's, the other already gone.
          // A delete of an unknown id is a 404, not a silent success.
          error.code === "NOT_FOUND"
            ? "It has already been deleted."
            : error.code === "RATE_LIMITED"
              ? "Too many requests. Try again in a moment."
              : error.message,
        type: "error",
      })
    },
  })
}
