import * as React from "react"
import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { useTheme } from "@/components/theme/ThemeProvider"
import { Button } from "@/components/ui/button"

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"

/**
 * `ThemeProvider` exposes the stored preference, which may be "system" — this
 * resolves it to what is actually on screen, so the button can show the theme it
 * would switch *to* rather than the word stored in localStorage.
 */
function useResolvedTheme(): "dark" | "light" {
  const { theme } = useTheme()
  const [systemPrefersDark, setSystemPrefersDark] = React.useState(
    () => window.matchMedia(COLOR_SCHEME_QUERY).matches
  )

  React.useEffect(() => {
    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY)
    const handleChange = () => setSystemPrefersDark(mediaQuery.matches)

    mediaQuery.addEventListener("change", handleChange)
    return () => mediaQuery.removeEventListener("change", handleChange)
  }, [])

  if (theme === "system") {
    return systemPrefersDark ? "dark" : "light"
  }

  return theme
}

/**
 * Light/dark toggle. Deliberately a two-way switch rather than a three-way
 * light/dark/system menu: "system" stays reachable by clearing the stored
 * preference, and the app shell's user menu (stage 2) is where a fuller control
 * belongs. `ThemeProvider` also binds the `d` key to the same toggle.
 */
export function ModeToggle() {
  const { setTheme } = useTheme()
  const resolvedTheme = useResolvedTheme()
  const nextTheme = resolvedTheme === "dark" ? "light" : "dark"

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Switch to ${nextTheme} theme`}
      onClick={() => setTheme(nextTheme)}
    >
      <HugeiconsIcon
        icon={resolvedTheme === "dark" ? Sun03Icon : Moon02Icon}
        aria-hidden="true"
      />
    </Button>
  )
}
