import type { ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"
import { ReactQueryDevtools } from "@tanstack/react-query-devtools"

import { queryClient } from "@/lib/queryClient"

/**
 * Every application-wide provider, in one place.
 *
 * `ThemeProvider` is deliberately not here: it stays in `main.tsx`, outside
 * this tree, because the theme must apply to whatever renders — including an
 * error screen shown when the data layer itself has failed.
 *
 * Stage 2 adds `AuthProvider` and the router here.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {/* The package's entry point is a 562-byte shim that resolves to a
          `() => null` unless `process.env.NODE_ENV === "development"`. Vite
          substitutes that constant at build time, so the real panel — which the
          shim reaches by dynamic import — is tree-shaken out of production
          rather than merely hidden. Verified against the built bundle. */}
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  )
}
