import type { DestinationRecord } from '../data/destinations';
import { STAY_KINDS, type StayKind } from '../supply.schemas';
import {
  COORDINATE_OFFSET_MAX_M,
  MAX_GUESTS,
  MINIMUM_NIGHTS_WEIGHTS,
  RATING_BASE,
  RATING_JITTER,
  RATING_KIND_BONUS,
  RATING_MAX,
  RATING_MIN,
  RATING_PRICE_SPREAD,
  STAYS_PER_DESTINATION,
  STAY_HIGHLIGHTS,
  STAY_HIGHLIGHT_COUNT,
  STAY_KIND_WEIGHTS,
  STAY_NAME_TEMPLATES,
  STAY_NOUNS,
  WALKABLE_HIGHLIGHT,
  WALKABLE_TO_CENTRE_KM,
} from './catalogue.constants';
import {
  haversineKm,
  offsetWithinRadius,
  roundCoordinate,
  roundKm,
} from './geo';
import { pick, pickWeighted, shuffle, streamFor, type Random } from './prng';

/**
 * The inventory: what exists in each destination, before any date is applied.
 *
 * The split between this file and `quote.ts` is the one to keep. **A stay's
 * *identity* — its name, kind, district, coordinates, rating, base price — does
 * not depend on when it is searched for.** Only its price and its availability
 * do. Keeping the two apart is what makes `checkAvailability` possible at all: it
 * is handed one option id and no context, and it must rebuild exactly the stay
 * `searchStays` returned.
 *
 * Every value here comes from a per-stay stream (`prng.ts`), so a stay can be
 * regenerated on its own without generating the eleven before it — which is
 * what an id-only lookup needs, and what a per-destination stream would have
 * made impossible.
 */

/** One stay as the inventory knows it — no price for any particular dates. */
export interface CatalogueStay {
  id: string;
  destinationId: string;
  index: number;
  name: string;
  kind: StayKind;
  neighbourhood: string;
  lat: number;
  lon: number;
  distanceToCentreKm: number;
  /** Per night, before any lever. In `CATALOGUE_CURRENCY`. */
  basePricePerNight: number;
  rating: number;
  highlights: string[];
  minimumNights: number;
  maxGuests: number;
}

/**
 * `stay_<destinationId>_<nn>`.
 *
 * **The id is the only channel through which a destination survives a round
 * trip.** `checkAvailability` receives `{ optionId, checkIn, nights }` and
 * nothing else, so an id that did not name its destination could never be
 * re-resolved — the traveller's chosen option would simply stop existing on
 * resume.
 *
 * Nothing else goes in it. The id is persisted in the suspend payload, in
 * `mastra_workflow_snapshot` while the run waits, and (from stage 4) in
 * `bookings.option_id`, so anything encoded here becomes a format that has to
 * stay parseable forever. Destination plus index is the least that re-resolves,
 * and it stays readable in a log.
 */
const STAY_ID = /^stay_([a-z][a-z0-9-]*)_(\d{2})$/;

export function stayOptionId(destinationId: string, index: number): string {
  return `stay_${destinationId}_${String(index).padStart(2, '0')}`;
}

/** The destination and index an option id names, or `null` if it names none. */
export function parseStayOptionId(
  id: string,
): { destinationId: string; index: number } | null {
  const match = STAY_ID.exec(id);

  return match === null
    ? null
    : { destinationId: match[1] as string, index: Number(match[2]) };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/** Fills `{neighbourhood}` and `{noun}`, the only two slots a template has. */
function renderName(
  template: string,
  neighbourhood: string,
  noun: string,
): string {
  return template
    .replace('{neighbourhood}', neighbourhood)
    .replace('{noun}', noun);
}

/**
 * One stay, from its own stream.
 *
 * **The draw order below is a contract** (`prng.ts`): fixed, unconditional, and
 * appended to rather than inserted into. Reordering it does not fail anything —
 * it silently produces a different catalogue from the same seed, which is the
 * one thing this module exists to prevent.
 */
function generateStay(
  destination: DestinationRecord,
  index: number,
  seed: number,
): CatalogueStay {
  const random: Random = streamFor([
    String(seed),
    'stay',
    destination.id,
    String(index),
  ]);

  // 1 — kind
  const kind = pickWeighted(random, STAY_KINDS, STAY_KIND_WEIGHTS);

  // 2 — neighbourhood
  const area = pick(random, destination.neighbourhoods);

  // 3 — position within the destination's band for this kind, then the base.
  //     The `??` is unreachable while the schema requires a band for every kind,
  //     and it is here because `z.record` over an enum still types the lookup as
  //     optional — a guard for the type system, not for the data.
  const [bandMin, bandMax] = destination.basePriceBand[kind] ?? [40, 90];
  const bandPosition = random();
  const basePricePerNight = Math.max(
    1,
    Math.round(
      (bandMin + bandPosition * (bandMax - bandMin)) * area.priceIndex,
    ),
  );

  // 4 — name: two draws, whatever the template turns out to be
  const template = pick(random, STAY_NAME_TEMPLATES[kind]);
  const noun = pick(random, STAY_NOUNS[kind]);

  // 5 — position: two draws, consumed by `offsetWithinRadius`
  const placed = offsetWithinRadius(
    area,
    COORDINATE_OFFSET_MAX_M,
    random(),
    random(),
  );
  const lat = roundCoordinate(placed.lat);
  const lon = roundCoordinate(placed.lon);
  const distanceToCentreKm = roundKm(haversineKm(destination, { lat, lon }));

  // 6 — rating jitter, tilted by where the base price sits in its band
  const jitter = (random() * 2 - 1) * RATING_JITTER;
  const rating =
    Math.round(
      clamp(
        RATING_BASE +
          RATING_KIND_BONUS[kind] +
          (bandPosition - 0.5) * RATING_PRICE_SPREAD +
          jitter,
        RATING_MIN,
        RATING_MAX,
      ) * 10,
    ) / 10;

  // 7 — highlights: one shuffle, then the derived one
  const highlights = shuffle(random, STAY_HIGHLIGHTS[kind]).slice(
    0,
    STAY_HIGHLIGHT_COUNT,
  );

  if (distanceToCentreKm <= WALKABLE_TO_CENTRE_KM) {
    highlights.push(WALKABLE_HIGHLIGHT);
  }

  // 8 — minimum stay
  const minimumNights = pickWeighted(
    random,
    [1, 2, 3],
    MINIMUM_NIGHTS_WEIGHTS[kind],
  );

  // 9 — capacity
  const maxGuests = pick(random, MAX_GUESTS[kind]);

  return {
    id: stayOptionId(destination.id, index),
    destinationId: destination.id,
    index,
    name: renderName(template, area.name, noun),
    kind,
    neighbourhood: area.name,
    lat,
    lon,
    distanceToCentreKm,
    basePricePerNight,
    rating,
    highlights,
    minimumNights,
    maxGuests,
  };
}

/**
 * Suffixes repeated names, in index order.
 *
 * Twelve stays drawn from three templates and eight nouns *will* collide, and two
 * identical cards in a list of four reads as a broken application rather than as
 * a coincidence. Pure and order-dependent, so it does not disturb the streams.
 */
function dedupeNames(stays: CatalogueStay[]): CatalogueStay[] {
  const seen = new Map<string, number>();

  return stays.map((stay) => {
    const count = (seen.get(stay.name) ?? 0) + 1;

    seen.set(stay.name, count);

    return count === 1 ? stay : { ...stay, name: `${stay.name} ${count}` };
  });
}

/**
 * Every stay in a destination, generated from scratch.
 *
 * Exported alongside {@link staysFor} so a spec can compare the memoised answer
 * against a fresh one — otherwise "the same seed gives the same inventory" is
 * trivially true of a cache and proves nothing.
 */
export function generateStays(
  destination: DestinationRecord,
  seed: number,
): readonly CatalogueStay[] {
  const stays = Array.from({ length: STAYS_PER_DESTINATION }, (_, index) =>
    generateStay(destination, index, seed),
  );

  return Object.freeze(dedupeNames(stays).map((stay) => Object.freeze(stay)));
}

/**
 * The memo.
 *
 * **The seed is in the key, and that is not decoration.** A spec constructs two
 * sources with different seeds inside one process; with an id-only key the second
 * would be served the first's inventory, and "a different seed gives a different
 * catalogue" would fail — or worse, pass or fail depending on which spec file ran
 * first. The cache is process-global, so its contents are frozen.
 */
const CACHE = new Map<string, readonly CatalogueStay[]>();

export function staysFor(
  destination: DestinationRecord,
  seed: number,
): readonly CatalogueStay[] {
  const key = `${seed}:${destination.id}`;
  const cached = CACHE.get(key);

  if (cached) {
    return cached;
  }

  const stays = generateStays(destination, seed);

  CACHE.set(key, stays);

  return stays;
}
