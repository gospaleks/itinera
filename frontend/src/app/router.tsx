import { createBrowserRouter, Navigate } from "react-router"

import { appRoutes } from "@/config/appRoutes"
import { AppShell } from "@/components/common/AppShell"
import { RootErrorBoundary } from "@/components/common/RootErrorBoundary"
import { GuestRoute } from "@/features/auth/components/GuestRoute"
import { ProtectedRoute } from "@/features/auth/components/ProtectedRoute"

/**
 * The route tree, in React Router's **data mode** (D6).
 *
 * ## Three groups, and the reason each exists
 *
 * `ProtectedRoute` gates everything behind a session and redirects to `/login`
 * carrying `state.from`, so a deep link survives signing in. `GuestRoute` is its
 * inverse: a signed-in visitor has no use for a sign-in form, and `/register`
 * would otherwise offer a second account from inside the first.
 *
 * `/verify-email` is in **neither**. It is opened from an emailed link by
 * whichever browser the mail client hands it to — signed in or out, and possibly
 * a different browser entirely — so both states must land on the page rather than
 * be redirected off it.
 *
 * ## Why every element is lazy
 *
 * A signed-out visitor downloads the auth screens and nothing else; the shell,
 * the sidebar and the pages behind it are separate chunks that arrive on first
 * navigation. Splitting at the route is what keeps the chat and map code of the
 * later stages off the critical path of a login screen.
 *
 * Paths come from `appRoutes` and are never written inline (conventions §5.1).
 */
export const router = createBrowserRouter([
  {
    errorElement: <RootErrorBoundary />,
    children: [
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                index: true,
                element: <Navigate to={appRoutes.chat} replace />,
              },
              {
                path: appRoutes.chat,
                lazy: async () => ({
                  Component: (await import("@/features/chat/ChatPage")).default,
                }),
              },
              {
                // The same component as the bare `/chat` route, deliberately:
                // opening a conversation is not a different screen, it is the
                // same one with a thread to load. `ChatPage` keys its session on
                // the id, so switching conversations remounts rather than
                // reconciling — see conventions §14.6 for why that is the only
                // safe way to move `useChat` between threads.
                path: `${appRoutes.chat}/:threadId`,
                lazy: async () => ({
                  Component: (await import("@/features/chat/ChatPage")).default,
                }),
              },
              {
                path: appRoutes.trips,
                lazy: async () => ({
                  Component: (await import("@/features/trips/TripsPage"))
                    .default,
                }),
              },
              {
                path: `${appRoutes.trips}/:tripId`,
                lazy: async () => ({
                  Component: (await import("@/features/trips/TripDetailPage"))
                    .default,
                }),
              },
              {
                /**
                 * Registered whatever `capabilities.supply` says.
                 *
                 * Only the *nav entry* is gated: a route that 404s for a
                 * deployment with supply off would turn a bookmark into a dead
                 * link, while the page itself degrades correctly on its own —
                 * `GET /bookings` answers an empty list and the empty state
                 * says how a booking is made.
                 */
                path: appRoutes.bookings,
                lazy: async () => ({
                  Component: (await import("@/features/bookings/BookingsPage"))
                    .default,
                }),
              },
              {
                path: appRoutes.profile,
                lazy: async () => ({
                  Component: (await import("@/features/profile/ProfilePage"))
                    .default,
                }),
              },
            ],
          },
        ],
      },
      {
        element: <GuestRoute />,
        children: [
          {
            path: appRoutes.login,
            lazy: async () => ({
              Component: (await import("@/features/auth/LoginPage")).default,
            }),
          },
          {
            path: appRoutes.register,
            lazy: async () => ({
              Component: (await import("@/features/auth/RegisterPage")).default,
            }),
          },
          {
            path: appRoutes.forgotPassword,
            lazy: async () => ({
              Component: (await import("@/features/auth/ForgotPasswordPage"))
                .default,
            }),
          },
          {
            path: appRoutes.resetPassword,
            lazy: async () => ({
              Component: (await import("@/features/auth/ResetPasswordPage"))
                .default,
            }),
          },
        ],
      },
      {
        path: appRoutes.verifyEmail,
        lazy: async () => ({
          Component: (await import("@/features/auth/VerifyEmailPage")).default,
        }),
      },
      {
        path: "*",
        lazy: async () => ({
          Component: (await import("@/components/common/NotFoundPage")).default,
        }),
      },
    ],
  },
])
