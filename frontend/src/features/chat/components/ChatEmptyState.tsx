import { Compass01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"

/**
 * Prompts that show what the agent can actually do, rather than what a chat
 * box can do. Each one exercises a different capability: a plan, a live tool
 * call, and a durable write.
 */
const SUGGESTIONS = [
  "Four days in Ohrid in September, walking-first",
  "What is the weather like in Niš next week?",
  "Plan a long weekend in Rome and save it as a trip",
] as const

interface ChatEmptyStateProps {
  onPick: (prompt: string) => void
}

/**
 * The screen a new conversation opens on.
 *
 * `Empty` with icon media, per conventions §13.2 — `variant="icon"` is what
 * produces the tile behind the glyph, and without it the icon floats and the
 * screen reads as a gap rather than as a designed state.
 */
export function ChatEmptyState({ onPick }: ChatEmptyStateProps) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={Compass01Icon} aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Where to?</EmptyTitle>
          <EmptyDescription>
            Describe the trip you have in mind. Itinera checks the weather and
            the exchange rate as it plans, and asks before it saves anything.
          </EmptyDescription>
        </EmptyHeader>

        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((prompt) => (
              <Button
                key={prompt}
                variant="outline"
                size="sm"
                onClick={() => onPick(prompt)}
              >
                {prompt}
              </Button>
            ))}
          </div>
        </EmptyContent>
      </Empty>
    </div>
  )
}
