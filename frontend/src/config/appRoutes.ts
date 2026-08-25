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

  /**
   * Simulated reservations.
   *
   * A list and no detail route, deliberately: a row carries what a reader needs,
   * and the rest of the stored snapshot is not a second screen. There is also no
   * *create* route in any form — a booking exists only because the traveller
   * approved `create_booking`, which is the same single-path story `/trips` has.
   */
  bookings: "/bookings",

  /**
   * Profile, travel preferences and security, on one page.
   *
   * There was a second `settings` route here until stage 2 removed it. Plan 04's
   * Design blueprint describes a *single* centred column holding "profile, travel
   * preferences, security (change password)", so `/settings` would have been a
   * route with nothing of its own to show — and two entries in the sidebar for
   * one destination. Stage 5 builds the sections; they live here.
   */
  profile: "/profile",
} as const
