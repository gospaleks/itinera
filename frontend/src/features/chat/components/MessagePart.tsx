import { isDataUIPart, isReasoningUIPart, isTextUIPart, isToolUIPart } from "ai"

import type { ItineraUIPart } from "@/features/chat/api/schemas"
import { ApprovalCard } from "@/features/chat/components/ApprovalCard"
import { Markdown } from "@/features/chat/components/Markdown"
import { ReasoningBlock } from "@/features/chat/components/ReasoningBlock"
import { RefusalNotice } from "@/features/chat/components/RefusalNotice"
import { ToolCard } from "@/features/chat/components/ToolCard"
import { TruncationNotice } from "@/features/chat/components/TruncationNotice"

/**
 * Both identifiers, because they are not interchangeable: the request is keyed
 * on `toolCallId` and the SDK's local state flip on `approvalId`.
 */
export interface ApprovalAnswer {
  toolCallId: string
  approvalId: string
  approved: boolean
}

interface MessagePartProps {
  part: ItineraUIPart
  /** True while this message is the one being streamed, for shimmer states. */
  streaming: boolean
  /** Answers a gated tool call. Absent where nothing can be answered. */
  onAnswer?: (answer: ApprovalAnswer) => void
  /** The call whose answer is in flight, if any. */
  answeringToolCallId?: string
  /** Another turn is streaming, or a rate-limit cooldown is running. */
  answerDisabled?: boolean
}

/**
 * A tool part's `input` is `unknown` and the proposal readers take an object.
 *
 * Anything else is rendered as an empty proposal rather than crashing the
 * transcript: these arguments are the model's, and a card that throws would
 * take the whole conversation with it.
 */
function asArgs(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}
}

/**
 * The switchboard: one message part in, one piece of UI out.
 *
 * **An unrecognised part renders nothing, silently, and that is the design.**
 * The part union is the AI SDK's and it grows with every tool and data type the
 * agent gains; throwing or rendering a placeholder for an unknown one would
 * turn a forward-compatible stream into a broken screen. The schema layer makes
 * the same choice for the same reason — `parts` is deliberately permissive so
 * an unknown part travels rather than being stripped.
 *
 * The guards come from `ai` rather than being hand-written `part.type === …`
 * comparisons: they narrow properly and they do not need revisiting if the
 * union gains a second member of a shape.
 */
export function MessagePart({
  part,
  streaming,
  onAnswer,
  answeringToolCallId,
  answerDisabled = false,
}: MessagePartProps) {
  if (isTextUIPart(part)) {
    if (part.text.length === 0) return null
    return <Markdown>{part.text}</Markdown>
  }

  if (isReasoningUIPart(part)) {
    return (
      <ReasoningBlock
        text={part.text}
        streaming={streaming && part.state !== "done"}
      />
    )
  }

  // `isToolUIPart` covers static *and* dynamic tool parts;
  // `isToolOrDynamicToolUIPart`, which this used to call, is a deprecated alias
  // of it (`ai/dist/index.d.ts:1946-1948`) — the same function under an older
  // name, so the swap is a rename.
  if (isToolUIPart(part)) {
    const toolName = "toolName" in part ? part.toolName : part.type.slice(5)

    // An `approval` field is the whole discriminator, and it is present in
    // every state a gated call passes through: `approval-requested` while it
    // waits, `approval-responded` once declined, `output-denied` when that
    // decline comes back from the store, and `output-available` after an
    // approved call has run — because `updateToolPart` never clears it. So a
    // write that went through a gate stays visibly gated afterwards, rather
    // than collapsing into an ordinary tool result.
    const approval = part.approval

    if (approval !== undefined) {
      const { toolCallId } = part

      return (
        <ApprovalCard
          toolName={toolName}
          args={asArgs(part.input)}
          state={part.state}
          approved={approval.approved}
          onAnswer={(approved) =>
            onAnswer?.({ toolCallId, approvalId: approval.id, approved })
          }
          busy={answeringToolCallId === toolCallId}
          disabled={answerDisabled}
        />
      )
    }

    return (
      <ToolCard
        toolName={toolName}
        state={part.state}
        input={"input" in part ? part.input : undefined}
        output={"output" in part ? part.output : undefined}
        errorText={"errorText" in part ? part.errorText : undefined}
        streaming={streaming}
      />
    )
  }

  if (isDataUIPart(part)) {
    // A guardrail refusal. Not transient, so unlike `data-agent-step` it does
    // reach the message and can be rendered from it
    // (`@mastra/ai-sdk/dist/index.js:9113`).
    if (part.type === "data-tripwire") {
      return <RefusalNotice data={part.data} />
    }

    // The provider ended the turn early. Not transient, so — like the tripwire
    // above and unlike `data-agent-step` — it reaches the message and renders
    // declaratively. It arrives immediately before `finish`, which is what puts
    // it last in the bubble, under whatever text did make it through.
    if (part.type === "data-turn-cut-short") {
      return <TruncationNotice />
    }

    // The richer half of the two-part approval event, and stage 4 renders
    // **nothing** for it — which is not the same as ignoring it.
    //
    // Everything it carries is already on the tool part above: Mastra emits
    // `tool-call` before `tool-call-approval`, so the part exists first and its
    // `input` is these same args. Rendering both would show the proposal twice
    // live and once after a reload, since a `data-*` part does not survive a
    // history read. Driving the card off the part that *does* survive is what
    // makes the two paths one path.
    if (part.type === "data-tool-call-approval") {
      return null
    }

    // `data-agent-step` is transient and never arrives here — it is handled in
    // `onData` and rendered by `AgentStepStrip`. Falling through is correct.
    return null
  }

  // `step-start`, files, sources, and anything the SDK adds later.
  //
  // Not `tool-approval-request`: `isToolUIPart` is `type.startsWith("tool-")`,
  // so that one would be caught by the tool branch above, not here. It never
  // arrives as a part in any case — the SDK folds it into the existing tool
  // part rather than appending it (`ai/dist/index.mjs:6157`).
  return null
}
