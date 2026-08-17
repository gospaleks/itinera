import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Counts a `Retry-After` down to zero.
 *
 * Every route in this API can answer 429 with `Retry-After` in whole seconds,
 * and chat is limited to 10 a minute. A 429 arrives in about two milliseconds,
 * so without a visible countdown the composer looks like it simply did nothing
 * — which is how a rate limit gets mistaken for a broken button (conventions
 * §9.7).
 *
 * The interval is torn down on unmount and whenever a new cooldown replaces an
 * old one, so navigating away mid-countdown leaves no timer behind.
 */
export function useRetryCountdown() {
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const clear = useCallback(() => {
    if (timer.current !== null) {
      clearInterval(timer.current)
      timer.current = null
    }
  }, [])

  const startCooldown = useCallback(
    (seconds: number) => {
      clear()
      setCooldownSeconds(Math.max(0, Math.ceil(seconds)))

      timer.current = setInterval(() => {
        setCooldownSeconds((remaining) => {
          if (remaining <= 1) {
            clear()
            return 0
          }
          return remaining - 1
        })
      }, 1000)
    },
    [clear],
  )

  useEffect(() => clear, [clear])

  return { cooldownSeconds, startCooldown }
}
