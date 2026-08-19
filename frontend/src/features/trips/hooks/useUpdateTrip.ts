import { useMutation, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { toast } from "@/components/ui/toast"
import {
  TripResponseSchema,
  type UpdateTripPatch,
} from "@/features/trips/api/schemas"

/**
 * Renames a trip or moves it to another status.
 *
 * **It cannot touch the itinerary**, and that is the server's rule rather than
 * this hook's restraint: `UpdateTripRequestSchema` is a `strictObject`, so an
 * `itinerary` key is `VALIDATION_FAILED` rather than a silently ignored field.
 * A plan changes only through the agent's approval-gated `save_trip`.
 *
 * The caller passes only what changed. An **empty patch is a 400** (the
 * server's `.refine`), so the dialog disables submit while nothing is dirty
 * instead of sending `{}` and reading the failure back.
 */
export function useUpdateTrip(tripId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (patch: UpdateTripPatch) => {
      const { data } = await api.patch(
        toPath(apiRoutes.trips.detail(tripId)),
        patch
      )

      return TripResponseSchema.parse(data)
    },
    onSuccess: (trip) => {
      // The response is the whole trip, so the detail cache is written rather
      // than invalidated — there is nothing left to go and ask for.
      queryClient.setQueryData(apiRoutes.trips.detail(tripId), trip)
      void queryClient.invalidateQueries({ queryKey: apiRoutes.trips.all() })

      toast.add({ title: "Trip updated", type: "success" })
    },
    onError: (error) => {
      toast.add({
        title: "Could not update this trip",
        description:
          // Never the server's own 429 message — it is the throttler library's
          // internal string, not copy (conventions §9.7).
          error.code === "RATE_LIMITED"
            ? "Too many requests. Try again in a moment."
            : error.code === "NOT_FOUND"
              ? "It has already been deleted."
              : error.message,
        type: "error",
      })
    },
  })
}
