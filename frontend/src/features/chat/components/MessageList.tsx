import { useEffect } from "react"
import type { ChatStatus } from "ai"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Message, MessageContent } from "@/components/ui/message"
import { Marker, MarkerContent } from "@/components/ui/marker"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScrollerVisibility,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import type {
  AgentStepData,
  ItineraUIMessage,
} from "@/features/chat/api/schemas"
import { AgentStepStrip } from "@/features/chat/components/AgentStepStrip"
import type { ApprovalAnswer } from "@/features/chat/components/MessagePart"
import { MessagePart } from "@/features/chat/components/MessagePart"
import { ThinkingIndicator } from "@/features/chat/components/ThinkingIndicator"

/**
 * Whether a message has anything `MessagePart` would actually draw.
 *
 * An assistant message exists before it has content: the stream opens with
 * `start` and `step-start`, both of which render nothing. Asking "is there an
 * assistant message yet?" would therefore hide the waiting indicator a second
 * too early and leave a blank column; asking what is *renderable* is the same
 * question `MessagePart` answers, kept in one place so the two cannot drift.
 */
function hasVisibleContent(message: ItineraUIMessage): boolean {
  return message.parts.some((part) => {
    if (part.type === "text") return part.text.length > 0
    if (part.type === "step-start") return false
    // Drawn by the tool part beside it, never on its own, so it is not content
    // in its own right (see `MessagePart`).
    if (part.type === "data-tool-call-approval") return false
    // A transient part never reaches `parts` at all, so anything else left here
    // — reasoning, a tool call, a tripwire — is drawn.
    return true
  })
}

interface MessageListProps {
  messages: ItineraUIMessage[]
  status: ChatStatus
  /** Transient progress events for the turn in flight, latest per tool. */
  steps: AgentStepData[]
  /** True when the last turn ended without a finish chunk. */
  truncated: boolean
  hasOlder: boolean
  loadingOlder: boolean
  onLoadOlder: () => void
  /**
   * Answers a gated tool call.
   *
   * Passed down rather than read from a context: it is one hop from the session
   * that owns the request to the card that triggers it, and a context abstracted
   * from a single call site is the guess §13.4 warns against.
   */
  onAnswer: (answer: ApprovalAnswer) => void
  answeringToolCallId?: string
  answerDisabled: boolean
}

/**
 * Watches for the top of the transcript coming into view and asks for the next
 * (older) page.
 *
 * `useMessageScrollerVisibility` is the escape hatch the scroller documents for
 * exactly this — reading its state rather than re-implementing it. The
 * alternative is an `IntersectionObserver` and a scroll handler, which is the
 * thing `MessageScroller` exists to make unnecessary.
 */
function OlderMessagesTrigger({
  firstMessageId,
  hasOlder,
  loading,
  onLoadOlder,
}: {
  firstMessageId: string | undefined
  hasOlder: boolean
  loading: boolean
  onLoadOlder: () => void
}) {
  const { visibleMessageIds } = useMessageScrollerVisibility()

  const atTop =
    firstMessageId !== undefined && visibleMessageIds.includes(firstMessageId)

  useEffect(() => {
    if (atTop && hasOlder && !loading) onLoadOlder()
  }, [atTop, hasOlder, loading, onLoadOlder])

  if (!hasOlder) return null

  return (
    <Marker>
      <MarkerContent className="text-muted-foreground">
        {loading ? (
          <span className="flex items-center gap-2">
            <Spinner /> Loading earlier messages…
          </span>
        ) : (
          "Scroll up for earlier messages"
        )}
      </MarkerContent>
    </Marker>
  )
}

/**
 * The transcript.
 *
 * Every behaviour a chat UI usually reinvents belongs to `MessageScroller` and
 * is deliberately not written here: following the live edge while tokens
 * arrive, yielding the moment the user scrolls up, anchoring the turn that just
 * started, and holding scroll position when older messages are prepended
 * (`preserveScrollOnPrepend`). There is no `useStickToBottom`, no
 * `ResizeObserver` and no `scrollTop` arithmetic in this file, and adding any
 * would be a regression rather than a fix.
 */
export function MessageList({
  messages,
  status,
  steps,
  truncated,
  hasOlder,
  loadingOlder,
  onLoadOlder,
  onAnswer,
  answeringToolCallId,
  answerDisabled,
}: MessageListProps) {
  const lastMessage = messages.at(-1)
  const streaming = status === "streaming" || status === "submitted"

  /**
   * Nothing of the reply is on screen yet.
   *
   * The role test is load-bearing: for the first moment after sending, the last
   * message is the **user's**, which has visible content — so asking only
   * "does the last message render anything?" would answer yes and hide the
   * indicator exactly when it is needed. What is being asked is whether the
   * *assistant* has produced anything, and it has not until an assistant
   * message exists and carries a drawable part.
   */
  const awaitingReply =
    lastMessage === undefined ||
    lastMessage.role !== "assistant" ||
    !hasVisibleContent(lastMessage)

  /**
   * Whether a tool is still working *right now*.
   *
   * `done` and `failed` are terminal, and a strip made only of terminal rows is
   * a strip of ticks — which is what the model looks like it is doing nothing
   * behind. It is not: after a tool returns, the result goes back to the model
   * and the next step of the turn begins, which is another wait with nothing on
   * screen. So the indicator returns for it.
   */
  const stepRunning = steps.some(
    (step) => step.status === "geocoding" || step.status === "fetching",
  )

  const showSteps = streaming && steps.length > 0
  // Not "there are no steps yet" — that hid the indicator for the whole gap
  // between a tool finishing and the model resuming, leaving a frozen tick that
  // reads as a hang. The real question is whether anything is *actively* in
  // progress: before the first step nothing is, and between steps nothing is.
  const showThinking = streaming && awaitingReply && !stepRunning

  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      {/*
        `flex-1 min-h-0` rather than the registry's own `size-full`.

        `MessageScroller` ships `h-full`, which claims the *whole* height of its
        parent — leaving none for the composer beside it, so the composer is
        pushed off the bottom of the screen and the transcript never overflows
        anything. `flex-1` sets `flex-basis: 0%`, which takes precedence over
        `height` for a column flex item, so the scroller takes exactly the space
        the composer does not. `min-h-0` is what lets it shrink below its
        content; without it a flex item refuses to, and the overflow escapes
        upward instead of reaching the viewport.
      */}
      <MessageScroller className="min-h-0 flex-1">
        {/*
          The registry sets `scrollbar-width: thin` but never sets a
          `scrollbar-color` in the resting state — it only uses the colour
          utilities under `data-autoscrolling:`, to hide the bar while the view
          is following the stream. So the thumb keeps the operating system's
          default colour, which is the grey slab Windows draws.

          These are Tailwind's own `scrollbar-*` utilities writing the same
          `--tw-scrollbar-thumb` custom property the registry's variant writes,
          which is why they compose rather than fight: while autoscrolling the
          `[data-autoscrolling]` selector still wins on specificity and the bar
          stays invisible, and the moment the user takes over it appears in the
          theme's own border colour.
        */}
        <MessageScrollerViewport
          preserveScrollOnPrepend
          aria-label="Conversation"
          className="scrollbar-thumb-border scrollbar-track-transparent hover:scrollbar-thumb-muted-foreground/50"
        >
          <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6">
            <OlderMessagesTrigger
              firstMessageId={messages[0]?.id}
              hasOlder={hasOlder}
              loading={loadingOlder}
              onLoadOlder={onLoadOlder}
            />

            {messages.map((message) => {
              const isUser = message.role === "user"
              const isLast = message.id === lastMessage?.id

              return (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  // The user's message is what the turn is anchored to: it
                  // settles near the top so the reply has room to stream in
                  // below it without the view chasing the text.
                  scrollAnchor={isUser}
                >
                  <Message align={isUser ? "end" : "start"}>
                    <MessageContent>
                      {isUser ? (
                        <Bubble align="end">
                          <BubbleContent className="whitespace-pre-wrap">
                            {message.parts
                              .filter((part) => part.type === "text")
                              .map((part) => part.text)
                              .join("")}
                          </BubbleContent>
                        </Bubble>
                      ) : (
                        <div className="flex flex-col gap-3">
                          {message.parts.map((part, index) => (
                            <MessagePart
                              // Parts have no stable id and their order is the
                              // stream's; the index is the identity here, and
                              // it is stable because parts are only ever
                              // appended or mutated in place, never reordered.
                              key={`${message.id}-${index}`}
                              part={part}
                              streaming={streaming && isLast}
                              onAnswer={onAnswer}
                              answeringToolCallId={answeringToolCallId}
                              answerDisabled={answerDisabled}
                            />
                          ))}

                          {isLast && truncated && (
                            <Marker>
                              <MarkerContent className="text-muted-foreground">
                                The response was interrupted.
                              </MarkerContent>
                            </Marker>
                          )}
                        </div>
                      )}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              )
            })}

            {/* Outside the message list, because neither of these is a message:
                both are transient and gone the moment the turn finishes.

                They stack rather than exclude each other, and the rule is about
                *active work*, not about which exists. A running step already
                says what is happening, so the indicator stays out of its way;
                but a strip of finished ticks says nothing about the model
                thinking behind them, so it comes back underneath. That covers
                both silences in a turn — before the first step, and between a
                tool returning and the model resuming. */}
            {(showSteps || showThinking) && (
              <MessageScrollerItem messageId="agent-progress">
                {showSteps && <AgentStepStrip steps={steps} />}
                {showThinking && <ThinkingIndicator />}
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>

        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
