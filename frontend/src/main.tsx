import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { Providers } from "@/app/providers"
import { ThemeProvider } from "@/components/theme/ThemeProvider"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* ThemeProvider sits outside Providers so the theme still applies to
        whatever renders when the data layer itself has failed. */}
    <ThemeProvider>
      <Providers>
        <App />
      </Providers>
    </ThemeProvider>
  </StrictMode>
)
