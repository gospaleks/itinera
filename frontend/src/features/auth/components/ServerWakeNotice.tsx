import { useWakeStage } from "@/features/auth/hooks/useWakeStage"

/**
 * One line on the sign-in screens while the API is still waking.
 *
 * A visitor with no session hint gets these screens at once, before the boot
 * refresh has answered (`sessionHint.ts`). That refresh is what wakes the API,
 * so on a cold start the form is usable long before the server is — and a
 * sign-in submitted in that window waits up to half a minute behind a button
 * spinner that explains nothing. This says why, before they press it.
 *
 * Rendered by `AuthLayout` only while the boot refresh is open, and mounted for
 * that one wait, so its clock needs no reset. Nothing is drawn until
 * `WAKE_AFTER_MS`, which keeps it off every visit to a warm API.
 *
 * Muted and shimmering rather than an `Alert`: it is a state of the world, not
 * something that went wrong, and an alert on a first impression reads as a
 * failure the visitor did not cause.
 */
export function ServerWakeNotice() {
  const stage = useWakeStage()

  if (stage === 0) return null

  return (
    <p
      role="status"
      aria-live="polite"
      className="text-sm text-muted-foreground duration-300 motion-safe:animate-in motion-safe:fade-in-0"
    >
      <span className="shimmer">
        {stage === 1
          ? "Waking up the server — your first sign-in may take up to half a minute."
          : "The server is taking longer than usual to wake up."}
      </span>
    </p>
  )
}
