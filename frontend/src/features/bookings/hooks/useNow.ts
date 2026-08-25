import { useEffect, useState } from "react"

/**
 * A clock that ticks, for anything whose display depends on the current time.
 *
 * ## Why not `useRetryCountdown`
 *
 * That hook already counts something down, and it is the wrong shape here. It is
 * **imperative** — `startCooldown(seconds)` — and it decrements a *duration* on
 * an interval. Two things follow: the value drifts against real time as
 * intervals slip, and a backgrounded tab (where browsers clamp timers to once a
 * minute or stop them) comes back reading a number that never happened.
 *
 * A hold has an **absolute deadline**, so the honest derivation is
 * `expiresAt − now` recomputed from the real clock. This hook supplies the
 * `now`; the remaining time is derived during render by whoever needs it, which
 * is correct after any amount of sleeping and needs no reset branch.
 *
 * ## Why one clock rather than one per row
 *
 * Every consumer on a page wants the same `now`, so the page mounts this once
 * and passes the value down. A timer per row would be N intervals for one fact
 * and N independent re-render schedules — the shape
 * `vercel-react-best-practices` rules out under `rerender-*`.
 *
 * @param intervalMs how often to tick. One second for a countdown; nothing here
 * needs finer, and finer would re-render a list for no visible change.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, intervalMs)

    return () => {
      clearInterval(timer)
    }
  }, [intervalMs])

  return now
}
