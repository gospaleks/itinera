import { RouterProvider } from "react-router"

import { router } from "@/app/router"
import { Providers } from "@/app/providers"
import { ThemeProvider } from "@/components/theme/ThemeProvider"

/**
 * The whole component tree, in one place.
 *
 * Split out of `main.tsx` so the smoke suite renders *this* rather than a
 * hand-copied approximation of it. The nesting here is load-bearing in both
 * directions (`providers.tsx:16-21`), and a spec that re-declares the order it
 * claims to be testing would stay green through a reordering — which is the one
 * failure it exists to catch.
 *
 * `ThemeProvider` sits outside `Providers` on purpose: the theme must apply to
 * whatever renders, including an error screen shown when the data layer itself
 * has failed.
 *
 * `main.tsx` keeps the stylesheet and the root mount, which are the two things
 * that are genuinely about *entering* the application rather than about its
 * shape.
 */
export function App() {
  return (
    <ThemeProvider>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </ThemeProvider>
  )
}
