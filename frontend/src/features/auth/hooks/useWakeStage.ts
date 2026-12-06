import { useEffect, useState } from "react"

/**
 * How long the boot refresh may take before the wait is about the server
 * rather than about the network.
 *
 * A warm API answers the refresh in ~0.16 s and a cold one in ~25 s (ADR-0009),
 * with nothing in between worth naming. Two seconds clears every warm answer on
 * any plausible connection, so the waking copy never flashes on a reload that
 * was always going to be quick — and it is early enough that a visitor waiting
 * on a cold start reads the explanation before they decide the page is broken.
 */
export const WAKE_AFTER_MS = 2_000

/**
 * When a cold start has gone on long enough that it may not be one.
 *
 * Measured cold starts are ~25 s. A minute is more than twice that, which is
 * where "it is waking up" stops being the likely explanation and the honest
 * thing to say is that it is taking longer than it should.
 */
export const SLOW_AFTER_MS = 60_000

/** `0` before the wait is worth naming, `1` once it is, `2` once it is long. */
export type WakeStage = 0 | 1 | 2

/**
 * The clock for one wait on the server.
 *
 * The same shape as `ActivityIndicator`'s, for the same reason: the component
 * using this is mounted for exactly one wait and unmounted when it ends, so both
 * timers live in one effect with an empty dependency list and no reset branch.
 * A new wait is a new instance.
 */
export function useWakeStage(): WakeStage {
  const [stage, setStage] = useState<WakeStage>(0)

  useEffect(() => {
    const wake = setTimeout(() => setStage(1), WAKE_AFTER_MS)
    const slow = setTimeout(() => setStage(2), SLOW_AFTER_MS)

    return () => {
      clearTimeout(wake)
      clearTimeout(slow)
    }
  }, [])

  return stage
}
