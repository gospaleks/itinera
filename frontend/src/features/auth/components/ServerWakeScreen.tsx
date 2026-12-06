import { Brand } from "@/components/common/Brand"
import { Spinner } from "@/components/ui/spinner"
import { useWakeStage } from "@/features/auth/hooks/useWakeStage"

/**
 * The boot gate, for a browser that had a session the last time it looked.
 *
 * It starts as the bare spinner it always was, because on a warm API the
 * refresh settles long before anything else would have time to draw. Only once
 * the wait passes `WAKE_AFTER_MS` does it say what is actually happening: the
 * API scales to zero when nobody is using it (ADR-0009), and the first request
 * after a quiet spell waits for it to start.
 *
 * ## The bar is a pace, not a percentage
 *
 * Nothing reports how far a container start has got, so there is no number to
 * show and none is shown. The bar eases towards most of its width over roughly
 * the measured cold start and never reaches the end on its own — so it moves
 * while the wait is ordinary, slows as the wait outlasts the usual, and is
 * replaced by the page rather than completed. It is drawn only under
 * `motion-safe`, because the text says everything the bar does.
 *
 * The container keeps one accessible name through every stage — it is what the
 * smoke suite finds the gate by — and is a polite live region, so the
 * explanation is announced when it replaces the spinner.
 */
export function ServerWakeScreen() {
  const stage = useWakeStage()

  return (
    <div
      className="flex min-h-svh items-center justify-center bg-background p-6"
      role="status"
      aria-live="polite"
      aria-label="Restoring your session"
    >
      {stage === 0 ? (
        <Spinner className="size-6 text-muted-foreground" />
      ) : (
        <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center duration-500 motion-safe:animate-in motion-safe:fade-in-0">
          <Brand size="lg" />

          <div className="flex flex-col gap-2">
            <p className="font-heading text-lg font-semibold tracking-tight">
              {stage === 1
                ? "Waking up the server"
                : "This is taking longer than usual"}
            </p>
            <p className="text-sm text-balance text-muted-foreground">
              {stage === 1
                ? "Itinera sleeps when nobody is using it, so the first visit after a quiet spell takes about half a minute."
                : "The server should have started by now. If nothing changes, try reloading in a minute."}
            </p>
          </div>

          <div
            className="hidden h-1 w-48 overflow-hidden rounded-full bg-muted motion-safe:block"
            aria-hidden="true"
          >
            <div className="h-full origin-left animate-wake-progress rounded-full bg-primary" />
          </div>
        </div>
      )}
    </div>
  )
}
