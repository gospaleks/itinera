import type { BookingSummary } from "@/features/bookings/api/schemas"

/**
 * How long a hold has left, and how to say it.
 *
 * Pure, so the interesting part is testable without a clock, a DOM or a render:
 * a deadline in the past, a deadline seconds away, and one an hour out are three
 * arguments rather than three waits.
 */

/** What is left of a hold at a given moment. */
export interface HoldRemaining {
  /** Milliseconds left; `0` once the deadline has passed. */
  ms: number
  /** True the moment the deadline is reached — the server has yet to be asked. */
  lapsed: boolean
  /** "12 min", "45 sec", "1 hr 5 min". Empty once lapsed. */
  label: string
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/**
 * The remaining time, derived from an **absolute** deadline against a supplied
 * clock — never decremented.
 *
 * Taking `now` as a parameter rather than reading `Date.now()` is what makes
 * this testable *and* what lets one clock serve a whole page (`useNow`).
 */
export function holdRemaining(
  expiresAt: string | null,
  now: number
): HoldRemaining {
  if (expiresAt === null) {
    return { ms: 0, lapsed: false, label: "" }
  }

  const deadline = Date.parse(expiresAt)

  // An unparseable timestamp is not a lapsed hold. Saying "expired" because a
  // string could not be read would be the client deciding something only the
  // server may decide.
  if (Number.isNaN(deadline)) {
    return { ms: 0, lapsed: false, label: "" }
  }

  const ms = deadline - now

  if (ms <= 0) {
    return { ms: 0, lapsed: true, label: "" }
  }

  return { ms, lapsed: false, label: formatRemaining(ms) }
}

/**
 * Rounded **up**, never down.
 *
 * A hold with fifty seconds left reading "0 min" would look expired while it is
 * still live, and this is the one number on the page a traveller might act on.
 * Under a minute it switches to seconds, because that is when the rounding stops
 * being reassuring and the exact figure starts to matter.
 */
function formatRemaining(ms: number): string {
  if (ms < MINUTE) {
    return `${Math.ceil(ms / 1000)} sec`
  }

  if (ms < HOUR) {
    return `${Math.ceil(ms / MINUTE)} min`
  }

  const hours = Math.floor(ms / HOUR)
  const minutes = Math.ceil((ms % HOUR) / MINUTE)

  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`
}

/**
 * The bookings whose holds have run out at this moment.
 *
 * What the page asks in order to decide whether to **refetch**. It deliberately
 * does not tell a row to relabel itself: expiry is the server's to declare, and
 * it declares it by settling the row as it answers the next read. So the client
 * notices a deadline pass and asks; the status it then shows is the server's.
 */
export function lapsedHolds(
  bookings: BookingSummary[],
  now: number
): BookingSummary[] {
  return bookings.filter(
    (booking) =>
      booking.status === "held" && holdRemaining(booking.expiresAt, now).lapsed
  )
}
