import type { ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"

import { AuthProvider } from "@/features/auth/components/AuthProvider"
import { Toaster } from "@/components/ui/toast"
import { queryClient } from "@/lib/queryClient"

/**
 * Every application-wide provider, in one place.
 *
 * `ThemeProvider` is deliberately not here: it stays in `main.tsx`, outside this
 * tree, because the theme must apply to whatever renders — including an error
 * screen shown when the data layer itself has failed.
 *
 * The nesting order is load-bearing in both directions. `AuthProvider` calls
 * `useQuery`, so it must be inside `QueryClientProvider`; and it is *outside* the
 * router, which is why it has no `useNavigate` and why every redirect is
 * `ProtectedRoute`'s (conventions §9.5). `Toaster` wraps the children rather than
 * sitting beside them because in the Base UI generation it *is* the toast
 * provider — `toast.add()` from anywhere below it is what reaches the viewport.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Toaster>
        <AuthProvider>{children}</AuthProvider>
      </Toaster>
      {/* The package's entry point is a 562-byte shim that resolves to a
          `() => null` unless `process.env.NODE_ENV === "development"`. Vite
          substitutes that constant at build time, so the real panel — which the
          shim reaches by dynamic import — is tree-shaken out of production
          rather than merely hidden. Verified against the built bundle. */}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  )
}
