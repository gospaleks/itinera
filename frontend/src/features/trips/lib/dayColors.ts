/**
 * One colour per day, shared by the timeline and the map.
 *
 * This is the join between the two panes: a day's marker in the itinerary and
 * its route on the map are the same colour, so the correspondence is legible
 * without hovering anything. It is the one place this screen spends colour.
 *
 * The palette is the scaffold's own `--chart-1…5`, which exist in both themes
 * and are exactly a categorical series — which is what days are.
 *
 * ## Why each entry carries both a class and a token
 *
 * The timeline is CSS and uses the Tailwind utility, so dark mode needs no
 * override. The map is **not** CSS: mapbox-gl parses paint properties with its
 * own colour parser, which does not understand the `oklch()` these tokens are
 * authored in — so `TripMap` reads the token off the live stylesheet and
 * normalises it through a canvas. Two consumers, two mechanisms, one ordered
 * list, so they cannot drift.
 *
 * Class names are written out in full because Tailwind scans source text; a
 * template literal like `` `bg-chart-${n}` `` produces no CSS at all.
 */

export interface DayColor {
  /** CSS custom property, for the map's canvas-normalised read. */
  token: string
  /** Tailwind utilities, for the timeline. */
  bg: string
  text: string
  border: string
  /** Used when the stylesheet cannot be read (SSR, a stripped theme). */
  fallback: string
}

export const DAY_PALETTE: readonly DayColor[] = [
  {
    token: "--chart-2",
    bg: "bg-chart-2",
    text: "text-chart-2",
    border: "border-chart-2",
    fallback: "#2f6fd0",
  },
  {
    token: "--chart-4",
    bg: "bg-chart-4",
    text: "text-chart-4",
    border: "border-chart-4",
    fallback: "#3b3fc4",
  },
  {
    token: "--chart-1",
    bg: "bg-chart-1",
    text: "text-chart-1",
    border: "border-chart-1",
    fallback: "#8fb6e8",
  },
  {
    token: "--chart-5",
    bg: "bg-chart-5",
    text: "text-chart-5",
    border: "border-chart-5",
    fallback: "#2c2f9c",
  },
  {
    token: "--chart-3",
    bg: "bg-chart-3",
    text: "text-chart-3",
    border: "border-chart-3",
    fallback: "#3550cf",
  },
]

/**
 * The colour for a day, keyed on the day's own number.
 *
 * Keyed on `day.day` rather than on a position in a filtered list, so the
 * timeline and the map agree even though the map only knows about days that
 * carry coordinates. A plan legitimately starting at day 2 still gets a stable
 * colour, and the modulo means a trip longer than the palette simply repeats.
 */
export function dayColor(day: number): DayColor {
  const index = (day - 1) % DAY_PALETTE.length

  return DAY_PALETTE[index < 0 ? 0 : index]
}

/**
 * Reads a CSS custom property and returns something mapbox-gl can parse.
 *
 * `getComputedStyle` hands back the token exactly as authored — `oklch(…)` —
 * so it goes through a canvas `fillStyle`, which normalises any colour the
 * browser understands into `#rrggbb`. Passing the token's text straight to a
 * `line-color` type-checks and silently draws nothing.
 */
export function resolveDayColor(color: DayColor): string {
  if (typeof document === "undefined") return color.fallback

  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(color.token)
    .trim()
  if (raw.length === 0) return color.fallback

  const context = document.createElement("canvas").getContext("2d")
  if (!context) return color.fallback

  context.fillStyle = color.fallback
  context.fillStyle = raw

  return context.fillStyle
}
