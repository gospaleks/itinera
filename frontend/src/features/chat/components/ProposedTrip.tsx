import { Badge } from "@/components/ui/badge"

/**
 * A proposed itinerary, read out of an approval's `args`.
 *
 * ## Why this is a lenient reader and not a Zod parse
 *
 * Everywhere else this project validates at the boundary. Here it must not.
 * These `args` are what the **model** proposed, they have not been through the
 * tool's own validation yet, and the entire purpose of the card is to let a
 * person look at them before they run. A schema that rejected a malformed
 * proposal would replace the one screen where the user could have *seen* what
 * was wrong with an error — exactly backwards. So every field is read
 * defensively and anything unreadable simply does not render.
 *
 * Mirrors `backend/src/modules/trips/dto/itinerary.schema.ts` in field names
 * only. It deliberately does not import a shared type: there is none, and
 * inventing one would imply a guarantee this data does not carry.
 */

interface Item {
  title?: unknown
  startTime?: unknown
  place?: unknown
  notes?: unknown
  cost?: unknown
}

interface Day {
  day?: unknown
  date?: unknown
  summary?: unknown
  items?: unknown
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** `2026-09-04` → `4 Sep 2026`, and anything unparseable back to itself. */
function readableDate(value: unknown): string | null {
  const raw = text(value)
  if (raw === null) return null

  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return raw

  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

function DateRange({ trip }: { trip: Record<string, unknown> }) {
  const start = readableDate(trip.startDate)
  const end = readableDate(trip.endDate)

  if (start === null && end === null) return null
  if (start !== null && end !== null) return <span>{`${start} – ${end}`}</span>
  return <span>{start ?? end}</span>
}

export function ProposedTrip({ args }: { args: Record<string, unknown> }) {
  // `save_trip` takes `{ title?, itinerary }`, so the plan is one level down —
  // but a proposal that put the fields at the top level should still render
  // rather than showing an empty card.
  const itinerary =
    typeof args.itinerary === "object" && args.itinerary !== null
      ? (args.itinerary as Record<string, unknown>)
      : args

  const destination = text(itinerary.destination)
  const title = text(args.title)
  const currency = text(itinerary.currency)
  const days = asArray(itinerary.days)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="font-heading font-medium">
          {title ?? destination ?? "Untitled trip"}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {destination !== null && title !== null && <span>{destination}</span>}
          <DateRange trip={itinerary} />
          {days.length > 0 && (
            <span>{days.length === 1 ? "1 day" : `${days.length} days`}</span>
          )}
          {currency !== null && <Badge variant="secondary">{currency}</Badge>}
        </p>
      </div>

      {days.length > 0 && (
        <ol className="flex flex-col gap-3">
          {days.map((entry, index) => {
            const day = (entry ?? {}) as Day
            const items = asArray(day.items)
            const label =
              typeof day.day === "number"
                ? `Day ${day.day}`
                : `Day ${index + 1}`

            return (
              <li key={label + String(index)} className="flex flex-col gap-1">
                <p className="text-xs font-medium">
                  {label}
                  {readableDate(day.date) !== null && (
                    <span className="ms-2 font-normal text-muted-foreground">
                      {readableDate(day.date)}
                    </span>
                  )}
                </p>

                {text(day.summary) !== null && (
                  <p className="text-xs text-muted-foreground">
                    {text(day.summary)}
                  </p>
                )}

                <ul className="flex flex-col gap-0.5 ps-3">
                  {items.map((raw, itemIndex) => {
                    const item = (raw ?? {}) as Item
                    const itemTitle = text(item.title)
                    if (itemTitle === null) return null

                    return (
                      <li
                        key={itemTitle + String(itemIndex)}
                        className="flex gap-2 text-xs"
                      >
                        {text(item.startTime) !== null && (
                          <span className="shrink-0 text-muted-foreground tabular-nums">
                            {text(item.startTime)}
                          </span>
                        )}
                        <span className="min-w-0">
                          {itemTitle}
                          {text(item.place) !== null && (
                            <span className="text-muted-foreground">
                              {` · ${text(item.place)}`}
                            </span>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
