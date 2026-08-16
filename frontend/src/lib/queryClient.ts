import { QueryClient, type QueryFunction } from "@tanstack/react-query"

import type { RouteKey } from "@/config/apiRoutes"
import { resolveQueryKey } from "@/lib/apiPath"
import { api } from "@/lib/axios"
import { ApiError, toApiError } from "@/lib/errors"

/**
 * The query client, its default query function, and the global error type.
 *
 * ## A query key is a path
 *
 * Keys come from `@/config/apiRoutes` as segment arrays, and the default query
 * function turns them back into a URL. So a query needs no `queryFn`:
 *
 * ```ts
 * useQuery({ queryKey: apiRoutes.trips.detail(id) })   // GET /trips/<id>
 * ```
 *
 * Plan 04 §145 proposed `['/trips/:id']` with the path pre-joined into the
 * first element. That cannot work twice over: `:id` is a literal that matches
 * nothing, and — the quieter problem — React Query matches keys by *array*
 * prefix, so `['/trips']` is not a prefix of `['/trips/abc']`. Every
 * `invalidateQueries({ queryKey: ['/trips'] })` would have silently refreshed
 * the list and left every detail query stale, which is exactly the bug that
 * takes a day to find. Segments fix it structurally.
 */

declare module "@tanstack/react-query" {
  interface Register {
    /**
     * Types `error` as `ApiError` in every `useQuery` and `useMutation`, so a
     * component can branch on `error.code` with no per-call generic and no
     * cast. Only `defaultError` is augmented: constraining `queryKey` globally
     * would also bind devtools and any ad-hoc key, for a law the `apiRoutes`
     * registry already enforces at the call site.
     */
    defaultError: ApiError
  }
}

const defaultQueryFn: QueryFunction<unknown> = async ({ queryKey, signal }) => {
  const { path, params } = resolveQueryKey(queryKey as RouteKey)

  // `signal` comes from React Query, so unmounting a component or superseding a
  // query actually aborts the request instead of leaving it to complete unread.
  const { data } = await api.get(path, { params, signal })

  return data
}

/**
 * Returns the raw body, unparsed.
 *
 * Plan 04 D5 has the client validate only high-value responses — auth payloads,
 * trips, preferences — and stay pragmatic elsewhere. Parsing here would force a
 * schema on every endpoint including the ones D5 deliberately exempts, so
 * validation belongs in the feature hook that owns the schema.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: defaultQueryFn,

      // Long enough to stop a remount from refetching immediately, short enough
      // that data a user returns to is not visibly stale.
      staleTime: 30_000,

      // Off deliberately. Every route is rate limited, and the agent routes are
      // metered against a free model tier; a tab left open in the background
      // should not spend that budget on regaining focus.
      refetchOnWindowFocus: false,

      retry: (failureCount, error) => {
        const apiError = toApiError(error)

        // Only a request that never got an answer is worth repeating. A 4xx is
        // a considered response and will not change; a 429 has a Retry-After
        // the UI should honour rather than a backoff to guess at; and a 503
        // MODEL_UNAVAILABLE is a true statement about the provider's quota —
        // retrying it spends more of the very quota that produced it.
        if (apiError.status !== 0) return false
        if (apiError.code === "CANCELED") return false

        return failureCount < 2
      },
    },
  },
})
