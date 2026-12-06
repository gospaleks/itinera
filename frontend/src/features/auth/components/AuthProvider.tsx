import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { apiRoutes } from "@/config/apiRoutes"
import { UserSchema } from "@/features/auth/api/schemas"
import { AuthContext } from "@/features/auth/authContext"
import { ServerWakeScreen } from "@/features/auth/components/ServerWakeScreen"
import { getAccessToken, subscribeToAccessToken } from "@/lib/authToken"
import { refreshAccessToken, setSessionExpiredHandler } from "@/lib/session"
import { hasSessionHint, writeSessionHint } from "@/lib/sessionHint"
import { toast } from "@/components/ui/toast"

/**
 * Who is signed in, and the one place a session is restored.
 *
 * ## Three moving parts
 *
 * **The token is read through `useSyncExternalStore`.** `authToken.ts` is a plain
 * module variable so that the axios interceptor and stage 3's chat transport can
 * read it synchronously from non-React code (D3); `subscribeToAccessToken` exists
 * precisely so React can mirror it without that module importing React. This is
 * the only subscriber — nothing else re-renders when the token rotates.
 *
 * **Boot is one refresh attempt.** The refresh token is an httpOnly cookie the
 * client cannot read, so "am I still signed in?" is a question only the server can
 * answer. `refreshAccessToken()` is already single-flight (conventions §9.3),
 * which is what makes StrictMode's double-invoked effect harmless here: the second
 * call receives the same in-flight promise rather than replaying a spent rotation.
 * That is a property of existing code, not an assumption about StrictMode.
 *
 * **Children do not render until that attempt settles — if this browser had a
 * session.** Without the gate, `ProtectedRoute` would evaluate against a token
 * that has not arrived yet and bounce every signed-in reload to `/login` — a bug
 * that looks like a broken session rather than a race.
 *
 * ## The gate is skipped for a browser that never had one
 *
 * The API scales to zero (ADR-0009), so this refresh can take ~25 s, and it is
 * sent to every visitor because the cookie is unreadable from here. Gating on it
 * unconditionally kept a first-time visitor on a spinner for half a minute
 * before a sign-in form. `sessionHint.ts` records whether the last thing this
 * browser knew was a session: with no hint the public screens render at once
 * and the refresh runs behind them, waking the API while the visitor types —
 * and `awaitingServer` lets `AuthLayout` say so if it takes a while. With a hint
 * the gate holds, and `ServerWakeScreen` explains a long one.
 *
 * Running a refresh behind a usable sign-in form is only safe because
 * `session.ts` lets a refresh speak for the session it started from and no
 * other: a 401 arriving after the visitor signed in does not sign them out.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  // Read once, at mount: the hint describes the previous visit, and this one
  // rewrites it as soon as it learns the answer.
  const [bootstrapped, setBootstrapped] = useState(() => !hasSessionHint())
  const [awaitingServer, setAwaitingServer] = useState(true)

  const token = useSyncExternalStore(subscribeToAccessToken, getAccessToken)

  useEffect(() => {
    let active = true

    refreshAccessToken()
      // A rejection here is the ordinary logged-out case, not a failure: no
      // cookie, or an expired one. `session.ts` has already cleared the token
      // and notified the expiry handler, so there is nothing left to do but
      // finish booting and render the public routes.
      .catch(() => undefined)
      .finally(() => {
        // From the token rather than from which branch ran: a refresh that
        // failed behind a sign-in that succeeded still ends with a session.
        writeSessionHint(getAccessToken() !== null)

        if (active) {
          setBootstrapped(true)
          setAwaitingServer(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  // Every later change — signing in, signing out, a session expiring — rewrites
  // the hint. The listener fires only on a change, which is why the boot's own
  // outcome is written above as well: a failed refresh from no token to no
  // token is not one.
  useEffect(
    () =>
      subscribeToAccessToken(() => writeSessionHint(getAccessToken() !== null)),
    []
  )

  useEffect(() => {
    setSessionExpiredHandler(() => {
      // Only announce an expiry to someone who had a session. At boot a
      // logged-out visitor fails the same refresh, and telling them their
      // session ended is a message about something that never happened.
      const hadSession = queryClient.getQueryData(apiRoutes.users.me())

      queryClient.removeQueries({ queryKey: apiRoutes.users.me() })

      if (hadSession !== undefined) {
        toast.add({
          title: "Your session ended",
          description: "Sign in again to pick up where you left off.",
        })
      }
    })

    return () => setSessionExpiredHandler(null)
  }, [queryClient])

  const userQuery = useQuery({
    queryKey: apiRoutes.users.me(),
    enabled: Boolean(token),
    select: (data) => UserSchema.parse(data),
    // The profile changes when the user changes it, and this provider is mounted
    // for the whole session — refetching it on every remount would spend a
    // request to learn nothing.
    staleTime: 5 * 60_000,
  })

  const user = userQuery.data ?? null
  const isUserLoading = userQuery.isPending && Boolean(token)

  const value = useMemo(
    () => ({
      status: token ? ("authenticated" as const) : ("unauthenticated" as const),
      user,
      isUserLoading,
      awaitingServer,
    }),
    [token, user, isUserLoading, awaitingServer]
  )

  if (!bootstrapped) {
    // A spinner rather than a skeleton: nothing here has a known shape to hold,
    // because which layout comes next is exactly what is being decided. The
    // screen turns into an explanation if the wait is a cold start.
    return <ServerWakeScreen />
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
