import { useCallback } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import type { ItineraUIMessage } from "@/features/chat/api/schemas"
import { ThreadMessagesResponseSchema } from "@/features/chat/api/schemas"
import {
  usePendingApproval,
  withPendingApproval,
} from "@/features/chat/hooks/usePendingApproval"
import {
  usePendingSelection,
  withPendingSelection,
} from "@/features/chat/hooks/usePendingSelection"

/**
 * A conversation's transcript, paginated **backwards**.
 *
 * `page=0` is the *newest* page and messages read oldest-first within it
 * (CLAUDE.md §4.7.7). That is not a choice the backend made — it falls out of
 * Mastra's `recall`, which takes the last `perPage` messages and reverses them
 * — but it is also what a chat client wants: open a thread and see the end of
 * it, then walk backwards.
 *
 * ## Why this is a plain query and not `useInfiniteQuery`
 *
 * The rendered list belongs to `useChat`, not to React Query: live turns append
 * to it as they stream. An infinite query would hold a second copy of the same
 * conversation and the two would have to be reconciled on every turn. So React
 * Query owns *fetching and caching* one page at a time, and the pages are
 * spliced into `useChat`'s `messages`, which stays the single rendered list.
 */

/**
 * Exported because the page size is part of the *query key*, so anything
 * writing into this cache — `ChatSession` primes it after a first turn — must
 * use the same number or it writes a key nothing reads.
 */
export const HISTORY_PER_PAGE = 30

/** The wire already speaks AI SDK v6 UI messages, so this is a re-type, not a mapping. */
function toUIMessages(data: unknown): {
  messages: ItineraUIMessage[]
  hasMore: boolean
  page: number
} {
  const parsed = ThreadMessagesResponseSchema.parse(data)

  return {
    // The cast is the deliberate consequence of `parts: z.array(z.unknown())`.
    // The backend produces these through `toAISdkMessages(…, { version: 'v6' })`
    // — the very format this client consumes — so the runtime shape is right by
    // construction. Narrowing the parts in the schema instead would silently
    // *strip* any part type the schema had not been taught about, which is the
    // failure the permissive schema exists to avoid. Parts are narrowed where
    // they are rendered, by `type`, with an unknown type rendering nothing.
    messages: parsed.messages as unknown as ItineraUIMessage[],
    hasMore: parsed.hasMore,
    page: parsed.page,
  }
}

/**
 * Page 0 — the newest page — for a thread that is being opened, with any
 * suspended approval patched back into it.
 *
 * `enabled` guards the key rather than the request: `apiRoutes` segments throw
 * on an absent value by design, so a query keyed on `undefined` would fail
 * loudly instead of quietly fetching `/agent/threads/undefined/messages`.
 *
 * ## Why the approval is folded in here rather than read separately
 *
 * Both answers have to be complete *before* the session mounts, because
 * `useChat` reads its `messages` option once at construction. Returning one
 * `isPending` that covers both is what keeps `ChatPage`'s gate a single
 * condition, and it means no screen can accidentally render a transcript whose
 * approval has not been restored yet — which would show a suspended run as an
 * unanswered tool call and offer the user nothing to press.
 */
export function useThreadHistory(threadId: string | undefined) {
  const history = useQuery({
    queryKey: apiRoutes.agent.threadMessages(threadId ?? "", {
      page: 0,
      perPage: HISTORY_PER_PAGE,
    }),
    enabled: Boolean(threadId),
    select: toUIMessages,
    // A transcript is immutable except at its end, and its end arrives through
    // the stream rather than through a refetch. Refetching page 0 while the
    // user reads would also fight `useChat`'s copy of the same messages.
    staleTime: Infinity,
  })

  const approval = usePendingApproval(threadId)
  const selection = usePendingSelection(threadId)

  return {
    /**
     * Already scoped to "there is a thread to load": a disabled query reports
     * `isPending` forever, since it has never fetched and never will.
     */
    isPending:
      Boolean(threadId) &&
      (history.isPending || approval.isPending || selection.isPending),
    /**
     * Both patches applied, and they cannot collide: a run pauses on an approval
     * **or** on a selection, never both, and the two endpoints report each
     * other's case as `null`. Composed rather than merged into one pass because
     * each is the inverse of a different problem — an approval's tool part
     * survives a reload and needs *correcting*, a selection's data part does not
     * survive and needs *recreating*.
     */
    messages: withPendingSelection(
      withPendingApproval(history.data?.messages ?? [], approval.data),
      selection.data
    ),
    hasMore: history.data?.hasMore ?? false,
  }
}

/**
 * Fetches one older page on demand.
 *
 * Imperative rather than declarative because "load older" is an *event* — the
 * user reaching the top of the transcript — and the result is prepended into
 * `useChat`'s list rather than rendered from a query.
 */
export function useLoadOlderMessages(threadId: string | undefined) {
  const queryClient = useQueryClient()

  return useCallback(
    async (page: number) => {
      if (!threadId) return { messages: [], hasMore: false, page }

      const data = await queryClient.fetchQuery({
        queryKey: apiRoutes.agent.threadMessages(threadId, {
          page,
          perPage: HISTORY_PER_PAGE,
        }),
        staleTime: Infinity,
      })

      return toUIMessages(data)
    },
    [queryClient, threadId]
  )
}
