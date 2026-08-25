import { useEffect } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type { BookingSummary } from "@/features/bookings/api/schemas"
import { lapsedHolds } from "@/features/bookings/lib/hold"

/**
 * Asks the server again once a hold's deadline has passed.
 *
 * ## Why the client refetches rather than relabelling
 *
 * This is the whole design of the countdown, in one hook. Expiry is **not** a
 * client-side fact: the server settles a lapsed hold as it answers a read and
 * writes the transition back, so the only way to learn that a hold has expired
 * is to ask. A component that flipped its own label would be asserting something
 * nobody checked, and a browser clock a few seconds fast would show a hold as
 * gone while it is still live and still confirmable.
 *
 * So the client's job is only to *notice* that a deadline has passed. The status
 * it then shows is whatever the server says — which means the interface
 * demonstrates the lazy-expiry rule rather than imitating it.
 *
 * ## Why it lives on the page rather than in the row
 *
 * Several holds can lapse in the same tick, and that is **one** request. A
 * per-row effect would be N of them (deduplicated by React Query, but N effects
 * and N reasons to re-render) — the shape `rerender-*` rules out.
 *
 * ## Why it cannot loop
 *
 * The effect keys on the *ids* that have lapsed, not on `now`. Once the refetch
 * returns those rows as `expired` they stop matching `status === "held"`, the
 * key becomes empty and the effect stops. If the server still says `held` — a
 * clock behind the browser's — the key is unchanged, so the effect does not
 * re-run and the row keeps its honest **Held** badge until something else
 * refreshes it.
 */
export function useLapsedHoldRefresh(
  bookings: BookingSummary[] | undefined,
  now: number
): void {
  const queryClient = useQueryClient()

  // A primitive dependency rather than the array, per `rerender-dependencies`:
  // a fresh array every render would re-run this on every tick.
  const lapsed = lapsedHolds(bookings ?? [], now)
    .map((booking) => booking.id)
    .join(",")

  useEffect(() => {
    if (lapsed === "") return

    void queryClient.invalidateQueries({ queryKey: apiRoutes.bookings.all() })
  }, [lapsed, queryClient])
}
