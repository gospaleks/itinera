import { describe, expect, it } from "vitest"

import { appSources, stripComments } from "./sources"

/**
 * Conventions §5 — `import.meta.env` has exactly one reader — made mechanical.
 *
 * The frontend twin of the backend's `process-env-boundary.spec.ts`, and for the
 * identical reason: the risk is a *new* file reading configuration inline, which
 * no behavioural test can see because it only proves the paths it happens to
 * execute. `CLAUDE.md` §4.8.12 named this as the check stage 6 owes.
 *
 * ## The carve-out, which is not a loophole
 *
 * The scan looks for `import.meta.env.VITE_`, not for `import.meta.env`, because
 * **`DEV`, `PROD` and `MODE` are build-mode constants rather than
 * configuration**, and routing them through `src/config/env.ts` would break the
 * one guarantee they exist for.
 *
 * `ChatSession.tsx` guards its scripted-transport branch with
 * `import.meta.env.DEV`. Vite substitutes a literal `false` there in a
 * production build, which is what lets Rollup drop the branch and tree-shake
 * `scriptedTransport.ts` and its fixtures out of the bundle entirely (§4.8.46).
 * Behind a re-exported module constant, that elimination would stop being a
 * substituted literal and start depending on cross-module constant propagation
 * — a weaker guarantee, for a rule that was never about build mode.
 *
 * So the boundary is about values that *configure* the application. Those are
 * `VITE_`-prefixed by construction, since nothing else reaches the browser.
 */
describe("import.meta.env boundary", () => {
  it("reads VITE_ variables only inside src/config/env.ts", () => {
    const offenders = appSources()
      .filter(([path]) => path !== "/src/config/env.ts")
      .filter(([, source]) =>
        /import\.meta\.env\.VITE_/.test(stripComments(source))
      )
      .map(([path]) => path)

    expect(offenders).toEqual([])
  })

  it("permits the build-mode constants, and they are still only where expected", () => {
    // Not a second boundary — a record of where the carve-out is spent. If this
    // list grows, the growth should be a decision rather than a discovery.
    const readers = appSources()
      .filter(([, source]) =>
        /import\.meta\.env\.(DEV|PROD|MODE)\b/.test(stripComments(source))
      )
      .map(([path]) => path)
      .sort()

    expect(readers).toEqual(["/src/features/chat/components/ChatSession.tsx"])
  })
})
