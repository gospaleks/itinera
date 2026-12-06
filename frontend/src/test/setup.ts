// FIRST, and it must stay first. Installing the axios adapter has to happen
// before any module under `src/` creates a client, or that client captures the
// real one — silently. The reasoning is in the file itself.
import "./httpStub"

import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

import { clearAccessToken } from "@/lib/authToken"
import { queryClient } from "@/lib/queryClient"
import { resetHttpStub } from "./httpStub"

/**
 * What every spec in this suite can assume, and nothing more.
 *
 * Three seams, all installed globally so no spec can reach the network or an
 * unimplemented browser API by accident:
 *
 * 1. Testing Library's matchers.
 * 2. `window.matchMedia`, which jsdom does not implement and which
 *    `ThemeProvider` calls during render (`ThemeProvider.tsx:35`, `:130`,
 *    `:243`). Without it the very first render throws.
 * 3. The axios adapter, in `./httpStub`.
 *
 * `ResizeObserver` and `IntersectionObserver` are deliberately **not** stubbed.
 * Their only users are `TripMap` and the chat scroller, neither of which this
 * suite mounts; adding them now would be scaffolding for a spec that does not
 * exist, and the day one does, its failure will say exactly which one it needs.
 */

/**
 * A `MediaQueryList` that matches nothing and can be subscribed to.
 *
 * Always assigned rather than assigned-if-absent: jsdom's own coverage of this
 * API has varied by version, and a partial implementation whose
 * `addEventListener` is missing fails inside an effect rather than at the call,
 * which is a much worse thing to debug than a stub that is simply always there.
 *
 * `matches: false` means specs see the light theme and the desktop breakpoint.
 * That is the deliberate default; a spec needing the other side overrides this.
 */
window.matchMedia = (query: string): MediaQueryList => ({
  matches: false,
  media: query,
  onchange: null,

  // No-ops rather than a real listener registry: `matches` never changes here,
  // so nothing could ever be dispatched and a registry would only be a store
  // nothing reads. The subscription APIs exist because `ThemeProvider` and
  // `use-mobile` call them, and an absent method throws inside an effect —
  // which is a far worse thing to debug than a stub that answers nothing.
  addEventListener: (): void => {},
  removeEventListener: (): void => {},
  dispatchEvent: (): boolean => false,

  // Deprecated, still called by some libraries.
  addListener: (): void => {},
  removeListener: (): void => {},
})

afterEach(() => {
  cleanup()
  resetHttpStub()

  // Both are module singletons and outlive a single spec. The token is the more
  // dangerous of the two: leaving one set makes the *next* spec's boot look
  // authenticated for reasons nothing in it explains.
  clearAccessToken()
  queryClient.clear()

  // The session hint decides whether the boot gate holds at all
  // (`sessionHint.ts`), so a hint left by one spec would change which screen
  // the next one boots into. Specs that want one set it themselves.
  window.localStorage.clear()
})
