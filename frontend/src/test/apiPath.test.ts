import { describe, expect, it } from "vitest"

import { apiRoutes, type RouteKey } from "@/config/apiRoutes"
import { resolveQueryKey, toPath } from "@/lib/apiPath"

/**
 * The query-key law, exercised on the real registry rather than on invented
 * keys — because the claim worth defending is that *these* entries resolve to
 * the paths the backend serves, not that the function is internally consistent.
 *
 * The asymmetry between the first segment and the rest is the whole design
 * (`apiPath.ts:13-18`): the prefix keeps its slashes because it is a path, and
 * every later segment is encoded because it is a value. Both halves are asserted
 * here, and so are the three ways a key can be wrong — the last of which,
 * `undefined`, is the one that would otherwise fetch `/trips/undefined` and
 * cache whatever came back.
 */
describe("resolveQueryKey", () => {
  it("keeps the prefix's slashes and adds nothing", () => {
    expect(resolveQueryKey(apiRoutes.users.preferences())).toEqual({
      path: "/users/me/preferences",
    })
  })

  it("joins later segments onto the prefix", () => {
    expect(resolveQueryKey(apiRoutes.trips.detail("abc"))).toEqual({
      path: "/trips/abc",
    })
  })

  it("encodes a later segment, so an id cannot escape into a path", () => {
    const { path } = resolveQueryKey(apiRoutes.trips.detail("a/../b"))

    expect(path).toBe("/trips/a%2F..%2Fb")
    expect(path.split("/")).toHaveLength(3)
  })

  it("takes a trailing object as query parameters, not as a segment", () => {
    expect(
      resolveQueryKey(apiRoutes.agent.threadMessages("t1", { page: 0 }))
    ).toEqual({
      path: "/agent/threads/t1/messages",
      params: { page: 0 },
    })
  })

  it("omits params entirely when the key carries none", () => {
    expect(resolveQueryKey(apiRoutes.agent.threadMessages("t1"))).toEqual({
      path: "/agent/threads/t1/messages",
    })
  })

  it("accepts a numeric segment", () => {
    expect(resolveQueryKey(["/trips", 7])).toEqual({ path: "/trips/7" })
  })

  it("rejects an empty key", () => {
    expect(() => resolveQueryKey([])).toThrow(/at least one segment/)
  })

  it("rejects a non-string prefix", () => {
    expect(() => resolveQueryKey([1, "x"] as unknown as RouteKey)).toThrow(
      /must be a string path/
    )
  })

  it("rejects query parameters in a non-final position", () => {
    expect(() => resolveQueryKey(["/trips", { page: 1 }, "x"])).toThrow(
      /must be the last segment/
    )
  })

  it("rejects an absent segment and names the fix", () => {
    // The single most valuable throw in this module: without it the request
    // becomes GET /trips/undefined, succeeds or 404s, and caches the answer
    // under a key that looks legitimate.
    expect(() =>
      resolveQueryKey(apiRoutes.trips.detail(undefined as unknown as string))
    ).toThrow(/enabled/)
  })
})

describe("toPath", () => {
  it("returns the path a mutation posts to", () => {
    expect(toPath(apiRoutes.auth.refresh())).toBe("/auth/refresh")
    expect(toPath(apiRoutes.agent.thread("t1"))).toBe("/agent/threads/t1")
  })

  it("drops query parameters, which a mutation passes to axios instead", () => {
    expect(toPath(apiRoutes.agent.threadMessages("t1", { page: 2 }))).toBe(
      "/agent/threads/t1/messages"
    )
  })
})
