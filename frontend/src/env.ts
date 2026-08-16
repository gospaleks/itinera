/**
 * The only module in the application that reads `import.meta.env`.
 *
 * This mirrors the backend's `process.env` boundary, where every read lives in
 * `src/config/` and a spec enforces it (CLAUDE.md §4.2.4). The reason is the
 * same on this side of the wire: a variable read inline at its point of use is
 * a variable nobody can enumerate, and a missing one then surfaces as
 * `undefined` deep inside a request rather than as a failure to start.
 *
 * Only `VITE_`-prefixed variables reach the browser bundle, and every value
 * here is public by construction — Vite inlines them into the shipped assets.
 * Nothing secret may ever be added to this file.
 */

/** Base URL every API call is made against. See `vite.config.ts` for why it is relative in dev. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? "/api/v1"

/**
 * Mapbox public access token for the itinerary map (stage 5).
 *
 * Optional, and the UI must treat it as such: an absent token means the trip
 * detail screen renders its timeline without a map, not that it fails. This is
 * the client-side echo of the backend's own optional `MAPBOX_ACCESS_TOKEN`
 * (§4.6.13) — the two are unrelated credentials for unrelated purposes.
 */
export const MAPBOX_TOKEN: string | undefined =
  import.meta.env.VITE_MAPBOX_TOKEN || undefined
