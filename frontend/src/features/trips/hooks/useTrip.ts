import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { TripResponseSchema, type Trip } from "@/features/trips/api/schemas"

/**
 * One trip in full, itinerary included.
 *
 * `enabled` is not optional politeness. `toPath` throws on an `undefined`
 * segment on purpose — failing loudly beats fetching `/trips/undefined` and
 * caching the result (conventions §9.1) — and a route param is `string |
 * undefined` until the router has matched.
 *
 * The two failures worth knowing about are told apart by the server and by
 * `BlockUI`'s error branch: **403 for another account's trip, 404 for one that
 * does not exist.**
 */
export function useTrip(tripId: string | undefined) {
  return useQuery({
    queryKey: apiRoutes.trips.detail(tripId ?? ""),
    enabled: Boolean(tripId),
    select: (data): Trip => TripResponseSchema.parse(data),
  })
}
