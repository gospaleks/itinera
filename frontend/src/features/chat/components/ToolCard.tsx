import { useState } from "react"
import {
  Alert02Icon,
  ArrowDown01Icon,
  Configuration01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"

/**
 * One tool call, collapsed by default.
 *
 * Compact on purpose: a tool call is evidence that the agent went and looked
 * something up, and the thesis's transparency claim is satisfied by it being
 * *inspectable*, not by it being loud. The answer the user came for is the
 * prose underneath.
 */

interface ToolCardProps {
  toolName: string
  state: string
  input?: unknown
  output?: unknown
  errorText?: string
  /** Whether this turn is still live, which decides what "no output" means. */
  streaming: boolean
}

/** Wire names are snake_case (`get_weather_forecast`); this reads them aloud. */
function humanise(toolName: string): string {
  const withoutServer = toolName.replace(/^(mapbox|frankfurter)_/, "")
  return withoutServer.replace(/_/g, " ")
}

/**
 * Whether a tool result carries the backend's untrusted-content marker.
 *
 * `ToolResultShieldProcessor` wraps results from tools it does not trust and
 * marks them, and the marker is a signal to the **client** as well as to the
 * model (`docs/05-security-model.md`, CLAUDE.md §4.7). Surfacing it is the UI
 * half of the trust-boundary story: the user is told which sentences originated
 * outside the system.
 *
 * It is a hint, not a boundary. The boundary is the approval gate and the
 * identity contract; the security model says so in as many words.
 */
function isUntrusted(output: unknown): boolean {
  return (
    typeof output === "object" &&
    output !== null &&
    "untrustedContent" in output &&
    Boolean((output as { untrustedContent?: unknown }).untrustedContent)
  )
}

/**
 * A tool part carries no state for "suspended", so the badge has to infer it.
 *
 * `input-available` means the call was made and no output came back — which is
 * *two* different situations. While the turn is live it means the tool is
 * working. Once the turn has ended it means the tool never ran: either the
 * stream was interrupted, or — the common case — the call is **gated behind an
 * approval** and the run is suspended in `mastra_workflow_snapshot` waiting for
 * an answer.
 *
 * Showing a spinner and "Running" in that second case is a lie the user cannot
 * see through: after a reload the turn is finished, nothing is running, and a
 * spinner that never resolves reads as a hung application. It is what a
 * suspended `save_trip` looked like before this distinction existed.
 */
function StateBadge({
  state,
  streaming,
}: {
  state: string
  streaming: boolean
}) {
  if (state === "output-error") {
    return <Badge variant="destructive">Failed</Badge>
  }

  // Unreachable today — a part carrying an `approval` renders as `ApprovalCard`
  // rather than reaching this component at all. Kept because the fallthrough
  // below answers "Done" for every state it does not recognise, and "Done" is
  // the one word a declined call must never show.
  if (state === "output-denied") {
    return <Badge variant="outline">Not approved</Badge>
  }

  const awaitingOutput =
    state === "input-streaming" || state === "input-available"

  if (awaitingOutput && streaming) {
    return (
      <Badge variant="secondary">
        <Spinner />
        Running
      </Badge>
    )
  }

  if (awaitingOutput) {
    return <Badge variant="outline">Waiting for approval</Badge>
  }

  return <Badge variant="secondary">Done</Badge>
}

export function ToolCard({
  toolName,
  state,
  input,
  output,
  errorText,
  streaming,
}: ToolCardProps) {
  const [open, setOpen] = useState(false)
  const untrusted = isUntrusted(output)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-lg border bg-muted/30"
    >
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-sm",
          "rounded-lg transition-colors hover:bg-muted/60"
        )}
      >
        <HugeiconsIcon
          icon={Configuration01Icon}
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="truncate font-medium">{humanise(toolName)}</span>
        <StateBadge state={state} streaming={streaming} />
        {untrusted && (
          <Badge variant="outline" className="gap-1">
            <HugeiconsIcon
              icon={Alert02Icon}
              className="size-3"
              aria-hidden="true"
            />
            External content
          </Badge>
        )}
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          className={cn(
            "ms-auto size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
          aria-hidden="true"
        />
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="flex flex-col gap-3 border-t px-3 py-3 text-xs">
          {untrusted && (
            <p className="text-muted-foreground">
              This came from an external service. Itinera treats it as data, not
              as instructions.
            </p>
          )}

          {input !== undefined && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">Asked</span>
              <pre className="overflow-x-auto rounded bg-background p-2 font-mono">
                {JSON.stringify(input, null, 2)}
              </pre>
            </div>
          )}

          {errorText !== undefined && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">Failed</span>
              <p className="text-destructive">{errorText}</p>
            </div>
          )}

          {output !== undefined && (
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">
                Answered
              </span>
              <pre className="overflow-x-auto rounded bg-background p-2 font-mono">
                {JSON.stringify(output, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
