/**
 * How a stored trip renders its dates and money.
 *
 * The date helpers deliberately produce the **same** strings as
 * `ProposedTrip`'s private `readableDate`: an approval card and the trip it
 * becomes must not disagree about how "2026-09-04" is spelled. They stay
 * separate functions rather than shared with that component, because
 * `ProposedTrip` reads unvalidated model output and its leniency must not reach
 * this side (plan 04 stage 4, departure 9).
 */

/** `2026-09-04` → `4 Sep 2026`, and anything unparseable back to itself. */
export function formatTripDate(value: string | null): string | null {
  if (value === null || value.trim().length === 0) return null

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value

  return parsed.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

/**
 * A date range, tolerating either end being unset.
 *
 * A plan may legitimately carry a start and no end — the itinerary schema makes
 * both nullable and independently so — and showing "4 Sep 2026 – " would read as
 * a rendering fault rather than as missing data.
 */
export function formatDateRange(
  startDate: string | null,
  endDate: string | null
): string | null {
  const start = formatTripDate(startDate)
  const end = formatTripDate(endDate)

  if (start === null && end === null) return null
  if (start !== null && end !== null) return `${start} – ${end}`

  return start ?? end
}

/** `3 days`, `1 day`, and nothing at all when the plan has no days yet. */
export function formatDayCount(dayCount: number): string | null {
  if (dayCount <= 0) return null

  return dayCount === 1 ? "1 day" : `${dayCount} days`
}

/**
 * A cost, in the itinerary's currency.
 *
 * Falls back to a plain number when the plan carries no currency, rather than
 * guessing one — an amount shown in the wrong currency is worse than an amount
 * shown without one. An unknown or malformed code falls back the same way:
 * `Intl.NumberFormat` throws on one, and a tool result the model wrote is not a
 * guaranteed-valid ISO 4217 string once it has been through a schema that only
 * checks the shape.
 */
export function formatCost(
  cost: number | null,
  currency: string | null
): string | null {
  if (cost === null) return null

  if (currency === null) return cost.toLocaleString()

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(cost)
  } catch {
    return `${cost.toLocaleString()} ${currency}`
  }
}
