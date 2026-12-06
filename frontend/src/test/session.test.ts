import { afterEach, describe, expect, it, vi } from "vitest"

import { apiRoutes } from "@/config/apiRoutes"
import { toPath } from "@/lib/apiPath"
import { getAccessToken, setAccessToken } from "@/lib/authToken"
import { refreshAccessToken, setSessionExpiredHandler } from "@/lib/session"
import { stubRequest } from "./httpStub"

/**
 * A refresh speaks only for the session it set out to renew.
 *
 * Since a visitor with no session hint gets the sign-in screen while the boot
 * refresh is still open (`sessionHint.ts`), the two can overlap for as long as a
 * cold API takes to start — ~25 s (ADR-0009). The refresh then answers about a
 * session that has already been replaced. If that answer were applied, the
 * visitor would sign in and be signed straight back out by a 401 for a cookie
 * that never existed, with a "your session ended" toast to go with it.
 *
 * Each case holds the refresh open, changes the token underneath it, and only
 * then lets it answer. The first case is the control: with nothing changed, a
 * failed refresh must still end the session, or the guard would be passing by
 * never ending anything.
 */

const REFRESH = toPath(apiRoutes.auth.refresh())

const REJECTED = {
  status: 401,
  data: {
    statusCode: 401,
    code: "INVALID_REFRESH_TOKEN",
    message: "Invalid refresh token.",
  },
}

function heldRefresh(reply: { status: number; data: unknown }) {
  let release: () => void = () => {}
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })

  stubRequest("POST", REFRESH, async () => {
    await opened
    return reply
  })

  return release
}

describe("refreshAccessToken", () => {
  afterEach(() => {
    setSessionExpiredHandler(null)
  })

  it("ends the session when the refresh it started fails", async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)
    setAccessToken("old-access-token")

    const release = heldRefresh(REJECTED)
    const refresh = refreshAccessToken()
    release()

    await expect(refresh).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    })
    expect(getAccessToken()).toBeNull()
    expect(expired).toHaveBeenCalledTimes(1)
  })

  it("does not sign out a session that started while it was open", async () => {
    const expired = vi.fn()
    setSessionExpiredHandler(expired)

    const release = heldRefresh(REJECTED)
    const refresh = refreshAccessToken()

    // The visitor signs in while the boot refresh waits on a cold API.
    setAccessToken("signed-in-meanwhile")
    release()

    await expect(refresh).rejects.toMatchObject({
      code: "INVALID_REFRESH_TOKEN",
    })
    expect(getAccessToken()).toBe("signed-in-meanwhile")
    expect(expired).not.toHaveBeenCalled()
  })

  it("does not sign back in a visitor who signed out while it was open", async () => {
    setAccessToken("old-access-token")

    const release = heldRefresh({
      status: 200,
      data: { accessToken: "late-access-token", expiresIn: 900 },
    })
    const refresh = refreshAccessToken()

    setAccessToken(null)
    release()

    await refresh
    expect(getAccessToken()).toBeNull()
  })
})
