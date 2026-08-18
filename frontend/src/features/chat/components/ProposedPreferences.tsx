import { HugeiconsIcon } from "@hugeicons/react"
import { ArrowRight02Icon } from "@hugeicons/core-free-icons"

import type { TravelPreferences } from "@/features/profile/api/schemas"
import {
  PREFERENCE_LABELS,
  PREFERENCE_FIELDS,
} from "@/features/profile/api/schemas"

/**
 * The preference changes an approval is proposing, against the ones in force.
 *
 * ## Why it is a diff and not a list of new values
 *
 * The whole point of a human-in-the-loop gate is that a **person** decides, and
 * "budget → mid" is not a decision. It only becomes one beside the "comfort" it
 * would overwrite. So the stored document is fetched and shown as the left-hand
 * side. Stage 3 showed the proposal alone because the client did not hold the
 * document yet; stage 4 does.
 *
 * The diff **degrades rather than blocks**: with no `current` — still loading,
 * or the read failed — every row renders as the proposed value on its own,
 * which is exactly stage 3's card. A preferences read that fails must never
 * stop a user answering an approval they can otherwise see perfectly well.
 *
 * ## The three rules, and where they come from
 *
 * The patch is **sparse** (`UpdatePreferencesRequestSchema`): only the keys it
 * carries change. So
 *
 * - a field absent from the patch is not rendered at all — it is untouched, and
 *   listing it as unchanged would bury the two lines that matter;
 * - `null` on a scalar and `[]` on a list both mean *cleared*, which is why
 *   neither renders as "null" or as an empty gap;
 * - a value the traveller has never set renders as an em dash, not as blank.
 *
 * As with `ProposedTrip`, the values are read leniently. They are the model's
 * proposal: they have not been through the tool's own validation, and this card
 * is the one place a malformed one can be *seen* rather than merely rejected.
 */

/** For a key the document does not know — a tool gaining a field before this file does. */
function humanise(field: string): string {
  const spaced = field.replace(/([A-Z])/g, " $1").toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function isPreferenceField(
  field: string,
): field is (typeof PREFERENCE_FIELDS)[number] {
  return (PREFERENCE_FIELDS as readonly string[]).includes(field)
}

function labelFor(field: string): string {
  return isPreferenceField(field) ? PREFERENCE_LABELS[field] : humanise(field)
}

/** `null` is how this API clears a field, so it renders as words, not as "null". */
function readable(value: unknown): string {
  if (value === null || value === undefined) return "cleared"
  if (Array.isArray(value)) {
    return value.length === 0 ? "cleared" : value.join(", ")
  }
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "string" || typeof value === "number") {
    return String(value)
  }
  return JSON.stringify(value)
}

/** The same reader for the stored side, where "unset" is a state rather than a change. */
function readableCurrent(value: unknown): string {
  if (value === null || value === undefined) return "—"
  if (Array.isArray(value) && value.length === 0) return "—"
  return readable(value)
}

export function ProposedPreferences({
  args,
  current,
}: {
  args: Record<string, unknown>
  /** The document in force. Absent while it loads, or if the read failed. */
  current?: TravelPreferences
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
          <dt className="min-w-28 text-muted-foreground">{labelFor(field)}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2">
            {current && isPreferenceField(field) && (
              <>
                <span className="text-muted-foreground">
                  {readableCurrent(current[field])}
                </span>
                <HugeiconsIcon
                  icon={ArrowRight02Icon}
                  className="size-3.5 shrink-0 self-center text-muted-foreground"
                  aria-label="changes to"
                />
              </>
            )}
            <span className="font-medium">{readable(value)}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
