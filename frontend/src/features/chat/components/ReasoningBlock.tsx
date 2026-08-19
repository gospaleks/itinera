import { useState } from "react"
import { ArrowDown01Icon, Idea01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "@/lib/utils"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"

interface ReasoningBlockProps {
  text: string
  /** True while the deltas are still arriving, which drives the shimmer. */
  streaming: boolean
}

/**
 * The model's reasoning, collapsed by default.
 *
 * Collapsed rather than hidden: making the agent's steps observable is one of
 * the thesis's two stated principles, and a reasoning trace nobody can open is
 * not observable. Collapsed rather than expanded because it is not the answer —
 * expanding it by default would bury the itinerary under the deliberation.
 */
export function ReasoningBlock({ text, streaming }: ReasoningBlockProps) {
  const [open, setOpen] = useState(false)

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex items-center gap-2 rounded-md py-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <HugeiconsIcon
          icon={Idea01Icon}
          className="size-4 shrink-0"
          aria-hidden="true"
        />
        {/* `shimmer` is the registry's own utility. The skill's chat rules are
            explicit that a "thinking" indicator uses it rather than a
            hand-authored keyframe. */}
        <span className={cn(streaming && "shimmer")}>
          {streaming ? "Thinking…" : "Thought about this"}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          className={cn(
            "size-4 shrink-0 transition-transform",
            open && "rotate-180"
          )}
          aria-hidden="true"
        />
      </CollapsibleTrigger>

      <CollapsibleContent>
        {/* Deliberately not `typeset`: reasoning is a trace, not prose the
            reader is meant to settle into, and giving it the same typography as
            the answer would make the two compete. */}
        <p className="border-s py-2 ps-3 text-sm whitespace-pre-wrap text-muted-foreground">
          {text}
        </p>
      </CollapsibleContent>
    </Collapsible>
  )
}
