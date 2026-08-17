import { useState } from "react"
import { ArrowDown01Icon, ShieldKeyIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import type { ToolCallApprovalData } from "@/features/chat/api/schemas"
import { ProposedPreferences } from "@/features/chat/components/ProposedPreferences"
import { ProposedTrip } from "@/features/chat/components/ProposedTrip"

interface PendingApprovalNoticeProps {
  data: ToolCallApprovalData
}

/**
 * What the agent is asking permission to do.
 *
 * ## Why it renders the proposal rather than the payload
 *
 * The whole value of a human-in-the-loop gate is that a **person** decides, and
 * a person cannot decide about a JSON object. Raw args would satisfy the
 * contract — "render the args, they are what the user is being asked to
 * approve" (CLAUDE.md §4.7.4) — while defeating its purpose. So a proposed trip
 * renders as an itinerary and a preference change as a list of fields, with the
 * exact payload still one click away for anyone who wants it.
 *
 * The readers are deliberately lenient. These args are the **model's**
 * proposal: they have not passed the tool's own validation, and this card is
 * the one place a malformed one could be *seen* rather than merely rejected.
 *
 * ## What is still missing, and it is a stage boundary rather than an oversight
 *
 * There are no approve and decline buttons yet. Answering an approval is a
 * **second HTTP request** to `POST /agent/chat/approval` whose response streams
 * the *continuation of this same assistant message* — a merge that plan 04
 * scopes to stage 4 along with mid-approval rehydration. Until then the turn
 * stays suspended: nothing is written, and nothing is lost, because the run's
 * snapshot lives in `mastra_workflow_snapshot` and `GET
 * /agent/threads/{id}/pending-approval` can still find it afterwards.
 *
 * This component exists at stage 3 because the alternative is worse than an
 * unfinished feature: a client that renders neither approval part shows an
 * **empty assistant message**, and the user waits for a reply that has already
 * stopped coming.
 */
export function PendingApprovalNotice({ data }: PendingApprovalNoticeProps) {
  const [showPayload, setShowPayload] = useState(false)

  const isTrip = data.toolName === "save_trip"
  const isPreferences = data.toolName === "update_preferences"

  const action = isTrip
    ? "save this itinerary to your trips"
    : isPreferences
      ? "update your saved travel preferences"
      : `run ${data.toolName}`

  return (
    <Alert>
      <HugeiconsIcon icon={ShieldKeyIcon} aria-hidden="true" />
      <AlertTitle>Itinera wants to {action}</AlertTitle>
      <AlertDescription>
        <div className="flex w-full flex-col gap-3">
          <p>Nothing is saved until you approve it.</p>

          <div className="rounded-md border bg-background p-3">
            {isTrip && <ProposedTrip args={data.args} />}
            {isPreferences && <ProposedPreferences args={data.args} />}
            {!isTrip && !isPreferences && (
              <ProposedPreferences args={data.args} />
            )}
          </div>

          {/* Kept, but demoted. Someone debugging a proposal still needs the
              literal payload; nobody deciding about a holiday does. */}
          <Collapsible open={showPayload} onOpenChange={setShowPayload}>
            <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
              Show exact request
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                className={cn(
                  "size-3 transition-transform",
                  showPayload && "rotate-180",
                )}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <pre className="mt-2 max-h-64 w-full overflow-auto rounded bg-muted p-2 font-mono text-xs">
                {JSON.stringify(data.args, null, 2)}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </AlertDescription>
    </Alert>
  )
}
