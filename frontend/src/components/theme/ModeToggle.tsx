import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { useResolvedTheme, useTheme } from "@/components/theme/ThemeProvider"
import { Button } from "@/components/ui/button"

/**
 * Light/dark toggle. Deliberately a two-way switch rather than a three-way
 * light/dark/system menu: "system" stays reachable by clearing the stored
 * preference, and the app shell's user menu carries the same control for people
 * who never look at a header. `ThemeProvider` also binds the `d` key to it.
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
