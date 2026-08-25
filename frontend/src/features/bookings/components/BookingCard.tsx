import { useState } from "react"
import {
  Delete02Icon,
  Location01Icon,
  Luggage01Icon,
  UserMultiple02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { cn } from "@/lib/utils"
import { ConfirmationDialog } from "@/components/common/ConfirmationDialog"
import { IconButton } from "@/components/common/IconButton"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import type { BookingSummary } from "@/features/bookings/api/schemas"
import { HoldCountdown } from "@/features/bookings/components/HoldCountdown"
import { useCancelBooking } from "@/features/bookings/hooks/useCancelBooking"
import { staySpan } from "@/features/bookings/lib/stay"
import { formatCost } from "@/features/trips/lib/format"

/**
 * One booking, in the list.
 *
 * ## The span is the structure of this card
 *
 * A stay is **an interval in a place**, and the first version of this card only
 * *stated* that — "Nov 5, 2026 · 2 nights · 2 guests" as a run of text, with the
 * price floating under it. It read as a form field rather than as a booking, and
 * the interval, which is the whole shape of a stay, had to be reconstructed by
 * the reader from a date and a count.
 *
 * So the middle of the card is the span itself: two dated anchors with the
 * nights on the rule between them. That is the vernacular of the subject's own
 * world — every boarding pass, ticket and confirmation is built this way — and
 * it is *true* rather than decorative, because a booking really is two ends and
 * a duration. It is also the same move `TripCard` makes with its day strip:
 * encode the shape of the thing, do not describe it.
 *
 * ## Where the emphasis goes, and why only there
 *
 * Three levels, and no more. The **place** is the title; the **span** is the
 * structure; the **total** is the one figure a reader checks. Everything else —
 * neighbourhood, guests, the trip link — is muted supporting text.
 *
 * The one accent on the whole page belongs to a **hold counting down**, because
 * it is the only thing that changes while you look at it and the only one worth
 * acting on soon. That is why `confirmed` is a quiet `secondary` badge and not
 * the solid `default` it was at first: seeing the two together settled it, since
 * a solid badge pulled harder than the ticking clock beside it and inverted the
 * point.
 *
 * ## Why the whole card is not a link
 *
 * `TripCard` stretches a pseudo-element over its title because a trip has
 * somewhere to go. A booking does not — there is no detail route, since the row
 * carries what a reader needs. The only navigation here is the optional trip
 * link, which is a real destination and reads as one.
 */

/**
 * Nothing here is raw colour, so dark mode needs no override (§13).
 *
 * All three are deliberately quiet — see the note above on where the emphasis
 * goes.
 */
const STATUS_VARIANTS: Record<string, "secondary" | "outline"> = {
  confirmed: "secondary",
  expired: "outline",
  cancelled: "outline",
}

const STATUS_LABELS: Record<string, string> = {
  confirmed: "Confirmed",
  expired: "Expired",
  cancelled: "Cancelled",
  held: "Held",
}

export function BookingCard({
  booking,
  now,
  showTripLink = true,
}: {
  booking: BookingSummary
  now: number
  /**
   * Off when the card is already *on* the trip it is filed against.
   *
   * "On a trip" linking to the page you are reading is not navigation, it is a
   * loop — and it takes the place of information that would have been worth the
   * row. `TripBookings` is the only caller that turns it off.
   */
  showTripLink?: boolean
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const cancel = useCancelBooking()

  const held = booking.status === "held"
  const cancellable = held || booking.status === "confirmed"

  // A booking that is over reads as history: the card recedes rather than
  // announcing itself, which is what makes the Active group above it scan.
  const past = booking.status === "expired" || booking.status === "cancelled"

  const span = staySpan(booking.checkIn, booking.nights)
  const total = formatCost(booking.total, booking.currency)

  // "Baixa, Lisbon" — the city matters more than the district in a list, and
  // without it a row never says which trip it belongs to. Both are nullable
  // because the server derives them from the stored snapshot with `->>`.
  const place = [booking.optionNeighbourhood, booking.optionDestination]
    .filter((part): part is string => Boolean(part))
    .join(", ")

  return (
    <Card
      size="sm"
      className={cn(
        "gap-0 overflow-hidden p-0 ring-1 ring-foreground/10",
        past && "opacity-70"
      )}
    >
      {/* ── who and what state ─────────────────────────────────── */}
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h3 className="truncate font-heading text-base font-medium">
            {booking.optionName ?? "Booking"}
          </h3>

          {place.length > 0 && (
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
              <HugeiconsIcon
                icon={Location01Icon}
                className="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {place}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {/* A held row gets the countdown *instead of* a badge, never as well:
              two things saying "held" is one of them being decoration. */}
          {held ? (
            <HoldCountdown expiresAt={booking.expiresAt} now={now} />
          ) : (
            <Badge variant={STATUS_VARIANTS[booking.status] ?? "outline"}>
              {STATUS_LABELS[booking.status] ?? booking.status}
            </Badge>
          )}

          {cancellable && (
            <IconButton
              label="Cancel booking"
              icon={Delete02Icon}
              variant="ghost"
              onClick={() => setConfirmOpen(true)}
            />
          )}
        </div>
      </div>

      {/* ── the span ───────────────────────────────────────────────
          The one structural device on the card, and it encodes the thing a
          stay actually is. Bounded by a top and bottom rule so it reads as a
          panel rather than as another line of text. */}
      {span === null ? (
        <div className="border-y bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          {booking.checkIn} · {booking.nights} nights
        </div>
      ) : (
        <div className="flex items-center gap-3 border-y bg-muted/30 px-4 py-3">
          <StayEnd label="Check in" date={span.checkIn} />

          {/* The rule *is* the duration: the nights sit on it rather than beside
              it, so the eye reads "these two dates, that long" in one pass. */}
          <div
            className="flex min-w-0 flex-1 flex-col items-center gap-1"
            aria-hidden="true"
          >
            <span className="text-[11px] whitespace-nowrap text-muted-foreground">
              {span.nights}
            </span>
            <span className="flex w-full items-center gap-1">
              <span className="size-1 shrink-0 rounded-full bg-border" />
              <span className="h-px min-w-0 flex-1 bg-border" />
              <span className="size-1 shrink-0 rounded-full bg-border" />
            </span>
          </div>

          <StayEnd label="Check out" date={span.checkOut} align="end" />
        </div>
      )}

      {/* ── the numbers ───────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <HugeiconsIcon
              icon={UserMultiple02Icon}
              className="size-3.5 shrink-0"
              aria-hidden="true"
            />
            {booking.guests} {booking.guests === 1 ? "guest" : "guests"}
          </span>

          {showTripLink && booking.tripId !== null && (
            <Link
              to={appRoutes.trip(booking.tripId)}
              className="flex items-center gap-1.5 truncate rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <HugeiconsIcon
                icon={Luggage01Icon}
                className="size-3.5 shrink-0"
                aria-hidden="true"
              />
              On a trip
            </Link>
          )}
        </div>

        {total !== null && (
          <span className="shrink-0 font-heading text-lg font-medium tabular-nums">
            {total}
          </span>
        )}
      </div>

      {/* The one place §13.5's rule applies exactly as written — unlike the
          approval and selection cards, which *are* the confirmation. Cancelling
          is a separate destructive act on something already settled, so it asks
          first and says what it does. */}
      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        variant="destructive"
        title="Cancel this booking?"
        description={
          held
            ? "The hold is released and the option goes back to being available. Nothing is refunded, because nothing was charged."
            : "The booking is marked cancelled. It stays in your list, so you keep the record of what happened."
        }
        confirmLabel="Cancel booking"
        cancelLabel="Keep it"
        isPending={cancel.isPending}
        onConfirm={() => {
          cancel.mutate(booking.id, { onSettled: () => setConfirmOpen(false) })
        }}
      />
    </Card>
  )
}

/**
 * One end of the stay.
 *
 * A top-level component rather than a function inside the card, per
 * `rerender-no-inline-components`. The label is an eyebrow because it names
 * something true and fixed — every stay has these two ends — rather than
 * decorating the date beneath it.
 */
function StayEnd({
  label,
  date,
  align = "start",
}: {
  label: string
  date: string
  align?: "start" | "end"
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col",
        align === "end" ? "items-end text-right" : "items-start"
      )}
    >
      <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      <span className="font-medium tabular-nums">{date}</span>
    </div>
  )
}
