import {
  Calendar03Icon,
  Location01Icon,
  Note01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import type {
  Itinerary as ItineraryDocument,
  ItineraryDay,
} from "@/features/trips/api/schemas"
import { dayColor } from "@/features/trips/lib/dayColors"
import {
  formatCost,
  formatDateRange,
  formatTripDate,
} from "@/features/trips/lib/format"

/**
 * A saved plan, day by day.
 *
 * ## Why this is not `ProposedTrip`
 *
 * `ProposedTrip` reads an approval's `args` — what the **model** proposed,
 * before the tool has validated it — and every field there is read defensively
 * so that a malformed proposal still shows the user what was wrong with it. This
 * component reads a document that has already been through `ItinerarySchema`,
 * and it may index it. One component serving both would drag the lenient reader
 * onto the validated path and quietly weaken it (plan 04 stage 4, departure 9).
 *
 * ## The rail, the numbers and the colour all encode something true
 *
 * The days are a **sequence**, so they hang off a continuous vertical rail and
 * carry their number — that is the one case where numbered markers are
 * information rather than ornament. A stop's number is its position within the
 * day, and it is the *same* number the map draws inside that stop's pin, so the
 * route can be read in either pane. And each day's colour is the colour of its
 * line on the map: the palette is the join between the schedule and the
 * geography, which is why it is the only place this screen spends colour.
 *
 * ## Two states, not one
 *
 * Hovering a day asks *which one is this* and gets a highlight. Clicking asks
 * *take me there*, sticks, and flies the map. A day header is therefore a real
 * `<button>` carrying `aria-pressed`, not a `div` with a mouse handler.
 */

interface ItineraryProps {
  itinerary: ItineraryDocument
  selectedDay: number | null
  hoveredDay: number | null
  onSelectDay: (day: number | null) => void
  onHoverDay: (day: number | null) => void
}

export function Itinerary({
  itinerary,
  selectedDay,
  hoveredDay,
  onSelectDay,
  onHoverDay,
}: ItineraryProps) {
  const dateRange = formatDateRange(itinerary.startDate, itinerary.endDate)
  const stopCount = itinerary.days.reduce(
    (total, day) => total + day.items.length,
    0
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 font-heading text-lg font-medium">
          <HugeiconsIcon
            icon={Location01Icon}
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          {itinerary.destination}
        </h2>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {dateRange !== null && (
            <span className="flex items-center gap-1.5">
              <HugeiconsIcon
                icon={Calendar03Icon}
                className="size-3.5 shrink-0"
                aria-hidden="true"
              />
              {dateRange}
            </span>
          )}
          {itinerary.days.length > 0 && (
            <span>
              {itinerary.days.length === 1
                ? "1 day"
                : `${String(itinerary.days.length)} days`}
              {stopCount > 0 &&
                ` · ${String(stopCount)} ${stopCount === 1 ? "stop" : "stops"}`}
            </span>
          )}
          {itinerary.currency !== null && (
            <Badge variant="secondary">{itinerary.currency}</Badge>
          )}
        </div>
      </header>

      {itinerary.days.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Calendar03Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No days planned yet</EmptyTitle>
            <EmptyDescription>
              This trip has a destination but no schedule. Ask Itinera to fill
              it in.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol className="flex flex-col">
          {itinerary.days.map((day) => (
            <DayEntry
              key={day.day}
              day={day}
              currency={itinerary.currency}
              selected={selectedDay === day.day}
              hovered={hoveredDay === day.day}
              dimmed={selectedDay !== null && selectedDay !== day.day}
              onSelect={() => {
                onSelectDay(selectedDay === day.day ? null : day.day)
              }}
              onHover={onHoverDay}
            />
          ))}
        </ol>
      )}
    </div>
  )
}

interface DayEntryProps {
  day: ItineraryDay
  currency: string | null
  selected: boolean
  hovered: boolean
  dimmed: boolean
  onSelect: () => void
  onHover: (day: number | null) => void
}

function DayEntry({
  day,
  currency,
  selected,
  hovered,
  dimmed,
  onSelect,
  onHover,
}: DayEntryProps) {
  const color = dayColor(day.day)
  const date = formatTripDate(day.date)

  const subtotal = day.items.reduce(
    (total, item) => total + (item.cost ?? 0),
    0
  )
  const subtotalLabel = subtotal > 0 ? formatCost(subtotal, currency) : null

  return (
    <li
      onMouseEnter={() => {
        onHover(day.day)
      }}
      onMouseLeave={() => {
        onHover(null)
      }}
      // The rail: a hairline from just below this day's marker to the bottom of
      // the row, hidden on the last one so the sequence ends rather than trails.
      className="relative pb-2 pl-11 before:absolute before:top-9 before:bottom-0 before:left-4 before:w-px before:-translate-x-1/2 before:bg-border before:content-[''] last:pb-0 last:before:hidden"
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-1 left-4 flex size-8 -translate-x-1/2 items-center justify-center rounded-full border-2 bg-background font-mono text-xs tabular-nums transition-all",
          color.border,
          selected
            ? cn(color.bg, "scale-110 text-background")
            : cn(color.text, hovered && "scale-105"),
          dimmed && "opacity-40"
        )}
      >
        {String(day.day).padStart(2, "0")}
      </span>

      <div
        className={cn(
          "relative flex cursor-pointer flex-col gap-2 rounded-lg border p-3 transition-all",
          selected
            ? "border-border bg-muted/60 shadow-sm"
            : "border-transparent",
          !selected && hovered && "bg-muted/30",
          dimmed && "opacity-55"
        )}
      >
        {/*
          The whole card is the hit target, through a stretched pseudo-element
          rather than a button wrapped around everything — the same move
          `TripCard` makes. A `<button>` containing the day's whole stop list
          would announce that entire list as its own name, and the header alone
          being clickable is the smallest, least discoverable part of the card.
        */}
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          onFocus={() => {
            onHover(day.day)
          }}
          onBlur={() => {
            onHover(null)
          }}
          className="flex cursor-pointer flex-col gap-1 rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium">Day {day.day}</span>
            {date !== null && (
              <span className="text-xs text-muted-foreground">{date}</span>
            )}
          </span>

          <span className="text-xs text-muted-foreground">
            {day.items.length === 0
              ? "Nothing planned"
              : `${String(day.items.length)} ${day.items.length === 1 ? "stop" : "stops"}`}
            {subtotalLabel !== null && ` · ${subtotalLabel}`}
            {selected && " · showing on the map"}
          </span>
        </button>

        {day.summary !== null && (
          <p className="text-xs text-muted-foreground">{day.summary}</p>
        )}

        {day.items.length > 0 && (
          <ul className="flex flex-col gap-2 border-t pt-2">
            {day.items.map((item, index) => {
              const cost = formatCost(item.cost, currency)
              const placed = item.lat !== null && item.lon !== null

              return (
                <li
                  key={`${String(index)}-${item.title}`}
                  className="flex gap-2.5 text-sm"
                >
                  {/* The same number the map draws inside this stop's pin — so
                      an unplaced stop deliberately shows a hollow one. */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] tabular-nums",
                      placed
                        ? cn(color.bg, "text-background")
                        : "border border-dashed border-muted-foreground/50 text-muted-foreground"
                    )}
                  >
                    {index + 1}
                  </span>

                  <span className="w-11 shrink-0 pt-px font-mono text-xs text-muted-foreground tabular-nums">
                    {item.startTime ?? "—"}
                  </span>

                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{item.title}</span>
                      {cost !== null && (
                        <span className="text-xs text-muted-foreground">
                          {cost}
                        </span>
                      )}
                    </div>

                    {item.place !== null && (
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <HugeiconsIcon
                          icon={Location01Icon}
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
                        {item.place}
                      </span>
                    )}

                    {item.notes !== null && (
                      <span className="flex items-start gap-1.5 text-xs text-muted-foreground">
                        <HugeiconsIcon
                          icon={Note01Icon}
                          className="mt-0.5 size-3 shrink-0"
                          aria-hidden="true"
                        />
                        {item.notes}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </li>
  )
}
