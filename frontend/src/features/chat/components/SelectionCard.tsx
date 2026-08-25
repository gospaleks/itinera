import { useState } from "react"
import { StarIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { StayOptionCard } from "@/features/chat/api/schemas"
import { StaySelectionPayloadSchema } from "@/features/chat/api/schemas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Spinner } from "@/components/ui/spinner"

/**
 * The options a paused search is offering, and the control that answers it.
 *
 * ## Why this is driven by a data part, where `ApprovalCard` is driven by a tool part
 *
 * The exact reverse of its sibling, and not a matter of taste. An approval
 * *mutates* the tool part to `approval-requested`, so that part survives a
 * reload and one predicate covers every state. A suspend mutates nothing —
 * `ai@6` has no `suspended` tool state to write — and emits a single
 * `data-tool-call-suspended` part instead. So the payload is the only thing that
 * knows what was offered, live or restored, and it is what this renders.
 *
 * `withPendingSelection` synthesises the same part after a reload, which is what
 * keeps this one component and one code path rather than two.
 *
 * ## Why there is no confirmation dialog
 *
 * `06` §13.5 says a confirmation is a `ConfirmationDialog`, and this is the
 * second place that rule must not be applied — for `ApprovalCard`'s reason.
 * **This card is the choice.** A modal over it would ask the traveller to
 * confirm which thing they want to be asked about.
 *
 * ## Why selecting and committing are separate
 *
 * A radio group gives keyboard navigation, which is the point of using one. But
 * a resume spends a model turn, so an arrow key must not send one: the traveller
 * moves through the options freely and commits with the button.
 */

interface SelectionCardProps {
  payload: unknown
  /** True once the traveller's choice has been answered by the server. */
  answered: boolean
  /** The id they chose, when it is known. */
  chosenOptionId?: string
  onChoose: (optionId: string) => void
  /** This card's answer is the one in flight. */
  busy: boolean
  /** Answering is impossible right now — another turn is streaming, or a cooldown. */
  disabled: boolean
}

/**
 * One option.
 *
 * A top-level component rather than a function inside `SelectionCard`: a
 * component declared during render is a new type on every render, so React
 * unmounts and remounts the whole subtree each time
 * (`vercel-react-best-practices`, `rerender-no-inline-components`).
 */
function StayOptionRow({
  option,
  disabled,
}: {
  option: StayOptionCard
  disabled: boolean
}) {
  const flagged = option.availability !== "available"

  return (
    // `FieldLabel` **is** the card: wrapping a `Field` gives it the border, the
    // radius, the full width and — the part worth knowing — `has-data-checked:`
    // styling, so the chosen option stays visibly chosen with no state of ours
    // and no conditional class.
    <FieldLabel>
      <Field orientation="horizontal">
        <RadioGroupItem value={option.id} disabled={disabled} />
        <FieldContent>
          <FieldTitle className="flex flex-wrap items-center gap-2">
            {option.name}
            <Badge variant="secondary">{option.kind}</Badge>
            {flagged && (
              <Badge variant="outline">
                {option.availability.replace(/_/g, " ")}
              </Badge>
            )}
          </FieldTitle>

          <FieldDescription className="flex flex-col gap-1">
            <span>
              <span className="font-medium text-foreground">
                {option.pricePerNight} {option.currency}
              </span>{" "}
              a night · {option.total} {option.currency} total
            </span>

            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{option.neighbourhood}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <HugeiconsIcon
                  icon={StarIcon}
                  className="size-3"
                  aria-hidden="true"
                />
                {option.rating.toFixed(1)}
              </span>
            </span>

            {option.highlights.length > 0 && (
              <span>{option.highlights.join(" · ")}</span>
            )}

            {/* The catalogue's own sentence, verbatim. It says what is wrong with
                this option — over budget, sold out, short of its minimum stay —
                and the agent is instructed to say the same thing out loud, so
                paraphrasing it here would make the two disagree. */}
            {option.note !== null && (
              <span className="text-foreground">{option.note}</span>
            )}
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldLabel>
  )
}

export function SelectionCard({
  payload,
  answered,
  chosenOptionId,
  onChoose,
  busy,
  disabled,
}: SelectionCardProps) {
  const parsed = StaySelectionPayloadSchema.safeParse(payload)

  // Declared before the guard below, because hooks must run unconditionally.
  const [selected, setSelected] = useState<string | null>(null)

  // A payload this cannot read renders nothing rather than throwing. The card
  // sits inside a transcript, and a component that threw would take the whole
  // conversation with it — the same reasoning `MessagePart` gives for an
  // unrecognised part.
  if (!parsed.success) return null

  const { options, prompt, query } = parsed.data
  const locked = answered || busy || disabled

  // Derived, never mirrored into state by an effect: once the server has
  // answered, the choice is whatever it says it is, and a local copy would be a
  // second source that a reload could disagree with.
  const value = answered ? (chosenOptionId ?? null) : selected

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-1">
        <p className="font-medium">{prompt}</p>
        <p className="text-sm text-muted-foreground">
          {query.nights} {query.nights === 1 ? "night" : "nights"} from{" "}
          {query.checkIn} for {query.guests}{" "}
          {query.guests === 1 ? "guest" : "guests"}
        </p>
      </div>

      <RadioGroup
        value={value}
        onValueChange={(next) => setSelected(String(next))}
        disabled={locked}
        aria-label={prompt}
      >
        {options.map((option) => (
          <StayOptionRow key={option.id} option={option} disabled={locked} />
        ))}
      </RadioGroup>

      {answered ? (
        <p className="text-sm text-muted-foreground">Chosen.</p>
      ) : (
        <div>
          <Button
            onClick={() => value !== null && onChoose(value)}
            disabled={value === null || busy || disabled}
          >
            {busy && <Spinner />}
            Choose this
          </Button>
        </div>
      )}
    </div>
  )
}
