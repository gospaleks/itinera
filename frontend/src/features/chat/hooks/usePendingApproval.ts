import { isToolUIPart } from "ai"
import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type {
  ItineraUIMessage,
  ItineraUIPart,
  PendingApproval,
} from "@/features/chat/api/schemas"
import { PendingApprovalResponseSchema } from "@/features/chat/api/schemas"

/**
 * The tool call a conversation is waiting on, and the patch that puts it back on
 * screen after a reload.
 *
 * ## Why a query is needed at all
 *
 * An approval arrives as two stream parts, and **neither survives a reload**.
 * The `data-tool-call-approval` part is a `data-*` part, and the v6 history read
 * drops those. What *is* persisted is the tool part itself — as
 * `input-available` with no `approval` field, because Mastra writes
 * `approval-requested` to the store only on a path a suspend never takes. So
 * after a reload the transcript shows a call that was made and never answered,
 * with nothing to say a person is being asked something.
 *
 * The run is still suspended in `mastra_workflow_snapshot`, and
 * `GET /agent/threads/{id}/pending-approval` reads its arguments back out. That
 * snapshot — not the transcript, and never the client — is the source of truth
 * for what will run if the user approves (CLAUDE.md §4.6.35).
 */

/**
 * `null` means nothing is waiting, which the route reports as a 200 rather than
 * a 404 — so an unanswered conversation and an ordinary one are told apart by
 * data, not by an error path.
 */
export function usePendingApproval(threadId: string | undefined) {
  return useQuery({
    queryKey: apiRoutes.agent.pendingApproval(threadId ?? ""),
    // Guards the *key*, not the request: `apiRoutes` segments throw on an
    // absent value by design, so this must not be built for `undefined`.
    enabled: Boolean(threadId),
    select: (data: unknown) =>
      PendingApprovalResponseSchema.parse(data).pending,
    // Whether a run is suspended changes exactly when this client answers it or
    // another tab does, and the first case invalidates this key explicitly. A
    // background refetch would otherwise race a turn that is mid-continuation.
    staleTime: Infinity,
  })
}

/** The synthetic message id, stable so `MessageScroller`'s key does not churn. */
function syntheticMessageId(toolCallId: string): string {
  return `pending-approval-${toolCallId}`
}

/**
 * A tool part in the state the live stream would have produced.
 *
 * `approval.id` is ours alone. On the live path it is Mastra's
 * `` `${runId}::${toolCallId}` ``, but nothing reads it back: it is matched only
 * against itself by `addToolApprovalResponse`, and the request that answers the
 * approval sends `toolCallId` and never a `runId` — which is what makes
 * answering somebody else's approval unexpressible rather than merely rejected.
 * The endpoint does not return a `runId` either, so there is nothing to imitate.
 */
function approvalRequestedPart(pending: PendingApproval): ItineraUIPart {
  // Built field by field rather than spread over the part it replaces. A spread
  // would carry whatever the persisted call left behind, and — because the tool
  // part is a discriminated union of eight states — it also type-checks against
  // the wrong member, since every state supplies a different combination of
  // `output`, `errorText` and `approval`.
  return {
    type: `tool-${pending.toolName}`,
    toolCallId: pending.toolCallId,
    state: "approval-requested",
    // The snapshot's arguments, deliberately, rather than whatever the
    // transcript recorded as the call's input. The two agree today; if they ever
    // disagree, the snapshot is the one that will actually run.
    input: pending.args,
    approval: { id: pending.toolCallId },
  }
}

/**
 * Puts a suspended approval back into a loaded transcript.
 *
 * **Pure, and idempotent by identity.** It returns the array it was given unless
 * it has something to change, because `ChatSession` primes the history cache
 * with messages that already carry `approval-requested` and the remount then
 * runs this over them again.
 *
 * It lives beside the query rather than in a module of its own: it exists only
 * to serve that query's result, and its inputs are that response plus the
 * transcript the same hook loads.
 */
export function withPendingApproval(
  messages: ItineraUIMessage[],
  pending: PendingApproval | null | undefined,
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

  // No assistant message to attach it to. Rather than drop the approval — which
  // would leave a suspended run with no way to answer it — carry it on a message
  // of its own.
  if (index === -1) {
    return [
      ...messages,
      {
        id: syntheticMessageId(pending.toolCallId),
        role: "assistant",
        parts: [approvalRequestedPart(pending)],
      },
    ]
  }

  const message = messages[index]
  const existing = message.parts.find(
    (part) => isToolUIPart(part) && part.toolCallId === pending.toolCallId,
  )

  // Already carrying the approval — either primed by a turn that has just
  // finished, or answered and persisted as `output-denied`. Both are correct as
  // they stand, and overwriting the second would un-answer a decline on screen.
  if (existing && isToolUIPart(existing) && existing.approval !== undefined) {
    return messages
  }

  const parts: ItineraUIPart[] = existing
    ? message.parts.map((part) =>
        part === existing ? approvalRequestedPart(pending) : part,
      )
    : [...message.parts, approvalRequestedPart(pending)]

  const next = [...messages]
  next[index] = { ...message, parts }
  return next
}
