import type { Itinerary } from "@/features/trips/api/schemas"

/**
 * Which stops can actually be put on a map, and where the camera should sit.
 *
 * Kept out of the components because both the render and the fly-to effect need
 * it: an effect that closed over a value derived in render would either lie
 * about its dependencies or fight the React Compiler's inferred set
 * (conventions §14.8). Both call this with the itinerary itself, which is a
 * stable object from the query cache.
 */

export interface PlacedStop {
  day: number
  /** 1-based position within the day, so the pin can carry the route order. */
  position: number
  title: string
  lon: number
  lat: number
}

/**
 * Every stop carrying **both** coordinates.
 *
 * `lat` and `lon` are nullable and independently so, and an item with only one
 * is skipped rather than defaulted: a marker at longitude zero because latitude
 * was missing is worse than no marker.
 */
export function placedStops(
  itinerary: Itinerary,
  day?: number | null
): PlacedStop[] {
  return itinerary.days
    .filter((entry) => day === undefined || day === null || entry.day === day)
    .flatMap((entry) =>
      entry.items.flatMap((item, index) =>
        item.lat !== null && item.lon !== null
          ? [
              {
                day: entry.day,
                position: index + 1,
                title: item.title,
                lon: item.lon,
                lat: item.lat,
              },
            ]
          : []
      )
    )
}

export type Bounds = [[number, number], [number, number]]

/** The box containing every stop, or `null` when there is nothing to contain. */
export function boundsOf(stops: PlacedStop[]): Bounds | null {
  if (stops.length === 0) return null

  const lons = stops.map((stop) => stop.lon)
  const lats = stops.map((stop) => stop.lat)

  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ]
}

/**
 * The camera for a set of stops.
 *
 * A single stop has no extent to fit, and `fitBounds` on a degenerate box zooms
 * to the maximum — so it is centred instead.
 */
export function viewStateFor(stops: PlacedStop[]) {
  const bounds = boundsOf(stops)
  if (bounds === null) return undefined

  if (stops.length === 1) {
    return { longitude: stops[0].lon, latitude: stops[0].lat, zoom: 13 }
  }

  return { bounds, fitBoundsOptions: { padding: 56, maxZoom: 14 } }
}

/** Honours the viewer's motion preference; a flight they did not ask for is worse than a jump. */
export function flightDuration(): number {
  if (typeof window === "undefined") return 0

  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? 0
    : 700
}
