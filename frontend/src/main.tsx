import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { RouterProvider } from "react-router"

import "./index.css"
import { router } from "@/app/router"
import { Providers } from "@/app/providers"
import { ThemeProvider } from "@/components/theme/ThemeProvider"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* ThemeProvider sits outside Providers so the theme still applies to
        whatever renders when the data layer itself has failed. */}
    <ThemeProvider>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </ThemeProvider>
  </StrictMode>
)
