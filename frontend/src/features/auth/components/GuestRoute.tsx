import { Navigate, Outlet, useLocation, type Location } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { useAuth } from "@/features/auth/hooks/useAuth"

/**
 * The inverse gate: the sign-in screens are not for people who are signed in.
 *
 * Without it, a signed-in user following a bookmarked `/login` gets a form that
 * would work and leave them exactly where they already were — and `/register`
 * would offer to create a second account from inside the first.
 *
 * `/verify-email` is deliberately **not** behind this. That link arrives by email
 * and is opened in whatever browser the mail client hands it to, signed in or
 * not; both cases must land on the page rather than be redirected away from it.
 *
 * ## This is also where "return to where you came from" happens
 *
 * `ProtectedRoute` stores the attempted location in `state.from` when it bounces
 * someone to `/login`, and honouring it has to happen **here** rather than in
 * `LoginPage`'s success callback.
 *
 * The reason is the one that cost a real bug in `useLogoutAll`: signing in sets
 * the token, which flips `AuthProvider` to authenticated, which makes this guard
 * redirect — unmounting `LoginPage` in the same pass. React Query then skips the
 * callbacks passed to `mutate(vars, { onSuccess })`, because it only runs them
 * while the observer still has listeners (`mutationObserver.js:77`). A
 * `navigate(from)` written in the page therefore never runs, and the redirect
 * that *does* happen is this one — which would send every sign-in to `/chat`
 * regardless of where the user was headed, silently.
 */
export function GuestRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === "authenticated") {
    const from = (location.state as { from?: Location } | null)?.from

    // `pathname + search + hash` rather than the bare pathname: a deep link
    // worth returning to is usually a deep link because of its query string.
    const destination = from
      ? `${from.pathname}${from.search ?? ""}${from.hash ?? ""}`
      : appRoutes.chat

    return <Navigate to={destination} replace />
  }

  return <Outlet />
}
