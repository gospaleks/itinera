import { useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { useQueryClient } from "@tanstack/react-query"
import { useChat } from "@ai-sdk/react"

import { apiRoutes } from "@/config/apiRoutes"
import { appRoutes } from "@/config/appRoutes"
import { ApiError } from "@/lib/errors"
import { toast } from "@/components/ui/toast"
import type {
  AgentStepData,
  ItineraUIMessage,
} from "@/features/chat/api/schemas"
import { ChatEmptyState } from "@/features/chat/components/ChatEmptyState"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import {
  HISTORY_PER_PAGE,
  useLoadOlderMessages,
} from "@/features/chat/hooks/useThreadHistory"
import { useRetryCountdown } from "@/features/chat/hooks/useRetryCountdown"
import type { PendingAnswer } from "@/features/chat/transport/chatTransport"
import {
  approvalRequestBody,
  createChatTransport,
  selectionRequestBody,
  type PendingSelectionAnswer,
} from "@/features/chat/transport/chatTransport"
import {
  createScriptedTransport,
  isScenario,
} from "@/features/chat/transport/scriptedTransport"

interface ChatSessionProps {
  /** The thread being read, or `undefined` for a conversation not yet started. */
  threadId: string | undefined
  initialMessages: ItineraUIMessage[]
  /** Whether older pages exist behind the one already loaded. */
  initialHasOlder: boolean
}

/**
 * The delay before the thread list is refetched a second time.
 *
 * A conversation's title is generated **after** the turn that created it has
 * returned — the backend fires `ensureTitle` unawaited so a title can never
 * hold a reply open (CLAUDE.md §4.5.60). The first refetch therefore makes the
 * conversation *appear*, still unnamed, and this second one collects its name a
 * moment later. Two seconds is a guess at a lite-model round trip; missing it
 * costs a placeholder until the next invalidation, not a broken screen.
 */
const TITLE_SETTLE_MS = 2000

/**
 * An approval being answered.
 *
 * `approvalId` is carried alongside `toolCallId` because the two are different
 * identifiers with different owners. The **request** is keyed on `toolCallId`,
 * which is the server's; the local state flip is keyed on `approvalId`, which is
 * the SDK's and is `` `${runId}::${toolCallId}` `` on a live turn but a plain
 * `toolCallId` on one restored from a snapshot — the endpoint returns no
 * `runId`, so there is nothing to reconstruct. Deriving one from the other would
 * work in exactly one of those two cases.
 */
interface Answer extends PendingAnswer {
  approvalId: string
}

/**
 * The traveller's choice, in flight.
 *
 * Kept separate from {@link Answer} rather than folded into one nullable state,
 * because the two answer different questions and clear differently: an approval
 * has an `approvalId` and needs a local write in `onFinish` when it is declined,
 * while a selection has neither — the server produces the tool output, so there
 * is nothing for this client to write onto the part afterwards.
 */
type Selection = PendingSelectionAnswer

/**
 * One conversation.
 *
 * ## Why this is a separate component from `ChatPage`, and always `key`ed
 *
 * `useChat` recreates its underlying `Chat` — discarding every message — when
 * `options.id` changes (`@ai-sdk/react/dist/index.mjs:213`). That rules `id`
 * out as "the current thread id", because the thread id **arrives in the middle
 * of the first turn**: the server names the conversation and returns it in
 * `X-Thread-Id`, and flipping `id` at that moment would erase the reply that
 * was streaming when it arrived.
 *
 * So switching conversations is a **remount** instead. `ChatPage` fetches
 * history first and passes it in, React's `key` does the resetting, and there
 * is never a moment where two sources disagree about which conversation is
 * open.
 */
export function ChatSession({
  threadId,
  initialMessages,
  initialHasOlder,
}: ChatSessionProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()

  /**
   * `?stream=<scenario>` replaces the real endpoint with a scripted stream —
   * development only, and the whole branch is compiled away otherwise.
   *
   * `import.meta.env.DEV` is a literal `false` in a production build, so Rollup
   * removes this expression, leaving `scriptedTransport` with no reachable
   * reference and tree-shaking the module and its fixtures out of the bundle.
   *
   * Why it exists: the chat model's free tier is 5 requests a minute and 20 a
   * day, and several states this screen must handle — a 429 countdown, a
   * mid-stream truncation, a provider outage — cannot be produced against a
   * healthy backend on demand at all. See `scriptedTransport.ts`.
   */
  // Read once and narrowed once — calling `get` twice loses the type guard.
  const requestedScenario = searchParams.get("stream")
  const devScenario =
    import.meta.env.DEV && isScenario(requestedScenario)
      ? requestedScenario
      : null

  /**
   * The live thread id — the prop until the server names the conversation, and
   * the server's answer afterwards.
   *
   * State rather than a ref, which is worth a sentence because a ref looks like
   * the obvious choice for "a value non-React code reads synchronously". It is
   * not needed: `useChat` resolves its `transport` option through a ref on
   * every call (`@ai-sdk/react/dist/index.mjs:179-188`), so a transport rebuilt
   * on re-render is picked up on the next request. State also keeps this
   * component free of render-phase ref reads, which the React Compiler rejects
   * — correctly, since such a read is untracked and can tear.
   */
  const [activeThreadId, setActiveThreadId] = useState(threadId)

  const [steps, setSteps] = useState<AgentStepData[]>([])
  const [truncated, setTruncated] = useState(false)

  /**
   * The approval answer this request is carrying, or `null` for an ordinary
   * turn.
   *
   * It exists because the answer has to reach `prepareSendMessagesRequest`,
   * which the SDK calls with the message list and nothing the caller chose. It
   * is cleared in `onFinish`, which runs on success *and* on failure, so a turn
   * can never be redirected to the approval endpoint twice.
   */
  const [answering, setAnswering] = useState<Answer | null>(null)
  const [choosing, setChoosing] = useState<Selection | null>(null)
  const [oldestPage, setOldestPage] = useState(0)
  const [hasOlder, setHasOlder] = useState(initialHasOlder)
  const [loadingOlder, setLoadingOlder] = useState(false)

  const { cooldownSeconds, startCooldown } = useRetryCountdown()
  const loadOlder = useLoadOlderMessages(activeThreadId)

  /**
   * No `useMemo`, deliberately. The React Compiler is enabled in this project
   * and memoises this itself from dependencies it infers; a hand-written
   * `useMemo` disagreed with that inferred set and made the compiler skip the
   * whole component (`react-hooks/preserve-manual-memoization`) — strictly
   * worse than writing none. Rebuilding the transport is free anyway, for the
   * reason in the comment above.
   */
  const transport = devScenario
    ? createScriptedTransport(devScenario)
    : createChatTransport({
        getThreadId: () => activeThreadId,
        onThreadId: setActiveThreadId,
      })

  const {
    messages,
    setMessages,
    sendMessage,
    addToolApprovalResponse,
    status,
    stop,
  } = useChat<ItineraUIMessage>({
    transport,
    messages: initialMessages,

    // Transient parts arrive **only** here. `data-agent-step` carries
    // `transient: true`, so the SDK fires this callback and stops without
    // appending the part to the message (`ai/dist/index.mjs:6306-6308`).
    // Looking for it in `message.parts` would find nothing, always.
    onData: (part) => {
      if (part.type === "data-agent-step") {
        const step = part.data

        // Upserted by `tool`, not appended. A single lookup emits several
        // events as it progresses (`geocoding` → `fetching` → `done`), and
        // appending them would stack three lines for one tool call. The
        // `tool` id is on the wire precisely so concurrent calls stay apart.
        setSteps((current) => {
          const index = current.findIndex(
            (candidate) => candidate.tool === step.tool
          )
          if (index === -1) return [...current, step]

          const next = [...current]
          next[index] = step
          return next
        })
      }
    },

    onFinish: ({ messages: finished, isAbort, isDisconnect, isError }) => {
      setSteps([])

      // Cleared on every outcome, because this runs in the SDK's `finally`
      // (`ai/dist/index.mjs:14153`). A failed answer must leave the card
      // answerable: the run is still suspended server-side, and nothing was
      // written.
      const answered = answering
      setAnswering(null)

      // Cleared on every outcome for the same reason, and with **nothing to
      // write afterwards**. A selection has no declined branch: the server ran
      // the tool and its result is already on the part, so the equivalent of the
      // `addToolApprovalResponse` call below would be a second output for a call
      // that has one. A failed resume leaves the run suspended and the card
      // answerable, which is what clearing this makes true.
      setChoosing(null)

      /**
       * Writing the answer onto the tool part — **after** the request, never
       * before.
       *
       * Marking optimistically would have no rollback. The endpoint is
       * 10/min, so a 429 is an ordinary demo event, and the part would
       * already read `approval-responded`: the buttons gone, and nothing
       * answered on the server. This ordering costs nothing, because the two
       * cases resolve themselves differently and correctly:
       *
       * - **approved** — the continuation has already moved the part to
       *   `output-available`, so this call hits its own
       *   `state === "approval-requested"` guard and does nothing. The
       *   executed result is better evidence than a local flag anyway.
       * - **declined** — the part is still `approval-requested`, because
       *   Mastra enqueues **no chunk at all** for a denied call
       *   (`@mastra/core/dist/agent-Dj30gJa3.js:24525-24540`). This write is
       *   the only thing that moves the card out of its waiting state; without
       *   it a decline sits under Approve/Decline buttons that have already
       *   been used.
       */
      if (answered && !isError && !isAbort) {
        void addToolApprovalResponse({
          id: answered.approvalId,
          approved: answered.approved,
        })
      }

      // A disconnect is the truncation case: the failure happened after the
      // status line, where the backend can no longer write an error envelope
      // and the response simply ends (CLAUDE.md §4.5.17). An abort is the
      // user pressing stop, which needs no notice.
      setTruncated(isDisconnect)

      // The conversation this turn belongs to is refetched either way, but a
      // turn with no thread id produced no conversation at all: it was
      // refused *and* it was the turn that would have started one, so the
      // server withdrew the thread and withheld the header (§4.7.2). Nothing
      // to name, nothing to navigate to, no sidebar entry.
      if (activeThreadId === undefined) return

      if (activeThreadId !== threadId) {
        // Priming the cache before navigating is what makes the remount
        // invisible. The URL change flips `ChatPage`'s `key`, so this
        // component is replaced by a fresh one seeded from the history query
        // — and without this the query would go to the network for messages
        // that are already on screen, putting the history spinner over a
        // finished conversation.
        queryClient.setQueryData(
          apiRoutes.agent.threadMessages(activeThreadId, {
            page: 0,
            perPage: HISTORY_PER_PAGE,
          }),
          {
            messages: finished,
            total: finished.length,
            page: 0,
            perPage: HISTORY_PER_PAGE,
            hasMore: false,
          }
        )

        // The suspension state has to be primed too, or the remount blocks on
        // a cold `pending-approval` query and shows the spinner this priming
        // exists to prevent. `null` is right even when the turn *did* end in
        // an approval request: the messages primed above already carry it as
        // `approval-requested`, and `withPendingApproval` leaves those alone.
        queryClient.setQueryData(
          apiRoutes.agent.pendingApproval(activeThreadId),
          { pending: null }
        )

        // `replace` so Back leaves the conversation rather than stepping
        // through a URL the user never navigated to.
        void navigate(appRoutes.thread(activeThreadId), { replace: true })
      } else {
        /**
         * The conversation was already open, so nothing was primed — and both
         * of its caches are now out of date: the transcript gained a turn, and
         * an answered approval is no longer pending.
         *
         * `refetchType: "none"` marks them stale without fetching. An
         * immediate refetch would race the server still flushing this turn's
         * messages, and would cache the result as fresh — worse than the
         * staleness it set out to fix. Nothing on screen needs them: the
         * rendered list belongs to `useChat`. They are read again when this
         * conversation is next opened, which is exactly when they matter.
         */
        void queryClient.invalidateQueries({
          queryKey: apiRoutes.agent.threadMessages(activeThreadId, {
            page: 0,
            perPage: HISTORY_PER_PAGE,
          }),
          refetchType: "none",
        })
        void queryClient.invalidateQueries({
          queryKey: apiRoutes.agent.pendingApproval(activeThreadId),
          refetchType: "none",
        })
      }

      void queryClient.invalidateQueries({
        queryKey: apiRoutes.agent.threads(),
      })

      if (isAbort || isDisconnect) return

      // The second pass, for the generated title. See TITLE_SETTLE_MS.
      setTimeout(() => {
        void queryClient.invalidateQueries({
          queryKey: apiRoutes.agent.threads(),
        })
      }, TITLE_SETTLE_MS)
    },

    onError: (error) => {
      setSteps([])

      if (!(error instanceof ApiError)) {
        // Everything the transport throws is already an `ApiError`, so
        // reaching here means the stream itself failed — the same
        // no-envelope territory as a disconnect.
        setTruncated(true)
        return
      }

      if (error.code === "RATE_LIMITED") {
        const seconds = error.retryAfterSeconds ?? 60
        startCooldown(seconds)
        toast.add({
          title: "Too many messages",
          // Never the server's own message: a 429's text is the throttler
          // library's internal string (conventions §9.7).
          //
          // One sentence for both endpoints. Chat and approval are counted
          // separately server-side, but both allow ten a minute, so a
          // branched copy would add a way to be wrong without telling the
          // user anything more. The cooldown it starts disables the composer
          // *and* the approval buttons, since either could be what was
          // refused.
          description: `Itinera accepts 10 requests a minute. Try again in ${seconds} seconds.`,
          type: "error",
        })
        return
      }

      // Nothing is waiting any more: answered in another tab, or the run
      // finished. The two are indistinguishable by design, and neither is a
      // fault worth alarming anyone about — but the card on screen is now
      // fiction, so both caches are dropped and the next read of this
      // conversation shows what is actually true.
      if (error.code === "NOT_FOUND" && activeThreadId !== undefined) {
        void queryClient.invalidateQueries({
          queryKey: apiRoutes.agent.pendingApproval(activeThreadId),
        })
        void queryClient.invalidateQueries({
          queryKey: apiRoutes.agent.threadMessages(activeThreadId, {
            page: 0,
            perPage: HISTORY_PER_PAGE,
          }),
        })
        toast.add({
          title: "That request was already answered",
          description:
            "Nothing is waiting for approval in this conversation any more. Reload to see where it got to.",
          type: "error",
        })
        return
      }

      if (error.code === "MODEL_UNAVAILABLE") {
        toast.add({
          title: "The travel agent is unavailable",
          description:
            "The language model provider refused this turn. Wait a moment and send it again.",
          type: "error",
        })
        return
      }

      toast.add({
        title: "That message did not go through",
        description: error.message,
        type: "error",
      })
    },
  })

  function send(text: string) {
    setTruncated(false)
    void sendMessage({ text })
  }

  /**
   * Answers a gated tool call.
   *
   * `sendMessage()` with **no argument** is the trigger: it makes a request from
   * the messages already held (`ai/dist/index.mjs`, `sendMessage`), which is
   * what a continuation is — no new user turn, and the reply appends to the
   * assistant message already on screen.
   *
   * The alternative, `sendAutomaticallyWhen`, is not used. It re-evaluates after
   * every stream settles, so a state the continuation happens not to clear would
   * re-fire the request forever. Note that the guarantee against a double send
   * is *not* that the option is unset — `useChat` always installs a wrapper
   * returning `?? false` (`@ai-sdk/react/dist/index.mjs:205-208`) — but that
   * nothing ever makes it return true.
   */
  function answer(next: Answer) {
    if (answering) return

    setTruncated(false)
    // Held for the UI — which call is busy, and which answer `onFinish` has to
    // write onto the part. The request does **not** read it: it carries the
    // answer in its own body, because this state has not committed yet.
    setAnswering(next)
    void sendMessage(undefined, { body: approvalRequestBody(next) })
  }

  /**
   * Answers a tool that paused to offer the traveller options.
   *
   * The same mechanism as `answer` above — `sendMessage()` with no new user
   * turn, the answer carried in the per-request body — and for the same reasons,
   * which are on `approvalRequestBody`.
   *
   * **`addToolOutput` is deliberately not called afterwards.** The server ran
   * the tool when it resumed the run, so its output arrives on the continuation
   * as `tool-output-available`; writing one here would be a second output for a
   * call that already has one.
   */
  function choose(next: Selection) {
    if (choosing || answering) return

    setTruncated(false)
    setChoosing(next)
    void sendMessage(undefined, { body: selectionRequestBody(next) })
  }

  function handleLoadOlder() {
    if (loadingOlder || !hasOlder) return

    setLoadingOlder(true)
    const next = oldestPage + 1

    void loadOlder(next)
      .then((page) => {
        // Prepended, because page N+1 is *older* than page N — this API
        // paginates backwards from the newest page. `preserveScrollOnPrepend`
        // on the viewport holds the reader's position while it happens.
        setMessages((current) => [...page.messages, ...current])
        setOldestPage(next)
        setHasOlder(page.hasMore)
      })
      .catch(() => {
        // Deliberately not surfaced. The transcript on screen is intact, the
        // user lost nothing, and the trigger fires again on the next scroll.
        setHasOlder(true)
      })
      .finally(() => setLoadingOlder(false))
  }

  const streaming = status === "streaming" || status === "submitted"

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {messages.length === 0 ? (
        <ChatEmptyState onPick={send} />
      ) : (
        <MessageList
          messages={messages}
          status={status}
          steps={steps}
          truncated={truncated}
          hasOlder={hasOlder}
          loadingOlder={loadingOlder}
          onLoadOlder={handleLoadOlder}
          onAnswer={answer}
          onChoose={choose}
          answeringToolCallId={answering?.toolCallId ?? choosing?.toolCallId}
          // A turn in flight or a cooldown both mean this cannot be sent now.
          // Without the cooldown here, the composer would be disabled while the
          // approval buttons invited the user straight into another 429.
          answerDisabled={streaming || cooldownSeconds > 0}
        />
      )}

      <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4">
        <Composer
          onSend={send}
          onStop={stop}
          streaming={streaming}
          cooldownSeconds={cooldownSeconds}
        />

        {/*
          Under the composer, because that is the last thing read before sending
          and the last thing seen after an answer — and because it is the one
          place on the screen that is present in every state, including the empty
          one.

          Quiet on purpose: `text-xs text-muted-foreground` is the softest
          legible step in this scale, and an `Alert` — the registry's component
          for a callout — would be exactly wrong here. A standing caveat that
          never changes must not look like a warning about something that just
          happened.

          The copy names what to check rather than saying "AI can make
          mistakes": a caveat that cannot be acted on is decoration. Prices,
          opening hours and entry rules are the three things this agent will
          confidently get wrong, since they change faster than any model's
          knowledge and no tool here verifies them.

          Not an `aria-live` region and not `role="note"` — it is static prose
          and a screen reader should meet it in document order, once.
        */}
        <p className="pt-2 text-center text-xs text-muted-foreground">
          Itinera can make mistakes. Confirm prices, opening hours and entry
          rules before you travel.
        </p>
      </div>
    </div>
  )
}
