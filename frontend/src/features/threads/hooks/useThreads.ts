import { useQuery } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import {
  ThreadListResponseSchema,
  type Thread,
} from "@/features/chat/api/schemas"

/**
 * Every conversation the caller owns, most recently active first.
 *
 * Unpaginated by contract — a user's conversations do not grow the way one
 * conversation's messages do (`04-api-contract.md` §6.3) — so there is no page
 * parameter and no infinite query.
 *
 * No `queryFn`: the key *is* the path, and the default query function resolves
 * it (conventions §9.1). `select` runs the schema, so every consumer gets the
 * parsed array rather than the envelope.
 *
 * `staleTime: 0` overrides the client default of 30 s, and it is not a
 * micro-optimisation in reverse. A thread's title is written **after** the turn
 * that created it returns — the backend fires `ensureTitle` unawaited — so the
 * list is refetched a second or two later specifically to pick that title up.
 * A 30 s stale window would swallow that refetch and leave every new
 * conversation reading "New conversation" until something else invalidated it.
 */
export function useThreads() {
  return useQuery({
    queryKey: apiRoutes.agent.threads(),
    select: (data): Thread[] => ThreadListResponseSchema.parse(data).threads,
    staleTime: 0,
  })
}
