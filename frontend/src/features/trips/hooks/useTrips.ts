import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import {
  TripListResponseSchema,
  type TripSummary,
} from "@/features/trips/api/schemas"

/**
 * Every trip this account has saved, newest first.
 *
 * No `queryFn` — the key *is* the path (conventions §9.1). The envelope is
 * unwrapped in `select` so callers get the array, matching `useThreads`.
 *
 * Unpaginated by the server's design, and bounded at 100. The response carries
 * no itinerary documents at all, so this stays cheap however large the plans
 * behind it are.
 */
export function useTrips() {
  return useQuery({
    queryKey: apiRoutes.trips.all(),
    select: (data): TripSummary[] => TripListResponseSchema.parse(data).trips,
  })
}
