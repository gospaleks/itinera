import type { QueryParams, RouteKey } from "@/config/apiRoutes"

/**
 * Turns a segment array from `apiRoutes` into a URL path and query parameters.
 *
 * This lives in its own leaf module rather than in `queryClient.ts`, where the
 * plan first put it, because `session.ts` needs `toPath` for the refresh call
 * and `queryClient.ts` imports `axios.ts`, which imports `session.ts`. Putting
 * it there would close the loop `session → queryClient → axios → session`.
 * A leaf module that imports nothing but types cannot participate in a cycle.
 */

/**
 * The first segment is a literal prefix and keeps its slashes; every later
 * string or number is one path component and is encoded. This asymmetry is
 * deliberate — `"/agent/threads"` must stay a path, while an id that somehow
 * contains a slash must not be able to escape into one.
 */
function resolveSegments(key: RouteKey): {
  path: string
  params?: QueryParams
} {
  if (key.length === 0) {
    throw new Error("A route key must have at least one segment.")
  }

  const [prefix, ...rest] = key

  if (typeof prefix !== "string") {
    throw new Error(
      `The first segment of a route key must be a string path, got ${typeof prefix}.`
    )
  }

  let params: QueryParams | undefined
  const segments: string[] = []

  rest.forEach((segment, index) => {
    if (typeof segment === "string" || typeof segment === "number") {
      segments.push(encodeURIComponent(String(segment)))
      return
    }

    // A plain object is the query string, and only in final position — anywhere
    // else it would silently disappear from the URL while still changing the
    // cache key, giving two different keys that fetch the same thing.
    if (segment !== null && typeof segment === "object") {
      if (index !== rest.length - 1) {
        throw new Error(
          `Query parameters must be the last segment of a route key (${prefix}).`
        )
      }
      params = segment
      return
    }

    // Almost always a value that has not loaded yet. Failing loudly here beats
    // requesting "/trips/undefined" and caching whatever comes back — the fix
    // is `enabled: Boolean(id)` on the query, not a nullable segment.
    throw new Error(
      `Route key segment ${index + 1} of "${prefix}" is ${String(segment)}. ` +
        "Guard the query with `enabled` instead of passing an absent value."
    )
  })

  const path = segments.length > 0 ? `${prefix}/${segments.join("/")}` : prefix

  return params ? { path, params } : { path }
}

export { resolveSegments as resolveQueryKey }

/**
 * The URL string for a route key, for mutations — queries pass the key itself
 * and let the default query function resolve it.
 *
 * Query parameters are not rendered here; a mutation that needs them passes
 * them to axios as `params`, which is where a request body already lives.
 */
export function toPath(key: RouteKey): string {
  return resolveSegments(key).path
}
