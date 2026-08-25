import { useEffect } from "react"
import type { ChatStatus } from "ai"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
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
import { ActivityIndicator } from "@/features/chat/components/ActivityIndicator"
import { AgentStepStrip } from "@/features/chat/components/AgentStepStrip"
import { CopyMessageButton } from "@/features/chat/components/CopyMessageButton"
import type { ApprovalAnswer } from "@/features/chat/components/MessagePart"
import { MessagePart } from "@/features/chat/components/MessagePart"
import { activityPhase } from "@/features/chat/lib/activityPhase"
import { messageText } from "@/features/chat/lib/messageText"
import { suspendedCalls } from "@/features/chat/lib/suspendedParts"
import type { PendingSelectionAnswer } from "@/features/chat/transport/chatTransport"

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
  /** Answers a tool that paused to offer the traveller options. */
  onChoose: (answer: PendingSelectionAnswer) => void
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
  onChoose,
  answeringToolCallId,
  answerDisabled,
}: MessageListProps) {
  const lastMessage = messages.at(-1)
  const streaming = status === "streaming" || status === "submitted"

  /**
   * Whether a tool is still working *right now*.
   *
   * `done` and `failed` are terminal, and a strip made only of terminal rows is
   * a strip of ticks — which is what the model looks like it is doing nothing
   * behind. It is not: after a tool returns, the result goes back to the model
   * and the next step of the turn begins, which is another wait with nothing on
   * screen.
   */
  const stepRunning = steps.some(
    (step) => step.status === "geocoding" || step.status === "fetching"
  )

  const showSteps = streaming && steps.length > 0

  /**
   * The generic status word, or `null` when it would be noise.
   *
   * Two suppressions, and they are different in kind. A **running step** is
   * suppressed here, because it is already saying something specific ("Locating
   * Niš…") and the vague word would be talking over it — the vague-to-specific
   * rule. Anything **actively arriving** is suppressed inside `activityPhase`,
   * which is where the message parts are read.
   *
   * A strip of *finished* ticks suppresses nothing: it describes what has
   * happened, not what is happening, and the wait behind it is the silence users
   * read as a hang.
   */
  const phase = streaming && !stepRunning ? activityPhase(lastMessage) : null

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

              /**
               * A message is copyable once it has text and has stopped moving.
               *
               * Withheld mid-stream on purpose: the button would appear as the
               * first token lands and copy half a sentence, and an action whose
               * result depends on when you reached it is worse than one that
               * arrives a moment later. A message with no text at all — a turn
               * that only asked for an approval — gets no footer either, rather
               * than a button that copies an empty string.
               */
              const copyable = messageText(message)
              const showCopy = copyable.length > 0 && !(streaming && isLast)

              // Hoisted out of the `parts.map` below deliberately: both this and
              // the map walk the same array, so calling it per part would be
              // quadratic in the one message that is long. It answers with a
              // shared frozen empty set for every message that has no suspended
              // call, which is almost all of them.
              const suspended = suspendedCalls(message)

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
                            {copyable}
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
                              suspended={suspended}
                              onAnswer={onAnswer}
                              onChoose={onChoose}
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

                      {/*
                        `MessageFooter` is the registry's own slot for this, and
                        using it buys the alignment for free: it carries
                        `group-data-[align=end]/message:justify-end`, so the same
                        markup puts the button under the left edge of an answer
                        and under the right edge of the user's own bubble. It
                        belongs inside `MessageContent` rather than beside it —
                        `Message` itself is a *row* (avatar | content), and only
                        `MessageContent` is the column.

                        Revealed on hover, in the pattern the registry uses for
                        its own sidebar actions (`ui/sidebar.tsx:570`): a copy
                        icon under all forty messages of a conversation is noise,
                        and this is what every reference client does. Three
                        details make that safe rather than clever —

                        `opacity`, never `hidden`, so the row occupies its height
                        in both states and nothing shifts when the pointer
                        arrives.

                        `group-focus-within` beside `group-hover`, so the button
                        is reachable by keyboard. Without it the control exists,
                        takes a tab stop, and is invisible while focused.

                        `max-md:opacity-100`, because Tailwind gates `hover:` and
                        `group-hover:` behind `@media (hover: hover)` — on a
                        touch screen the reveal never fires, so below `md` the
                        button is simply always there. Written as three variants
                        that all set `100` over a base of `0`, which is
                        order-independent; a `md:opacity-0` written the other way
                        round would depend on how Tailwind happens to sort two
                        conflicting variants.
                      */}
                      {showCopy && (
                        <MessageFooter className="opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100 max-md:opacity-100">
                          <CopyMessageButton text={copyable} />
                        </MessageFooter>
                      )}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              )
            })}

            {/* Outside the message list, because neither of these is a message:
                both are transient and gone the moment the turn finishes.

                They stack rather than exclude each other — the strip reports
                what the agent *did*, the indicator names what it is doing now,
                and a turn with several tool calls needs both at once.

                `ActivityIndicator` is mounted only for the wait it describes and
                unmounted the moment anything arrives. That is its contract, not
                an implementation detail: it holds the clock for one silence, so
                remounting is what resets it. */}
            {(showSteps || phase !== null) && (
              <MessageScrollerItem messageId="agent-progress">
                {showSteps && <AgentStepStrip steps={steps} />}
                {phase !== null && <ActivityIndicator phase={phase} />}
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>

        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
