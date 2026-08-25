import { Clock01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Badge } from "@/components/ui/badge"
import { holdRemaining } from "@/features/bookings/lib/hold"

/**
 * What is left of a hold, counting down.
 *
 * ## Why this is the one moving thing on the page
 *
 * A hold is the only booking state that changes on its own, and the only one a
 * traveller might act on in the next few minutes. Everything else on a row is a
 * settled fact. So this is where the page spends its emphasis — and it is the
 * *only* place: every other status is a quiet `Badge`.
 *
 * ## Why it never says "expired"
 *
 * **The client does not get to decide.** A hold lapses when the *server* reads
 * it: `expireDueHolds` settles it as part of answering and writes the transition
 * back. If this flipped its own label, it would assert something nobody had
 * checked — and a clock a few seconds fast would show a lapsed hold that is in
 * fact still live and still confirmable.
 *
 * So past the deadline it falls back to a plain **Held** badge, which is what
 * the server last said and therefore the only thing that is certainly true. The
 * refetch that resolves it belongs to the page (`useLapsedHoldRefresh`), not
 * here: several rows can lapse in the same tick and that is one request, not
 * one per row.
 *
 * That fallback is also what keeps the row from going blank if a server clock
 * runs behind a browser's — the state where a countdown has stopped and no
 * refetch has yet contradicted it.
 *
 * `now` is passed in rather than read here: one clock ticks the whole page
 * (`useNow`) and the remaining time is derived during render, so a backgrounded
 * tab resumes correct instead of resuming late.
 */
export function HoldCountdown({
  expiresAt,
  now,
}: {
  expiresAt: string | null
  now: number
}) {
  const { label } = holdRemaining(expiresAt, now)

  if (label === "") {
    return <Badge variant="secondary">Held</Badge>
  }

  return (
    <span
      // `role="status"` in a polite region rather than assertive: the number
      // changes every second, and a reader should hear it when they pause
      // rather than be interrupted once a second.
      role="status"
      className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary tabular-nums"
    >
      <HugeiconsIcon
        icon={Clock01Icon}
        className="size-3.5"
        aria-hidden="true"
      />
      Held — {label} left
    </span>
  )
}
