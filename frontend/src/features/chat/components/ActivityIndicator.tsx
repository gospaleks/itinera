import { useEffect, useState } from "react"

import { Marker, MarkerContent } from "@/components/ui/marker"
import type { ActivityPhase } from "@/features/chat/lib/activityPhase"

/**
 * How long a silence must last before it is worth naming.
 *
 * Not padding, and not a taste decision: without it the indicator flashes for a
 * frame at the end of every single turn. `text-end` marks the last text part
 * `done` and `finish` arrives in a later task, so for one render the turn is
 * still streaming with nothing arriving — which is, correctly, a wait. Two
 * hundred and fifty milliseconds is under the ~400 ms at which a delay starts to
 * read as unresponsiveness, so the start of a turn still feels immediate, while
 * every sub-frame gap between chunks stays invisible.
 */
const APPEAR_AFTER_MS = 250

/**
 * When one wait has gone on long enough to need reassuring rather than
 * reporting.
 *
 * Ten seconds of an unchanging word is where a working screen starts to look
 * like a stuck one. The "still" wording is the only thing here that is about the
 * clock rather than about the transcript — and all it claims is that the same
 * thing is still happening, which is exactly what is known.
 */
const STILL_AFTER_MS = 10_000

/**
 * One phase, two words: what is happening, and what is happening *still*.
 *
 * Every one of these is a statement about a state the message is already in
 * (`activityPhase`), which is what keeps them honest. The vaguest of them,
 * "Thinking…", is also the fallback, so an unrecognised situation degrades into
 * the claim that cannot be wrong.
 */
const LABELS: Record<ActivityPhase, { at: string; still: string }> = {
  thinking: { at: "Thinking…", still: "Still thinking…" },
  gathering: { at: "Gathering data…", still: "Still gathering data…" },
  analysing: { at: "Analysing the results…", still: "Still analysing…" },
}

interface ActivityIndicatorProps {
  phase: ActivityPhase
}

/**
 * The agent is working and nothing else on screen says so.
 *
 * ## Mounted for exactly one wait
 *
 * This component holds the clock for the silence it is rendered into, and the
 * caller is expected to mount it only while that silence lasts and unmount it
 * the moment anything arrives. That is what lets both timers live in one
 * `useEffect` with an empty dependency list and **no reset branch**: a new wait
 * is a new instance, so there is no stale stage to clear. The alternative — one
 * long-lived instance driven by a `waiting` prop — needs a synchronous
 * `setState` in an effect on the falling edge, which this project's lint rules
 * reject and which would be a re-render cascade on every chunk.
 *
 * A consequence worth stating, because it looks like a bug: for the first
 * `APPEAR_AFTER_MS` this renders `null`. A wait shorter than that therefore
 * mounts and unmounts having drawn nothing, which is the point (see the
 * constant).
 *
 * ## Why a shimmering word and not a spinner
 *
 * `shimmer` is the registry's own utility and a **text** effect
 * (`background-clip: text`), so the indicator is a word that breathes rather
 * than a widget that spins — the same treatment `ReasoningBlock` and
 * `AgentStepStrip` use for in-progress text, and what the shadcn chat rules
 * reserve for this. A spinner here would also compete with the one inside a
 * running `AgentStepStrip` row directly above it.
 *
 * The vague-to-specific progression still holds: a *labelled* step ("Locating
 * Niš…") outranks all of this, and the caller is what enforces that.
 */
export function ActivityIndicator({ phase }: ActivityIndicatorProps) {
  /**
   * `0` before the indicator has earned the space, `1` once it has, `2` once the
   * wait is long. Never reset — see the component note.
   */
  const [stage, setStage] = useState(0)

  useEffect(() => {
    const appear = setTimeout(() => setStage(1), APPEAR_AFTER_MS)
    const deepen = setTimeout(() => setStage(2), STILL_AFTER_MS)

    return () => {
      clearTimeout(appear)
      clearTimeout(deepen)
    }
  }, [])

  if (stage === 0) return null

  const label = stage === 2 ? LABELS[phase].still : LABELS[phase].at

  return (
    <div role="status" aria-live="polite">
      <Marker>
        {/*
          `key` on the label rather than on the marker, so a phase change
          crossfades the word in place instead of the row jumping.

          The fade is `tw-animate-css` (already imported in `index.css`) and is
          gated behind `motion-safe:` deliberately: that library ships **no**
          `prefers-reduced-motion` guard of its own, unlike the registry's
          `shimmer`, which switches itself off under it (`shadcn/dist/tailwind.css`
          — `animation: none; background-image: none`). So the shimmer needs no
          guard here and the fade does.
        */}
        <MarkerContent
          key={label}
          className="shimmer duration-300 motion-safe:animate-in motion-safe:fade-in-0"
        >
          {label}
        </MarkerContent>
      </Marker>
    </div>
  )
}
