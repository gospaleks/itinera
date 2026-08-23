/**
 * The two pieces of geometry the catalogue needs, and the one it keeps getting
 * wrong if written from memory.
 *
 * A stay is placed at a seeded offset from its neighbourhood's centre, and its
 * distance to the city centre is **derived** from that placement rather than
 * stored beside it — `docs/03-backend-conventions.md` §6, the rule migration
 * `0002_drop_home_city` produced and `TRIP_SUMMARY_COLUMNS` already follows: two
 * copies of one answer eventually disagree and nothing says which is right.
 *
 * Neither function is exported outside `simulation/`, and there is no general
 * geo utility in this backend — Mapbox is the live geospatial surface and it
 * stays that way. These twenty lines exist because a seeded catalogue must place
 * its own points offline.
 */

/** Metres per degree of latitude, WGS-84 mean. */
const METRES_PER_DEGREE_LATITUDE = 111_320;

/** Mean Earth radius in kilometres, the usual haversine constant. */
const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export interface Point {
  lat: number;
  lon: number;
}

/**
 * A point at a seeded offset from `centre`, uniformly distributed over the disc
 * of the given radius. Consumes no draws — it takes the two it needs as numbers,
 * so the caller owns its draw order (`prng.ts`, the consumer rules).
 *
 * Two details, both of them the kind that type-check and then quietly produce
 * wrong data:
 *
 * **`Math.sqrt(u1)`.** Using `u1` directly distributes the *radius* uniformly,
 * which piles points near the centre — the area of a ring grows with its radius,
 * so uniform-over-the-disc needs the square root. Without it, a "neighbourhood"
 * of twelve stays looks like a cluster on one address.
 *
 * **The `cos(lat)` divisor on longitude.** A degree of longitude shrinks towards
 * the poles. Omitting it makes the east–west offset too large by `1 / cos(lat)`
 * — about 1.5× at Vienna — so stays drift outside the radius the catalogue
 * claims, and they do it more the further north the destination is. The 800 m
 * spec in `catalogue.spec.ts` is built to catch exactly this.
 */
export function offsetWithinRadius(
  centre: Point,
  radiusMetres: number,
  u1: number,
  u2: number,
): Point {
  const distance = radiusMetres * Math.sqrt(u1);
  const bearing = 2 * Math.PI * u2;

  const northMetres = distance * Math.cos(bearing);
  const eastMetres = distance * Math.sin(bearing);

  const latitudeShrink = Math.cos(toRadians(centre.lat));

  return {
    lat: centre.lat + northMetres / METRES_PER_DEGREE_LATITUDE,
    lon:
      centre.lon +
      eastMetres /
        (METRES_PER_DEGREE_LATITUDE * Math.max(latitudeShrink, 1e-6)),
  };
}

/** Great-circle distance in kilometres. */
export function haversineKm(a: Point, b: Point): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) *
      Math.cos(toRadians(b.lat)) *
      Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Kilometres, to one decimal — the precision a card renders. */
export function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

/** A coordinate rounded to the precision the catalogue publishes (~1 m). */
export function roundCoordinate(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
