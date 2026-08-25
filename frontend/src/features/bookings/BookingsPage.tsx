import { Message01Icon, Ticket01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { PageHeader } from "@/components/common/AppShell"
import { BlockUI } from "@/components/common/BlockUI"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { isActive, type BookingSummary } from "@/features/bookings/api/schemas"
import { BookingCard } from "@/features/bookings/components/BookingCard"
import { BookingListSkeleton } from "@/features/bookings/components/BookingCardSkeleton"
import { useBookings } from "@/features/bookings/hooks/useBookings"
import { useLapsedHoldRefresh } from "@/features/bookings/hooks/useLapsedHoldRefresh"
import { useNow } from "@/features/bookings/hooks/useNow"

/**
 * Everything this account has reserved — all of it simulated.
 *
 * ## The page's one job
 *
 * Say what state each booking is in, and be honest that none of it is real. The
 * second half is not a disclaimer bolted on: it is why the caveat sits directly
 * under the title, framing the list, rather than at the foot where it would be
 * read after the damage.
 *
 * It is a **muted standing line, not an `Alert`** — §14.9's rule, and its
 * reasoning transfers exactly. A caveat that is identical in every state must
 * not wear the costume of something that has just happened, or it trains the
 * reader past the one alert that matters.
 *
 * ## Why the list is grouped
 *
 * `Active` and `Past` encode something true — one group is about a trip ahead,
 * the other is history — rather than decorating a flat list. The headings appear
 * only when both groups have something in them, so a single booking does not get
 * a section title it does not need. That is the same restraint `TripCard` shows
 * by giving a zero-day plan its own line instead of an empty strip.
 *
 * ## Why the clock lives here
 *
 * One `useNow` for the page, passed down. Every row wants the same `now`, and a
 * timer per row would be N intervals and N re-render schedules for one fact.
 *
 * The scroll container is this page's own — the shell is a bounded-height column
 * and hands its overflow downward (§14.1), and every scroll container this
 * project owns carries the same four scrollbar utilities (§14.1.1).
 */
export default function BookingsPage() {
  const bookings = useBookings()

  // One second is as fine as anything here needs: the smallest unit shown is a
  // second, and finer would re-render the list for no visible change.
  const now = useNow(1000)

  // Noticing a deadline pass is the client's whole job here; deciding what it
  // means is the server's. See the hook.
  useLapsedHoldRefresh(bookings.data, now)

  return (
    <>
      {/* A full-width band **above** the header rather than a line inside the
          list, because a caveat that is true of the whole screen belongs to the
          screen's chrome and not to its content. Sitting above the title also
          means it is read before anything it qualifies.

          Still not an `Alert` — §14.9's rule, and its reasoning is exactly why
          this shape works: something identical in every state must not wear the
          costume of something that has just happened, or it trains the reader
          past the one alert that matters. So it is a quiet band that is always
          there, which is what an ambient condition looks like. */}
      <div className="shrink-0 border-b bg-muted/40 px-4 py-2 text-center text-xs text-muted-foreground">
        Simulated — nothing is reserved with a hotel or an agency, and no money
        moves. A booking is a record on your account, for planning.
      </div>

      <PageHeader title="Bookings" />

      {/* `flex flex-col` on the scroll container, and `flex-1` on the column
          inside it, exist for one state: the empty one. `Empty` centres itself
          with `flex-1 justify-center`, which is inert unless every ancestor
          between it and the shell's bounded height is a flex column that grows
          — so without these two classes it clings to the top of an otherwise
          blank page, which reads as a list that failed to load rather than as
          one that has nothing in it. With content it changes nothing: a column
          stacks from the start. Same chain as §14.1's. */}
      <div className="flex min-h-0 flex-1 scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent flex-col overflow-y-auto p-4 hover:scrollbar-thumb-muted-foreground/50 sm:p-6">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
          <BlockUI
            query={bookings}
            skeleton={<BookingListSkeleton />}
            empty={
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon icon={Ticket01Icon} aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>Nothing reserved yet</EmptyTitle>
                  <EmptyDescription>
                    Ask Itinera to find you somewhere to stay. Pick an option,
                    and approve it when it offers to book — that is the only way
                    a booking is made.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button render={<Link to={appRoutes.chat} />}>
                    <HugeiconsIcon
                      icon={Message01Icon}
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    Find a place to stay
                  </Button>
                </EmptyContent>
              </Empty>
            }
          >
            {(all) => <BookingGroups bookings={all} now={now} />}
          </BlockUI>
        </div>
      </div>
    </>
  )
}

/**
 * A top-level component rather than a function inside the page, per
 * `rerender-no-inline-components`: one declared during render is a new type
 * every render, which remounts the whole subtree.
 */
function BookingGroups({
  bookings,
  now,
}: {
  bookings: BookingSummary[]
  now: number
}) {
  const active = bookings.filter(isActive)
  const past = bookings.filter((booking) => !isActive(booking))

  // One group means no headings: a single list needs no name for itself.
  const grouped = active.length > 0 && past.length > 0

  return (
    <div className="flex flex-col gap-6">
      {active.length > 0 && (
        <BookingGroup
          title={grouped ? "Active" : null}
          bookings={active}
          now={now}
        />
      )}

      {past.length > 0 && (
        <BookingGroup
          title={grouped ? "Past" : null}
          bookings={past}
          now={now}
        />
      )}
    </div>
  )
}

function BookingGroup({
  title,
  bookings,
  now,
}: {
  title: string | null
  bookings: BookingSummary[]
  now: number
}) {
  return (
    <section className="flex flex-col gap-3">
      {title !== null && (
        <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      )}

      {bookings.map((booking) => (
        <BookingCard key={booking.id} booking={booking} now={now} />
      ))}
    </section>
  )
}
