import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Link } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { cn } from "@/lib/utils"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { TripSummary } from "@/features/trips/api/schemas"
import { TripStatusBadge } from "@/features/trips/components/TripStatusBadge"
import { dayColor } from "@/features/trips/lib/dayColors"
import { formatDateRange, formatDayCount } from "@/features/trips/lib/format"

/**
 * One saved trip, in the list.
 *
 * ## The day strip is the point of this card
 *
 * A trip's shape is *how many days, and when*, and a list of trips is worth
 * scanning only if that shape reads without being counted. So the card carries
 * one mark per day, in the same palette the detail screen paints that day's
 * route with — a three-day city break and a two-week tour are told apart at a
 * glance, and opening the card is continuous with what you were already looking
 * at rather than a jump to an unrelated picture.
 *
 * That is also the whole of the card's colour. Everything else is foreground and
 * muted, so the strip is the thing the eye lands on.
 *
 * The strip's colours assume days numbered from 1, which is the ordinary case;
 * the summary carries only a count, not the day numbers themselves. A plan that
 * starts at day 2 gets a strip shifted by one against its own map — a summary
 * being approximate about colour is a fair price for not shipping every
 * itinerary document to draw a list.
 *
 * ## Everything here is nullable except the count
 *
 * `destination`, `startDate` and `endDate` are derived from the stored document
 * and any of them may be missing — a plan with a destination and nothing else is
 * legitimate. `dayCount` is `0` rather than unknown, and zero days is a real
 * state with its own line rather than an empty strip.
 *
 * The whole card is the hit target, through a stretched pseudo-element on the
 * title's link. A `<button>` or `<a>` wrapped around the card would announce its
 * entire contents as the link text (conventions §11.4).
 */

/** Beyond this the marks stop being countable and start being a texture. */
const MAX_MARKS = 12

export function TripCard({ trip }: { trip: TripSummary }) {
  const dateRange = formatDateRange(trip.startDate, trip.endDate)
  const dayCount = formatDayCount(trip.dayCount)

  return (
    <Card
      size="sm"
      className="relative gap-3 ring-foreground/10 transition-all focus-within:ring-2 focus-within:ring-ring hover:shadow-md hover:ring-foreground/20"
    >
      <CardHeader>
        <CardTitle className="truncate font-heading">
          <Link
            to={appRoutes.trip(trip.id)}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {trip.title}
          </Link>
        </CardTitle>

        <CardAction>
          <TripStatusBadge status={trip.status} />
        </CardAction>

        {Boolean(trip.destination) && (
          <CardDescription className="flex items-center gap-1.5 truncate">
            <HugeiconsIcon
              icon={Location01Icon}
              className="size-3.5 shrink-0"
              aria-hidden="true"
            />
            {trip.destination}
          </CardDescription>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        {trip.dayCount === 0 ? (
          <p className="text-xs text-muted-foreground">
            No days planned yet — ask Itinera to fill it in.
          </p>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <DayStrip dayCount={trip.dayCount} />
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {dayCount}
            </span>
          </div>
        )}

        {dateRange !== null && (
          <p className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
            <HugeiconsIcon
              icon={Calendar03Icon}
              className="size-3.5 shrink-0"
              aria-hidden="true"
            />
            {dateRange}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * One mark per day, in that day's colour.
 *
 * `aria-hidden` because the count beside it already says the same thing in
 * words — announcing twelve unlabelled marks would be noise, not information.
 */
function DayStrip({ dayCount }: { dayCount: number }) {
  const shown = Math.min(dayCount, MAX_MARKS)
  const overflow = dayCount - shown

  return (
    <span aria-hidden="true" className="flex min-w-0 items-end gap-1">
      {Array.from({ length: shown }, (_, index) => (
        <span
          key={index}
          className={cn(
            "h-4 w-1 shrink-0 rounded-full",
            dayColor(index + 1).bg
          )}
        />
      ))}
      {overflow > 0 && (
        <span className="ms-0.5 text-[10px] tabular-nums text-muted-foreground">
          +{overflow}
        </span>
      )}
    </span>
  )
}
