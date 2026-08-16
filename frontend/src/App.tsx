import { Brand } from "@/components/common/Brand"
import { ModeToggle } from "@/components/theme/ModeToggle"

/**
 * Placeholder shell. It proves the scaffold end to end — that the theme tokens
 * resolve, that the `.dark` strategy flips, and that the alias and icon library
 * work — and is replaced wholesale by the router and app shell in stage 2
 * (docs/plans/04-frontend.md).
 */
export function App() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <Brand />
        <ModeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-md min-w-0 flex-col gap-2 text-sm">
          <h1 className="font-heading text-lg font-medium">
            Frontend scaffold ready
          </h1>
          <p className="text-muted-foreground">
            Plan 04, through stage 1. The data layer is wired; routing, the auth
            screens and the agent chat arrive in the stages after this one.
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            Toggle the theme with the button above or by pressing{" "}
            <kbd>d</kbd>.
          </p>
        </div>
      </main>
    </div>
  )
}

export default App
