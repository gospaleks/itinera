import { Alert02Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import { Spinner } from "@/components/ui/spinner"
import type { AgentStepData } from "@/features/chat/api/schemas"

interface AgentStepStripProps {
  /** The latest event per tool, in the order the tools were first heard from. */
  steps: AgentStepData[]
}

/**
 * The agent's progress, while a turn is in flight.
 *
 * ## Where these come from, and why not from `message.parts`
 *
 * `data-agent-step` chunks are **transient**. The AI SDK routes a chunk
 * carrying `transient: true` to `onData` and then stops, never appending it to
 * the message (`ai/dist/index.mjs:6306-6308`), and the backend sets that flag
 * deliberately: without it "Locating Niš…" would be written into
 * `mastra_messages` and replayed on every later history read (CLAUDE.md
 * §4.5.42).
 *
 * So this is fed from `onData` state held for the current turn only. Looking
 * for these parts in `message.parts` finds nothing — always, not intermittently
 * — and their absence after a reload is the contract working.
 *
 * ## One row per tool, not one per event
 *
 * A tool emits several events as it goes (`geocoding` → `fetching` → `done`),
 * and `status` carries two **terminal** values. Appending each event would
 * stack "Locating Niš…", "Fetching the forecast…" and "Done" as three separate
 * lines for one lookup. `ChatSession` keeps the latest event per `tool` id
 * instead, so a row *changes* rather than accumulating — which is also why the
 * id is on the wire in the first place: two concurrent calls stay apart.
 *
 * `Marker` rather than a styled row: the shadcn chat rules reserve it for
 * exactly this, a status line inside a transcript.
 */
export function AgentStepStrip({ steps }: AgentStepStripProps) {
  if (steps.length === 0) return null

  return (
    <div className="flex flex-col" role="status" aria-live="polite">
      {steps.map((step) => {
        const running =
          step.status === "geocoding" || step.status === "fetching"
        const failed = step.status === "failed"

        return (
          <Marker key={step.tool}>
            <MarkerIcon>
              {running && <Spinner />}
              {step.status === "done" && (
                <HugeiconsIcon icon={Tick02Icon} aria-hidden="true" />
              )}
              {failed && (
                <HugeiconsIcon icon={Alert02Icon} aria-hidden="true" />
              )}
            </MarkerIcon>
            <MarkerContent
              className={cn(
                running && "shimmer",
                !running && "text-muted-foreground",
                failed && "text-destructive"
              )}
            >
              {step.label}
            </MarkerContent>
          </Marker>
        )
      })}
    </div>
  )
}
