import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type {
  ItineraUIMessage,
  ItineraUIPart,
  PendingSelection,
} from "@/features/chat/api/schemas"
import { PendingSelectionResponseSchema } from "@/features/chat/api/schemas"

/**
 * The options a conversation is waiting on, and the patch that puts them back on
 * screen after a reload.
 *
 * ## Why a query is needed at all
 *
 * The same reason `usePendingApproval` needs one, arrived at from the opposite
 * direction. A suspend emits **one** part, `data-tool-call-suspended`, and no
 * `data-*` part survives a history read. Unlike an approval it also never
 * touches the tool part — nothing writes `approval-requested`, and `ai@6` has no
 * `suspended` state for it to write — so a reloaded transcript holds a
 * `search_stays` call frozen at `input-available` with **nothing at all** saying
 * a person is being asked something.
 *
 * The run is still suspended in `mastra_workflow_snapshot`, and
 * `GET /agent/threads/{id}/pending-selection` reads the payload back out. That
 * snapshot is the source of truth for what was offered — which is also what the
 * server validates the answer against, so the options on screen are exactly the
 * ids it will accept.
 *
 * ## Why the reloaded path synthesises the live part
 *
 * `withPendingSelection` builds a `data-tool-call-suspended` part rather than
 * teaching the card a second shape. So `MessagePart` has **one** branch and the
 * card has one input, live and reloaded alike — the same move
 * `withPendingApproval` makes when it builds an `approval-requested` tool part.
 */

/**
 * `null` means nothing is waiting, which the route reports as a 200 rather than
 * a 404 — matching its approval twin, so a client learns one contract.
 */
export function usePendingSelection(threadId: string | undefined) {
  return useQuery({
    queryKey: apiRoutes.agent.pendingSelection(threadId ?? ""),
    // Guards the *key*, not the request: `apiRoutes` segments are built eagerly,
    // so this must not be constructed for `undefined`.
    enabled: Boolean(threadId),
    select: (data: unknown) =>
      PendingSelectionResponseSchema.parse(data).pending,
    // Whether a run is suspended changes exactly when this client answers it,
    // and that case invalidates the key explicitly. A background refetch would
    // otherwise race a turn that is mid-continuation.
    staleTime: Infinity,
  })
}

/** The synthetic message id, stable so `MessageScroller`'s key does not churn. */
function syntheticMessageId(toolCallId: string): string {
  return `pending-selection-${toolCallId}`
}

/**
 * A data part in the shape the live stream would have produced.
 *
 * `runId` is empty here and that is honest rather than a placeholder: the
 * endpoint does not return one, because nothing reads it back. The live part
 * carries Mastra's, and both are ignored for the same reason — the request that
 * answers a selection sends `toolCallId` and the server finds the run from the
 * JWT.
 */
function suspendedPart(pending: PendingSelection): ItineraUIPart {
  return {
    type: "data-tool-call-suspended",
    data: {
      runId: "",
      toolCallId: pending.toolCallId,
      toolName: pending.toolName,
      suspendPayload: pending.suspendPayload,
    },
  }
}

/**
 * Puts a suspended selection back into a loaded transcript.
 *
 * **Pure, and idempotent by identity.** It returns the array it was given unless
 * it has something to change, because `ChatSession` primes the history cache
 * with messages that may already carry the part and the remount then runs this
 * over them again.
 *
 * It lives beside the query rather than in a module of its own: it exists only
 * to serve that query's result, and its inputs are that response plus the
 * transcript the same hook loads.
 */
export function withPendingSelection(
  messages: ItineraUIMessage[],
  pending: PendingSelection | null | undefined
): ItineraUIMessage[] {
  if (!pending) return messages

  // A manual scan rather than `findLastIndex`, which needs a newer lib target
  // than this project sets.
  let index = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "assistant") {
      index = i
      break
    }
  }

  // No assistant message to attach it to. Rather than drop the selection — which
  // would leave a suspended run with no way to answer it — carry it on a message
  // of its own.
  if (index === -1) {
    return [
      ...messages,
      {
        id: syntheticMessageId(pending.toolCallId),
        role: "assistant",
        parts: [suspendedPart(pending)],
      },
    ]
  }

  const message = messages[index]

  // Already carrying it — primed by a turn that has just finished, or patched by
  // an earlier run of this function. Either way it is correct as it stands.
  const carried = message.parts.some(
    (part) =>
      part.type === "data-tool-call-suspended" &&
      part.data.toolCallId === pending.toolCallId
  )

  if (carried) return messages

  const next = [...messages]
  next[index] = {
    ...message,
    parts: [...message.parts, suspendedPart(pending)],
  }
  return next
}
