import { Ticket01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { BookingCard } from "@/features/bookings/components/BookingCard"
import { useBookings } from "@/features/bookings/hooks/useBookings"
import { useLapsedHoldRefresh } from "@/features/bookings/hooks/useLapsedHoldRefresh"
import { useNow } from "@/features/bookings/hooks/useNow"

/**
 * What was reserved for this trip, above its day-by-day plan.
 *
 * ## Why above the itinerary
 *
 * A booking is a fact about the **whole trip**, not about one day — where you
 * sleep applies to every night of it. The itinerary below is ordered by day
 * because a plan is a sequence; a booking is not part of that sequence, so
 * threading it into a day would say something untrue about it. It also runs to
 * thirty days at most, and anything placed after it is never seen.
 *
 * ## Why it renders nothing rather than an empty state
 *
 * A trip with no booking is the ordinary case — most plans are made before
 * anything is reserved, and `POST /trips` has no UI so a trip is usually saved
 * from a conversation that never got as far as booking. An `Empty` here would
 * announce an absence on nearly every trip. The bookings *page* has the empty
 * state, because there the absence is the whole screen.
 *
 * ## Why it filters the list rather than asking for one trip's bookings
 *
 * `GET /bookings` carries `tripId` and is bounded at fifty, and the same query
 * is already cached by the bookings page. A `?tripId=` filter would be a second
 * server-side shape for a client-side slice of a list this small — and it would
 * miss the cache, so opening a trip would refetch what the app already had.
 *
 * A feature's schemas and **read-only** query hooks are its public surface (§3),
 * which is what lets this file live in `features/trips/` and import from
 * `features/bookings/`. `useCancelBooking` is a mutation and is *not* imported
 * here; it reaches this screen only through `BookingCard`, which owns it.
 */
export function TripBookings({ tripId }: { tripId: string }) {
  const bookings = useBookings()
  const now = useNow(1000)

  // The same rule as the bookings page: notice a deadline pass, and let the
  // server say what it means. A hold shown here is the same row shown there.
  useLapsedHoldRefresh(bookings.data, now)

  // Silent on loading and on failure alike, unlike the page. A trip's plan is
  // the content here and it has already rendered; a skeleton or an error over a
  // section that is empty for most trips would be noise about a secondary fact.
  const mine = (bookings.data ?? []).filter(
    (booking) => booking.tripId === tripId
  )

  if (mine.length === 0) return null

  return (
    <section className="mb-6 flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <HugeiconsIcon
          icon={Ticket01Icon}
          className="size-4 shrink-0"
          aria-hidden="true"
        />
        Reserved for this trip
      </h2>

      {mine.map((booking) => (
        <BookingCard
          key={booking.id}
          booking={booking}
          now={now}
          // Already on the trip these are filed against — see the prop's note.
          showTripLink={false}
        />
      ))}
    </section>
  )
}
