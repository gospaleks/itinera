// `isToolUIPart`, not `isToolOrDynamicToolUIPart`: the latter is a deprecated
// alias of exactly this function (`ai/dist/index.d.ts:1946-1948`) and matches
// both static and dynamic tool parts, which is what is wanted here — an MCP tool
// arrives as either depending on how it was registered.
import { isReasoningUIPart, isTextUIPart, isToolUIPart } from "ai"

import type { ItineraUIMessage } from "@/features/chat/api/schemas"
import { suspendedCalls } from "@/features/chat/lib/suspendedParts"

/**
 * What the agent is doing during a silence, as far as the transcript can tell.
 *
 * Three phases rather than a clock, because a word that rotates on a timer
 * eventually claims something that is not happening — "Planning…" while the turn
 * is in fact blocked on a currency lookup. Each of these is read off the parts
 * that are already on screen, so the label can only ever describe a state the
 * message itself is in.
 */
export type ActivityPhase = "thinking" | "gathering" | "analysing"

/**
 * The phase for the turn in flight, or `null` when something visible is already
 * arriving and a generic word would be talking over it.
 *
 * ## Why this is not "has the assistant produced anything yet"
 *
 * That was the original test, and it covered exactly one silence: the gap before
 * the first token. A turn has more than one. Once *any* drawable part existed —
 * a sentence, or merely a tool card — the old condition was false for the rest
 * of the turn, so every later wait went unmarked: the model composing a tool
 * call after speaking, a tool running with no progress events of its own, and
 * above all the gap between a tool returning and the model resuming. The strip
 * of finished ticks left on screen through that gap reads as a hang.
 *
 * So the question asked here is **not** "has anything been produced" but "is
 * anything arriving right now". A streaming text or reasoning part answers yes
 * and needs no help; everything else in a live turn is a wait.
 *
 * ## The order of the tests
 *
 * A streaming part wins over any tool state, which is safe because parts arrive
 * in stream order and only the last one can be `streaming` — a tool cannot be
 * pending while text streams, since the tool call is emitted after the text of
 * its own step and the next step's text only starts once the result is back.
 *
 * An **empty** streaming text part is deliberately not treated as arrival:
 * `text-start` creates the part before the first delta, `MessagePart` renders
 * nothing for it, and a blank column is the silence this exists to cover.
 */
export function activityPhase(
  last: ItineraUIMessage | undefined
): ActivityPhase | null {
  // Nothing of the reply exists yet: either no message at all, or the last one
  // is still the user's. The role test is load-bearing — for the first moment
  // after sending, the last message is the user's and *does* have content, so a
  // test that only asked "is there content?" would answer yes and stay silent
  // exactly when the wait is longest (the scope classifier runs first).
  if (last === undefined || last.role !== "assistant") return "thinking"

  // Which calls are paused for the traveller. Computed once rather than scanned
  // per tool part — see `suspendedParts.ts` for why a suspended call has to be
  // recognised here at all, and why it cannot be read off the tool part itself.
  const suspended = suspendedCalls(last)

  let awaitingTool = false
  let toolReturned = false

  for (const part of last.parts) {
    if (isTextUIPart(part)) {
      if (part.state === "streaming" && part.text.length > 0) return null
      continue
    }

    // A streaming reasoning part renders its own shimmering "Thinking…"
    // trigger even before the first delta, so it counts as arrival whatever it
    // holds.
    if (isReasoningUIPart(part)) {
      if (part.state === "streaming") return null
      continue
    }

    if (!isToolUIPart(part)) continue

    // A gated call owns its own surface. While it waits, the turn has ended and
    // it is the *user* who is being waited on; while it runs, `ApprovalCard`
    // carries the busy state on the button that started it. Counting it here
    // would put a second, vaguer status line under a card that is already
    // speaking for itself.
    if (part.approval !== undefined) continue

    // A *suspended* call is skipped for the identical reason, and it has to be
    // recognised from a sibling part because nothing marks the tool part itself.
    // Without this it stays `input-available` for as long as the traveller takes
    // to choose, and the shimmer says "Gathering data…" the whole time — under a
    // card that is plainly waiting for them.
    if (suspended.has(part.toolCallId)) continue

    if (part.state === "input-streaming" || part.state === "input-available") {
      awaitingTool = true
    } else {
      toolReturned = true
    }
  }

  // A call in flight outranks one that has landed: with several tools in a turn,
  // the newest thing happening is the one worth naming.
  if (awaitingTool) return "gathering"
  if (toolReturned) return "analysing"
  return "thinking"
}
