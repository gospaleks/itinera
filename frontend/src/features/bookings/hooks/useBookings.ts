import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import {
  BookingListResponseSchema,
  type BookingSummary,
} from "@/features/bookings/api/schemas"

/**
 * Every booking this account holds, newest first.
 *
 * No `queryFn` — the key *is* the path (§9.1) — and the envelope is unwrapped in
 * `select`, matching `useTrips`.
 *
 * **A read is not passive here**, which is the one thing that makes this hook
 * different from its neighbours: the server settles lapsed holds *as it answers*,
 * writing the transition back rather than computing it on the way out. So the
 * statuses in a response are not a snapshot of a moment — they are the moment,
 * and refetching is how a hold becomes `expired`. `HoldCountdown` invalidates
 * this key when a deadline passes for exactly that reason.
 *
 * A feature's read-only query hooks are its public surface (§3), which is what
 * lets `features/trips/` use this for the rows on a trip rather than owning a
 * second copy of the query.
 */
export function useBookings() {
  return useQuery({
    queryKey: apiRoutes.bookings.all(),
    select: (data): BookingSummary[] =>
      BookingListResponseSchema.parse(data).bookings,
  })
}
