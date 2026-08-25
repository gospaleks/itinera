/**
 * Every API path the application knows, grouped by feature.
 *
 * **No path literal may appear anywhere else.** A string like `"/trips"` written
 * at a call site is a path nobody can enumerate: when an endpoint moves, the
 * compiler says nothing and the failure shows up at runtime in whichever screen
 * happened to hold the stale copy. One registry makes the whole surface
 * greppable and gives a rename exactly one edit site.
 *
 * ## Why every entry is a function returning an array
 *
 * These arrays are **both** the URL and the TanStack Query key. That is not a
 * coincidence — it is the point. Because a key is the path, prefix invalidation
 * falls out for free:
 *
 * ```ts
 * useQuery({ queryKey: apiRoutes.trips.detail(id) })   // GET /trips/<id>
 * queryClient.invalidateQueries({ queryKey: apiRoutes.trips.all() })
 * //   ^ matches ['/trips'] AND ['/trips', <id>], because React Query matches
 * //     keys by array prefix. This is the reason the segments are not
 * //     pre-joined into one "/trips/<id>" string: '/trips' is not a prefix of
 * //     '/trips/abc' to anything except a human reading it.
 * ```
 *
 * Entries that take no parameter are still functions, so that no call site has
 * to remember which entries are values and which are builders.
 *
 * `toPath()` in `@/lib/apiPath` turns one of these into the URL string that
 * mutations need. Queries pass the array straight to `queryKey` and the default
 * query function does the conversion.
 */

/** Query-string parameters. `undefined` values are dropped by axios. */
export type QueryParams = Record<string, string | number | boolean | undefined>

/**
 * A path expressed as segments.
 *
 * The first element is a literal prefix and keeps its slashes; every later
 * string or number is a single path component and is URL-encoded. A trailing
 * plain object is the query string. See `resolveQueryKey` in `@/lib/apiPath`.
 */
export type RouteKey = readonly (string | number | QueryParams)[]

/**
 * Paging for the one paginated endpoint in the API (`CLAUDE.md` §4.7.7).
 *
 * Extends `QueryParams` rather than standing alone so it inherits the index
 * signature; a plain interface has none and is therefore not assignable to a
 * `Record`, which is the kind of mismatch that only surfaces at the call site.
 */
export interface PageParams extends QueryParams {
  page?: number
  perPage?: number
}

export const apiRoutes = {
  auth: {
    register: (): RouteKey => ["/auth/register"],
    login: (): RouteKey => ["/auth/login"],
    refresh: (): RouteKey => ["/auth/refresh"],
    logout: (): RouteKey => ["/auth/logout"],
    logoutAll: (): RouteKey => ["/auth/logout-all"],
    verifyEmail: (): RouteKey => ["/auth/verify-email"],
    resendVerification: (): RouteKey => ["/auth/resend-verification"],
    forgotPassword: (): RouteKey => ["/auth/forgot-password"],
    resetPassword: (): RouteKey => ["/auth/reset-password"],
    changePassword: (): RouteKey => ["/auth/change-password"],
  },

  users: {
    me: (): RouteKey => ["/users/me"],
    preferences: (): RouteKey => ["/users/me/preferences"],
  },

  agent: {
    status: (): RouteKey => ["/agent/status"],
    chat: (): RouteKey => ["/agent/chat"],
    chatApproval: (): RouteKey => ["/agent/chat/approval"],
    /**
     * Answers a tool that paused for the traveller to choose.
     *
     * Its own route rather than a mode of the approval one, because the two
     * express different decisions: an approval answers *may I commit this?* with
     * a boolean, a selection answers *which of these?* with an option id. The
     * server keeps them apart on the run itself, so folding them together here
     * would mean re-deriving that distinction from the request body.
     */
    chatResume: (): RouteKey => ["/agent/chat/resume"],
    threads: (): RouteKey => ["/agent/threads"],
    thread: (id: string): RouteKey => ["/agent/threads", id],
    threadMessages: (id: string, params?: PageParams): RouteKey =>
      params
        ? ["/agent/threads", id, "messages", params]
        : ["/agent/threads", id, "messages"],
    pendingApproval: (id: string): RouteKey => [
      "/agent/threads",
      id,
      "pending-approval",
    ],
    /**
     * The options a reloaded page has no other way to recover.
     *
     * The suspend part reaches the client once and no `data-*` part survives a
     * history read, while the tool call itself stays at `input-available` — so
     * without this a refreshed conversation shows a call that never finishes.
     */
    pendingSelection: (id: string): RouteKey => [
      "/agent/threads",
      id,
      "pending-selection",
    ],
  },

  trips: {
    all: (): RouteKey => ["/trips"],
    detail: (id: string): RouteKey => ["/trips", id],
  },

  bookings: {
    all: (): RouteKey => ["/bookings"],
    /**
     * One booking in full.
     *
     * Registered but unused: the list row carries everything a reader needs, and
     * the rest of the stored snapshot — coordinates, highlights — is not a
     * screen's worth. It is here because the endpoint exists and the registry is
     * the catalogue of what the API offers, not of what this client happens to
     * call today.
     */
    detail: (id: string): RouteKey => ["/bookings", id],
  },
} as const
