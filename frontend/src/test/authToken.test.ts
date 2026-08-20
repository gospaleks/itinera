import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  subscribeToAccessToken,
} from "@/lib/authToken"

/**
 * The token holder — the module the whole session rests on.
 *
 * Two properties are worth locking down, and only one of them is obvious.
 *
 * The obvious one is that the value round-trips and never leaves memory. The
 * quieter one is that **setting the same value notifies nobody**
 * (`authToken.ts:30`): `AuthProvider` mirrors this into React state through
 * `useSyncExternalStore`, and a notification per write — rather than per
 * *change* — would re-render the whole authenticated tree every time a refresh
 * happened to return an identical token.
 *
 * There is no assertion here that storage is untouched, because there is
 * nothing to assert: the module has no branch that could write to one. The
 * guarantee is structural, and stating it in prose is the honest version.
 */
describe("authToken", () => {
  beforeEach(() => {
    clearAccessToken()
  })

  it("starts empty", () => {
    expect(getAccessToken()).toBeNull()
  })

  it("round-trips a token", () => {
    setAccessToken("jwt-1")
    expect(getAccessToken()).toBe("jwt-1")
  })

  it("clears back to null", () => {
    setAccessToken("jwt-1")
    clearAccessToken()
    expect(getAccessToken()).toBeNull()
  })

  it("notifies subscribers on a change", () => {
    const listener = vi.fn()
    subscribeToAccessToken(listener)

    setAccessToken("jwt-1")
    expect(listener).toHaveBeenCalledTimes(1)

    setAccessToken("jwt-2")
    expect(listener).toHaveBeenCalledTimes(2)

    clearAccessToken()
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it("does not notify when the value is unchanged", () => {
    setAccessToken("jwt-1")

    const listener = vi.fn()
    subscribeToAccessToken(listener)

    setAccessToken("jwt-1")
    expect(listener).not.toHaveBeenCalled()
  })

  it("stops notifying after unsubscribe", () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToAccessToken(listener)

    unsubscribe()
    setAccessToken("jwt-1")

    expect(listener).not.toHaveBeenCalled()
  })
})
