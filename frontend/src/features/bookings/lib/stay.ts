/**
 * A stay, as the interval it actually is.
 *
 * ## Why check-out is derived rather than sent
 *
 * The API carries `checkIn` and `nights`, which is the honest storage shape —
 * two facts rather than three, with no way for a stored end date to drift out of
 * step with the count. But a *reader* thinks in "the 5th to the 7th", not "the
 * 5th for two nights", so the last conversion happens here at the edge where it
 * is displayed and nowhere else.
 *
 * ## Why the arithmetic is on a UTC date, not a local one
 *
 * `checkIn` is `YYYY-MM-DD` — a calendar day in the destination, deliberately
 * not an instant (the column's own note). `new Date("2026-11-05")` parses as UTC
 * midnight, so adding whole days in UTC and formatting in UTC keeps the answer a
 * calendar fact. Reading it back in local time would show the 4th to a reader
 * west of Greenwich, which is the class of bug that makes a booking look like it
 * was for the wrong night.
 */

export interface StaySpan {
  /** `Thu 5 Nov` */
  checkIn: string
  /** `Sat 7 Nov`, derived from `checkIn + nights`. */
  checkOut: string
  /** `2 nights` */
  nights: string
}

const DAY = 86_400_000

function formatDay(date: Date): string {
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
}

/**
 * The span, or `null` when the stored date cannot be read.
 *
 * `null` rather than a partial render: half a date span reads as a rendering
 * fault rather than as missing data, and the card falls back to showing the raw
 * value it was given.
 */
export function staySpan(checkIn: string, nights: number): StaySpan | null {
  const start = new Date(`${checkIn}T00:00:00Z`)

  if (Number.isNaN(start.getTime()) || !Number.isFinite(nights)) {
    return null
  }

  const end = new Date(start.getTime() + Math.max(0, nights) * DAY)

  return {
    checkIn: formatDay(start),
    checkOut: formatDay(end),
    nights: `${nights} ${nights === 1 ? "night" : "nights"}`,
  }
}
