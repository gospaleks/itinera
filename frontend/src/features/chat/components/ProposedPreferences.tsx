/**
 * The preference changes an approval is proposing.
 *
 * A list of "field → new value", not a diff: the tool sends only the keys it
 * wants to change, and the client does not hold the stored document at this
 * point, so a genuine before/after would need a second request. Showing the
 * *proposed* side alone is honest; inventing an "old value" from a cache that
 * may be stale would not be.
 *
 * As with `ProposedTrip`, the values are read leniently — they are the model's
 * proposal, not validated data, and the point of the card is to show them.
 */

/** `budgetTier` → `Budget tier`, `homeAirport` → `Home airport`. */
function humanise(field: string): string {
  const spaced = field.replace(/([A-Z])/g, " $1").toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** `null` is how this API clears a field, so it renders as words, not as "null". */
function readable(value: unknown): string {
  if (value === null) return "cleared"
  if (Array.isArray(value)) {
    return value.length === 0 ? "cleared" : value.join(", ")
  }
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "string" || typeof value === "number") return String(value)
  return JSON.stringify(value)
}

export function ProposedPreferences({
  args,
}: {
  args: Record<string, unknown>
}) {
  const entries = Object.entries(args)

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No changes were proposed.</p>
    )
  }

  return (
    <dl className="flex flex-col gap-1.5 text-sm">
      {entries.map(([field, value]) => (
        <div key={field} className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-muted-foreground">{humanise(field)}</dt>
          <dd className="font-medium">{readable(value)}</dd>
        </div>
      ))}
    </dl>
  )
}
