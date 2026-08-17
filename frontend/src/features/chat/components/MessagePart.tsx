import {
  isDataUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolOrDynamicToolUIPart,
} from "ai"

import type { ItineraUIPart } from "@/features/chat/api/schemas"
import { Markdown } from "@/features/chat/components/Markdown"
import { PendingApprovalNotice } from "@/features/chat/components/PendingApprovalNotice"
import { ReasoningBlock } from "@/features/chat/components/ReasoningBlock"
import { RefusalNotice } from "@/features/chat/components/RefusalNotice"
import { ToolCard } from "@/features/chat/components/ToolCard"

interface MessagePartProps {
  part: ItineraUIPart
  /** True while this message is the one being streamed, for shimmer states. */
  streaming: boolean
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
export function MessagePart({ part, streaming }: MessagePartProps) {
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

  if (isToolOrDynamicToolUIPart(part)) {
    return (
      <ToolCard
        toolName={"toolName" in part ? part.toolName : part.type}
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

    // The richer half of the two-part approval event. Stage 4 turns this into
    // a real approve/decline card against POST /agent/chat/approval; until
    // then it must still render *something*, because a client that ignores
    // both approval parts shows an empty assistant message and the user is
    // left waiting for a turn that has already stopped (CLAUDE.md §4.7.4).
    if (part.type === "data-tool-call-approval") {
      return <PendingApprovalNotice data={part.data} />
    }

    // `data-agent-step` is transient and never arrives here — it is handled in
    // `onData` and rendered by `AgentStepStrip`. Falling through is correct.
    return null
  }

  // `tool-approval-request` (the protocol half, carrying only ids),
  // `step-start`, files, sources, and anything the SDK adds later.
  return null
}
