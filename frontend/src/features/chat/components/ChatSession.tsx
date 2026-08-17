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
import { createChatTransport } from "@/features/chat/transport/chatTransport"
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

  const { messages, setMessages, sendMessage, status, stop } =
    useChat<ItineraUIMessage>({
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
              (candidate) => candidate.tool === step.tool,
            )
            if (index === -1) return [...current, step]

            const next = [...current]
            next[index] = step
            return next
          })
        }
      },

      onFinish: ({ messages: finished, isAbort, isDisconnect }) => {
        setSteps([])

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
          // that are already on screen, showing a skeleton over a finished
          // conversation.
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
            },
          )

          // `replace` so Back leaves the conversation rather than stepping
          // through a URL the user never navigated to.
          void navigate(appRoutes.thread(activeThreadId), { replace: true })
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
            description: `Chat is limited to 10 messages a minute. Try again in ${seconds} seconds.`,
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
        />
      )}

      <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4">
        <Composer
          onSend={send}
          onStop={stop}
          streaming={streaming}
          cooldownSeconds={cooldownSeconds}
        />
      </div>
    </div>
  )
}
