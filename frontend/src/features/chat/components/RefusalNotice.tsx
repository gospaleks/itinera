import { Compass01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import type { TripwireData } from "@/features/chat/api/schemas"

interface RefusalNoticeProps {
  data: TripwireData
}

/**
 * Marks a turn the scope guardrail declined.
 *
 * ## Why this is a note beside the text and not the text itself
 *
 * The decline the user reads is a **text part**, injected server-side by
 * `withFixedRefusal`, so a client that rendered only text would already show
 * something sensible. This part adds what the text cannot: that the refusal was
 * a *deliberate boundary* rather than the model failing to understand.
 *
 * That distinction is the point of rendering it at all. The three-layer scope
 * guardrail is a thesis contribution; a refusal that looks like a shrug
 * demonstrates nothing, while one that says "this is out of scope, here is what
 * is in scope" demonstrates bounded autonomy to the person looking at it.
 *
 * ## Two things about it that look like bugs and are not
 *
 * A refused turn **persists nothing** — Mastra bails before the save — so this
 * notice is gone after a reload, along with the question. And a refused turn
 * that would have *started* a conversation creates none: the thread is
 * withdrawn and `X-Thread-Id` is withheld (CLAUDE.md §4.7.2), so the sidebar
 * stays empty and the header still reads "New conversation".
 */
export function RefusalNotice({ data }: RefusalNoticeProps) {
  return (
    <Alert>
      <HugeiconsIcon icon={Compass01Icon} aria-hidden="true" />
      <AlertTitle>Outside what Itinera plans</AlertTitle>
      <AlertDescription>
        Itinera answers questions about destinations, itineraries, timing and
        travel logistics. Ask it something about a trip and it will pick up from
        there.
        {data.metadata?.category !== undefined && (
          <span className="sr-only">
            {` Guardrail category: ${data.metadata.category}.`}
          </span>
        )}
      </AlertDescription>
    </Alert>
  )
}
