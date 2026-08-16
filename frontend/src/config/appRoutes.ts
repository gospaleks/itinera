/**
 * Every client-side route the application has, and the only place its paths
 * exist as strings.
 *
 * The same rule as `apiRoutes`, for the same reason: a `<Link to="/login">`
 * written inline is a path the compiler cannot check, and renaming a route then
 * means finding every literal by hand and trusting that the search was
 * exhaustive. Both the router's own definitions (stage 2) and every navigation
 * read from here, so a route has one spelling.
 *
 * This file exists **before** the router does, deliberately. The seam has to be
 * in place before the first `<Link>` is written — a registry introduced after
 * the literals have spread is a migration, and migrations get left unfinished.
 *
 * Routes are declared here as the plan's Design blueprint describes them; stage
 * 2 wires them into `createBrowserRouter` and may add to this list.
 */
export const appRoutes = {
  /** Public — the auth screens. */
  login: "/login",
  register: "/register",
  verifyEmail: "/verify-email",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",

  /** Authenticated. */
  chat: "/chat",
  thread: (id: string) => `/chat/${encodeURIComponent(id)}`,
  trips: "/trips",
  trip: (id: string) => `/trips/${encodeURIComponent(id)}`,
  profile: "/profile",
  settings: "/settings",
} as const
