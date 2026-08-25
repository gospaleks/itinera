import { isToolUIPart } from "ai"

import type { ItineraUIMessage } from "@/features/chat/api/schemas"

/**
 * The tool calls in a message that paused to let the traveller choose, and how
 * far each of them has got.
 *
 * ## Why this exists
 *
 * A suspend **never touches the tool part**. `search_stays` emits
 * `tool-call-suspended` and its own call stays at `input-available` for as long
 * as the run waits — live *and* after a reload, because `ai@6`'s tool-part
 * `state` union has no `suspended` member for anything to write (plan 05
 * §4.10.2). Left alone that produces two lies at once:
 *
 * - `ToolCard` renders a call that is still running, underneath the cards that
 *   are in fact waiting for an answer;
 * - `activityPhase` reads `input-available` as `"gathering"` and puts
 *   **"Gathering data…"** on screen for as long as the traveller takes to
 *   decide — the permanent-shimmer failure §4.8.104 was fixed for, reintroduced
 *   by a different route.
 *
 * So three consumers ask this one question instead. `MessagePart` suppresses the
 * tool part, because the `SelectionCard` **is** that call's representation;
 * `activityPhase` skips it exactly as it already skips a gated call, the turn
 * having ended with the *user* being waited on; and the card itself reads
 * whether its choice went through.
 *
 * ## Why `answered` is read off the tool part rather than held in state
 *
 * Because the server is what decides it. Resuming runs the tool, so the
 * continuation carries `tool-output-available` for that same call — and its
 * `selected` option is the one the server *confirmed*, which is not necessarily
 * the one that was clicked: an option can go sold out while the traveller
 * decides, and the backend answers with the remaining ones instead. A local
 * "chosen" flag would show a booking-shaped lie in exactly that case.
 *
 * ## Why a `Map`, and why per message
 *
 * Every consumer asks inside a loop over the same `parts` array, so a scan per
 * part would be quadratic in a message that is usually tiny and occasionally
 * not. Building it once per message and asking `get`/`has` bounds that.
 *
 * Returns the **shared empty map** when nothing is suspended, which is every
 * message in almost every conversation: no allocation on the common path, and a
 * stable identity so a caller passing it down does not churn its children.
 */

export interface SuspendedCall {
  /** The tool ran, so the choice was answered. */
  answered: boolean
  /** The option the server confirmed, when its output names one. */
  chosenOptionId?: string
}

/** Frozen so a caller cannot mutate the value every ordinary message shares. */
const NONE: ReadonlyMap<string, SuspendedCall> = new Map()

/** `search_stays` answers `{ ok, reason, options, selected }` — `selected` is the one. */
function chosenIdFrom(output: unknown): string | undefined {
  if (typeof output !== "object" || output === null) return undefined

  const selected = (output as { selected?: unknown }).selected

  if (typeof selected !== "object" || selected === null) return undefined

  const id = (selected as { id?: unknown }).id

  return typeof id === "string" ? id : undefined
}

export function suspendedCalls(
  message: ItineraUIMessage | undefined
): ReadonlyMap<string, SuspendedCall> {
  if (message === undefined) return NONE

  let calls: Map<string, SuspendedCall> | undefined

  // First pass: which calls suspended. The data parts are what know.
  for (const part of message.parts) {
    if (part.type !== "data-tool-call-suspended") continue

    const { toolCallId } = part.data

    if (typeof toolCallId !== "string" || toolCallId.length === 0) continue

    calls ??= new Map<string, SuspendedCall>()
    calls.set(toolCallId, { answered: false })
  }

  if (calls === undefined) return NONE

  // Second pass: which of them have since run. Only reached when something did
  // suspend, so an ordinary message never pays for it.
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue

    const call = calls.get(part.toolCallId)

    if (call === undefined) continue

    if (part.state === "output-available") {
      calls.set(part.toolCallId, {
        answered: true,
        chosenOptionId: chosenIdFrom(part.output),
      })
    } else if (part.state === "output-error") {
      // The tool failed rather than waited. The card stops offering a choice —
      // there is nothing left to resume — and the reply says what happened.
      calls.set(part.toolCallId, { answered: true })
    }
  }

  return calls
}
