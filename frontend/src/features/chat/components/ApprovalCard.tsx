import { useState } from "react"
import {
  ArrowDown01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  ShieldKeyIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { ProposedPreferences } from "@/features/chat/components/ProposedPreferences"
import { ProposedTrip } from "@/features/chat/components/ProposedTrip"
import { usePreferences } from "@/features/profile/hooks/usePreferences"

interface ApprovalCardProps {
  toolName: string
  /** The model's proposal — unvalidated, which is why the readers are lenient. */
  args: Record<string, unknown>
  /** The tool part's state. It, not local state, says how far this has got. */
  state: string
  /** `approval.approved`, once there is an answer. */
  approved?: boolean
  onAnswer: (approved: boolean) => void
  /** This call is the one currently being answered. */
  busy: boolean
  /** Answering is impossible right now — another turn is streaming, or a 429 cooldown. */
  disabled: boolean
}

/**
 * What the agent is asking permission to do, and the controls that answer it.
 *
 * ## Why it renders the proposal rather than the payload
 *
 * The whole value of a human-in-the-loop gate is that a **person** decides, and
 * a person cannot decide about a JSON object. Raw args would satisfy the
 * contract — "render the args, they are what the user is being asked to
 * approve" (CLAUDE.md §4.7.4) — while defeating its purpose. So a proposed trip
 * renders as an itinerary and a preference change as a before/after, with the
 * exact payload still one click away for anyone who wants it.
 *
 * The readers are deliberately lenient. These args are the **model's**
 * proposal: they have not passed the tool's own validation, and this card is
 * the one place a malformed one could be *seen* rather than merely rejected.
 *
 * ## Why the state comes from the tool part
 *
 * Every state this card can be in is a state of the *tool part*, live and after
 * a reload alike — including the two the client has to write itself. There is
 * no second source and no local "answered" flag, which is what makes a reload
 * mid-approval indistinguishable from never having left.
 *
 * ## Why there is no confirmation dialog
 *
 * §13.5 says a confirmation is a `ConfirmationDialog`, and this is the one place
 * that rule must not be applied: **this card is the confirmation.** Wrapping it
 * in a modal would ask the user to confirm that they want to confirm.
 */
export function ApprovalCard({
  toolName,
  args,
  state,
  approved,
  onAnswer,
  busy,
  disabled,
}: ApprovalCardProps) {
  const [showPayload, setShowPayload] = useState(false)

  const isTrip = toolName === "save_trip"
  const isPreferences = toolName === "update_preferences"

  // Only fetched when a preferences approval is on screen — the hook is called
  // unconditionally, as hooks must be, but `enabled` keeps a trip approval from
  // spending a request on a document it will not show.
  const preferences = usePreferences({ enabled: isPreferences })

  const action = isTrip
    ? "save this itinerary to your trips"
    : isPreferences
      ? "update your saved travel preferences"
      : `run ${toolName}`

  // `output-denied` is how a declined call comes back from the store;
  // `approval-responded` with `approved: false` is what this client writes when
  // it declines live, because Mastra enqueues **no chunk at all** for a denied
  // call (`@mastra/core/dist/agent-Dj30gJa3.js:24525-24540`). Without that write
  // the card would sit in "answered" forever.
  const declined =
    state === "output-denied" ||
    (state === "approval-responded" && approved === false)

  const awaitingAnswer = state === "approval-requested"

  return (
    <Alert>
      <HugeiconsIcon
        icon={
          declined
            ? CancelCircleIcon
            : awaitingAnswer
              ? ShieldKeyIcon
              : CheckmarkCircle02Icon
        }
        aria-hidden="true"
      />
      <AlertTitle>
        {declined
          ? "You did not approve this"
          : awaitingAnswer
            ? `Itinera wants to ${action}`
            : "Approved"}
      </AlertTitle>
      <AlertDescription>
        <div className="flex w-full flex-col gap-3">
          <p>
            {declined
              ? "Nothing was saved. The conversation carries on as normal."
              : awaitingAnswer
                ? "Nothing is saved until you approve it."
                : "Itinera went ahead with this change."}
          </p>

          <div className="rounded-md border bg-background p-3">
            {isTrip ? (
              <ProposedTrip args={args} />
            ) : (
              // The fallback for an unknown tool too: a flat field list is the
              // one rendering that is right for any object.
              <ProposedPreferences
                args={args}
                current={isPreferences ? preferences.data : undefined}
              />
            )}
          </div>

          {awaitingAnswer && (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => onAnswer(true)}
                disabled={busy || disabled}
              >
                {busy && <Spinner />}
                Approve
              </Button>
              {/* Not `destructive`. Declining ends nothing — the agent answers
                  and the conversation continues — so styling it as damage would
                  overstate it. */}
              <Button
                variant="outline"
                onClick={() => onAnswer(false)}
                disabled={busy || disabled}
              >
                Decline
              </Button>
            </div>
          )}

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
                {JSON.stringify(args, null, 2)}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </AlertDescription>
    </Alert>
  )
}
