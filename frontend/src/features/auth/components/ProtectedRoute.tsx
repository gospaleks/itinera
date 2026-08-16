import { Navigate, Outlet, useLocation } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { useAuth } from "@/features/auth/hooks/useAuth"

/**
 * The gate on everything behind a session.
 *
 * It reads `status` and not the user: `AuthProvider` has already settled the boot
 * refresh before any route renders, so a token here means a usable session even
 * while `GET /users/me` is still in flight. Waiting for the user object instead
 * would blank the shell on every navigation for a profile the app does not need
 * in order to route.
 *
 * `state.from` carries the attempted location so `LoginPage` can return the user
 * to it. That is the whole reason this is a redirect rather than a rewrite — a
 * deep link into `/trips` should survive signing in.
 *
 * `replace` keeps the protected URL out of history, so pressing Back from
 * `/login` does not bounce between the two.
 */
export function ProtectedRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === "unauthenticated") {
    return <Navigate to={appRoutes.login} state={{ from: location }} replace />
  }

  return <Outlet />
}
