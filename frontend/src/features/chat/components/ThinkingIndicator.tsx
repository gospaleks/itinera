import { Marker, MarkerContent } from "@/components/ui/marker"

/**
 * The gap between sending and the first token.
 *
 * It is a real gap and not a small one: the turn has to clear the scope
 * classifier — a second, separate model call that runs ahead of the chat model
 * on **every** turn (CLAUDE.md §4.5.52) — before the chat model is even asked.
 * Left unmarked, the composer clears and nothing happens for a second or two,
 * which reads as a dropped message rather than as work in progress.
 *
 * `shimmer` rather than a spinner or a custom keyframe. It is the registry's own
 * utility, it is what `ReasoningBlock` and `AgentStepStrip` already use for
 * in-progress text, and it is a **text** effect (`background-clip: text`) — so
 * the indicator is a word that breathes rather than a widget that spins, which
 * is the quieter of the two and the one the reference clients settled on.
 *
 * It is deliberately the *generic* label. The moment the agent does something
 * nameable — "Locating Niš…" — a real `data-agent-step` replaces this, so the
 * progression runs from vague to specific rather than the other way round.
 */
export function ThinkingIndicator() {
  return (
    <div role="status" aria-live="polite">
      <Marker>
        <MarkerContent className="shimmer">Thinking…</MarkerContent>
      </Marker>
    </div>
  )
}
