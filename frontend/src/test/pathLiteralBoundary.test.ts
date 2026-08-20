import { describe, expect, it } from "vitest"

import { apiRoutes } from "@/config/apiRoutes"
import { appRoutes } from "@/config/appRoutes"
import { appSources, stripComments } from "./sources"

/**
 * Conventions §5.1 — no path literal outside `src/config/` — made mechanical.
 *
 * A `"/trips"` or a `<Link to="/login">` written at a call site is a path nobody
 * can enumerate: when it changes the compiler is silent and the break surfaces
 * in whichever screen held the stale copy. Prose has carried that rule since
 * stage 1; this is the check.
 *
 * ## The pattern is derived from the registries, not restated
 *
 * A hand-written list of prefixes would be a third copy of the routing table and
 * would go stale exactly when it mattered — the day a feature is added. Instead:
 *
 * - the API segments are `Object.keys(apiRoutes)`, which *are* the first path
 *   component of every entry in each group (`auth`, `users`, `agent`, `trips`);
 * - the app segments come from `appRoutes`' string values.
 *
 * So a new route is covered by this scan the moment it is registered, with no
 * edit here.
 *
 * Comments are stripped first, and that is load-bearing rather than tidy: half a
 * dozen files in this project *discuss* these paths — `apiPath.ts` explains why
 * `"/agent/threads"` keeps its slashes, `vite.config.ts` explains the `/api/v1`
 * proxy — and every one of them would otherwise be a false positive.
 */

const segments = [
  ...new Set([
    ...Object.keys(apiRoutes),
    // `flatMap` rather than `filter` + `map`: `appRoutes` values are a union of
    // string literals and builder functions, and a type predicate narrowing that
    // union to `string` is not assignable to its own parameter.
    ...Object.values(appRoutes).flatMap((route) =>
      typeof route === "string" ? [route.slice(1)] : []
    ),
  ]),
].sort()

/** A quoted or backticked string starting with one of the known segments. */
const PATH_LITERAL = new RegExp(`["'\`]/(?:${segments.join("|")})\\b`, "g")

describe("path literal boundary", () => {
  it("derives its pattern from both registries", () => {
    // Guards the guard: if `apiRoutes` were reshaped so its keys stopped being
    // path segments, the scan above would quietly stop looking for anything.
    expect(segments).toContain("auth")
    expect(segments).toContain("trips")
    expect(segments).toContain("login")
    expect(segments.length).toBeGreaterThanOrEqual(8)
  })

  it("finds no API path or app route literal outside src/config/", () => {
    const offenders = appSources()
      .filter(([path]) => !path.startsWith("/src/config/"))
      .flatMap(([path, source]) => {
        const matches = stripComments(source).match(PATH_LITERAL) ?? []
        return matches.map((match) => `${path} → ${match}`)
      })

    expect(offenders).toEqual([])
  })
})
