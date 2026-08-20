import { StrictMode } from "react"
import { render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { App } from "@/app/App"
import { apiRoutes } from "@/config/apiRoutes"
import { appRoutes } from "@/config/appRoutes"
import { toPath } from "@/lib/apiPath"
import { requestLog, stubRequest } from "./httpStub"

/**
 * The application boots.
 *
 * This is the one spec that renders the whole tree, and it is deliberately
 * shallow in what it asserts and broad in what it executes. What it *runs* is
 * the point: provider nesting, the boot refresh, the redirect law and a lazy
 * route chunk all have to work for a single `findByRole` to succeed, and every
 * one of them has broken silently at some point in this project.
 *
 * ## Why `StrictMode`
 *
 * `main.tsx` renders under it, so a spec without it tests a tree the browser
 * never sees. It also makes the second assertion possible: React 19
 * double-invokes the mount effect, so `AuthProvider` calls
 * `refreshAccessToken()` twice — and **exactly one HTTP request** must leave,
 * because `session.ts` is single-flight. That is not a nicety. `POST
 * /auth/refresh` rotates the cookie and the backend treats a replay as theft,
 * revoking the whole token family (§4.8.14, §4.8.29), so a second request here
 * would end the session it was trying to restore.
 *
 * ## Why the second case exists
 *
 * A signed-out boot alone cannot prove the boot gate, because a tree with no
 * gate at all would pass it. The gate's purpose is the *signed-in* reload: with
 * children rendered before the refresh settles, `ProtectedRoute` evaluates
 * against a token that has not arrived and bounces to `/login` — which reads as
 * a broken session rather than a race (§4.8.30). Only the second case can fail
 * when the gate is removed.
 */

/**
 * Testing Library's default `findBy` budget is one second, and every screen
 * here arrives behind a dynamic `import()` — the router splits at the route, so
 * the first render of any page waits for a chunk to be transformed and
 * evaluated. On a cold run that regularly exceeds a second, and the failure
 * looks like a missing element rather than a slow one. Observed here: the same
 * assertion timed out on one run and passed in 995 ms on the next, with nothing
 * changed. The backend keeps a 30 s Jest timeout for the same family of reason
 * (`CLAUDE.md` §4.3).
 */
const LAZY_CHUNK = { timeout: 10_000 }

const REFRESH = toPath(apiRoutes.auth.refresh())
const ME = toPath(apiRoutes.users.me())
const THREADS = toPath(apiRoutes.agent.threads())

const USER = {
  id: "0198f2c1-0000-7000-8000-000000000001",
  email: "traveller@example.com",
  displayName: "Traveller",
  avatarUrl: null,
  emailVerified: true,
  createdAt: "2026-08-01T10:00:00.000Z",
  lastLoginAt: "2026-08-20T10:00:00.000Z",
}

function refreshCallCount(): number {
  return requestLog().filter(
    (entry) => entry.method === "POST" && entry.url === REFRESH
  ).length
}

/**
 * The router is a module-level `createBrowserRouter`, so **every spec in this
 * file shares one instance and one history**. That is not worked around, for
 * two reasons: a per-spec router would be a different tree from the one
 * `main.tsx` renders, and `window.history.pushState` does not reset it — the URL
 * moves while the router's own `state.location` does not, which makes a location
 * assertion silently compare against a page nothing navigated to. (Tried, and
 * it fails exactly that way.)
 *
 * So the specs below run in order and each starts where the previous one
 * finished. Each is written to be independent of that: the guards redirect from
 * anywhere, which is the property being tested in the first place.
 */
describe("App", () => {
  it("boots a signed-out visitor to the sign-in screen", async () => {
    stubRequest("POST", REFRESH, {
      status: 401,
      data: {
        statusCode: 401,
        code: "INVALID_REFRESH_TOKEN",
        message: "Invalid refresh token.",
      },
    })

    render(
      <StrictMode>
        <App />
      </StrictMode>
    )

    expect(
      await screen.findByRole("heading", { name: "Sign in" }, LAZY_CHUNK)
    ).toBeVisible()

    // The gate held: nothing rendered before the refresh settled, so the
    // request was genuinely made rather than the screen being reached by
    // default. This is also the check that the adapter stub was installed at
    // all — a bypassed stub leaves this log empty.
    expect(refreshCallCount()).toBe(1)

    // No session, so nothing asked who the user is.
    expect(requestLog().some((entry) => entry.url === ME)).toBe(false)

    expect(window.location.pathname).toBe(appRoutes.login)
  })

  it("renders nothing but the boot gate while the refresh is open", async () => {
    // A deferred reply, so the in-flight window is a fact rather than a race.
    // Without it this assertion would be testing how fast the stub answers.
    let release: () => void = () => {}
    const opened = new Promise<void>((resolve) => {
      release = resolve
    })

    stubRequest("POST", REFRESH, async () => {
      await opened
      return {
        status: 200,
        data: { accessToken: "access-token", expiresIn: 900 },
      }
    })
    stubRequest("GET", ME, { status: 200, data: USER })
    stubRequest("GET", THREADS, { status: 200, data: { threads: [] } })

    render(
      <StrictMode>
        <App />
      </StrictMode>
    )

    // This is the gate, and it is the assertion the previous case cannot make.
    // Remove `if (!bootstrapped)` from `AuthProvider` and children render
    // against a token that has not arrived: `ProtectedRoute` sends a signed-in
    // reload to `/login`, `GuestRoute` sends it back a moment later, and the
    // user sees the sign-in screen flash past on every reload (§4.8.30). The
    // end state is the same either way, so only an assertion taken *during* the
    // refresh can tell the two trees apart.
    expect(
      await screen.findByRole("status", { name: "Restoring your session" })
    ).toBeVisible()
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull()

    release()

    expect(
      await screen.findByLabelText("Message", {}, LAZY_CHUNK)
    ).toBeVisible()
  })

  it("restores a session on reload instead of bouncing to sign-in", async () => {
    stubRequest("POST", REFRESH, {
      status: 200,
      data: { accessToken: "access-token", expiresIn: 900 },
    })
    stubRequest("GET", ME, { status: 200, data: USER })
    stubRequest("GET", THREADS, { status: 200, data: { threads: [] } })

    render(
      <StrictMode>
        <App />
      </StrictMode>
    )

    // "/" redirects to the chat route, which is behind `ProtectedRoute` and is
    // a lazy chunk — so reaching the composer means the token arrived before
    // the guard ran, the chunk resolved, and the shell mounted.
    expect(
      await screen.findByLabelText("Message", {}, LAZY_CHUNK)
    ).toBeVisible()

    await waitFor(() => expect(window.location.pathname).toBe(appRoutes.chat))

    expect(refreshCallCount()).toBe(1)
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull()
  })

  it("starts the sidebar collapsed when the cookie says so", async () => {
    // The registry's `SidebarProvider` *writes* `sidebar_state` and never reads
    // it: it is a Next.js component, where the server reads the cookie and
    // passes `defaultOpen`. In this SPA there is no server, so without
    // `AppShell` reading it the sidebar springs open on every reload whatever
    // the user chose — a defect with no visible symptom except the one the user
    // notices every single time.
    //
    // jsdom applies no CSS, so nothing here can assert the 48 px rail. What it
    // can assert is the state the rail is drawn from, which is the half that
    // was actually missing.
    document.cookie = "sidebar_state=false; path=/"

    stubRequest("POST", REFRESH, {
      status: 200,
      data: { accessToken: "access-token", expiresIn: 900 },
    })
    stubRequest("GET", ME, { status: 200, data: USER })
    stubRequest("GET", THREADS, { status: 200, data: { threads: [] } })

    const { container } = render(
      <StrictMode>
        <App />
      </StrictMode>
    )

    await screen.findByLabelText("Message", {}, LAZY_CHUNK)

    expect(container.querySelector("[data-slot=sidebar]")).toHaveAttribute(
      "data-state",
      "collapsed"
    )

    document.cookie = "sidebar_state=; path=/; max-age=0"
  })
})
