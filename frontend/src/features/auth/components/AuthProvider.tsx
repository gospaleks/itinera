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
import { getAccessToken, subscribeToAccessToken } from "@/lib/authToken"
import { refreshAccessToken, setSessionExpiredHandler } from "@/lib/session"
import { Spinner } from "@/components/ui/spinner"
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
 * **Children do not render until that attempt settles.** Without the gate,
 * `ProtectedRoute` would evaluate against a token that has not arrived yet and
 * bounce every signed-in reload to `/login` — a bug that looks like a broken
 * session rather than a race.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [bootstrapped, setBootstrapped] = useState(false)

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
        if (active) setBootstrapped(true)
      })

    return () => {
      active = false
    }
  }, [])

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
    }),
    [token, user, isUserLoading]
  )

  if (!bootstrapped) {
    // A spinner rather than a skeleton: nothing here has a known shape to hold,
    // because which layout comes next is exactly what is being decided.
    return (
      <div
        className="flex min-h-svh items-center justify-center bg-background"
        role="status"
        aria-label="Restoring your session"
      >
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
