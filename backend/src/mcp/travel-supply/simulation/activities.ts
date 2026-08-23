import type { DestinationRecord } from '../data/destinations';
import { INTERESTS } from '../../../modules/users/dto/preferences.schema';
import {
  ACTIVITY_TIMES_OF_DAY,
  type ActivityCategory,
  type ActivityTimeOfDay,
} from '../supply.schemas';
import {
  ACTIVITIES_PER_DESTINATION,
  ACTIVITY_CLOSED_DAY_PROBABILITY,
  ACTIVITY_CLOSED_WEEKDAYS,
  ACTIVITY_DURATION_BANDS,
  ACTIVITY_HIGHLIGHTS,
  ACTIVITY_INDOOR_PROBABILITY,
  ACTIVITY_NAME_TEMPLATES,
  ACTIVITY_NOUNS,
  ACTIVITY_OFFSET_MAX_M,
  ACTIVITY_PRICE_BANDS,
  ACTIVITY_RATING_MAX,
  ACTIVITY_RATING_MIN,
  ACTIVITY_TIME_WEIGHTS,
  NIGHTLIFE_TIME_OF_DAY,
} from './activities.constants';
import {
  haversineKm,
  offsetWithinRadius,
  roundCoordinate,
  roundKm,
} from './geo';
import {
  intInRange,
  pick,
  pickWeighted,
  shuffle,
  streamFor,
  type Random,
} from './prng';

/**
 * Things to do, generated the same way stays are and priced far more simply.
 *
 * The one structural idea worth reading is the category assignment. **The first
 * eight activities in every destination are one per `INTERESTS` entry, in
 * order**, and only the last two are drawn. That is coverage by construction: a
 * traveller whose profile says `['art', 'sport']` cannot get an empty result,
 * whatever the seed, and the agent never has to explain that the catalogue
 * happens not to hold anything they like. Variety still comes from the seed —
 * the names, prices, districts, times and ratings all differ — but the *shape*
 * of the offer does not depend on luck.
 */

/** One activity as the inventory knows it, before any date is applied. */
export interface CatalogueActivity {
  id: string;
  destinationId: string;
  index: number;
  name: string;
  category: ActivityCategory;
  neighbourhood: string;
  lat: number;
  lon: number;
  distanceToCentreKm: number;
  /** Per person, in `CATALOGUE_CURRENCY`. Zero is legal — a viewpoint is free. */
  price: number;
  durationMinutes: number;
  timeOfDay: ActivityTimeOfDay;
  rating: number;
  indoor: boolean;
  highlights: string[];
  /** `0` Sunday … `6` Saturday, or `null` when it runs every day. */
  closedWeekday: number | null;
}

const ACTIVITY_ID = /^act_([a-z][a-z0-9-]*)_(\d{2})$/;

export function activityOptionId(destinationId: string, index: number): string {
  return `act_${destinationId}_${String(index).padStart(2, '0')}`;
}

/** The same re-resolution contract as a stay's id — see `catalogue.ts`. */
export function parseActivityOptionId(
  id: string,
): { destinationId: string; index: number } | null {
  const match = ACTIVITY_ID.exec(id);

  return match === null
    ? null
    : { destinationId: match[1] as string, index: Number(match[2]) };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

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
 * One activity, from its own stream.
 *
 * Draw order is a contract, exactly as in `catalogue.ts`: fixed, unconditional,
 * appended to rather than inserted into. The category is **not** drawn from this
 * stream for the first eight — it is decided by the index — which is why the
 * stream is seeded with the index and the category is a parameter.
 */
function generateActivity(
  destination: DestinationRecord,
  index: number,
  category: ActivityCategory,
  random: Random,
): CatalogueActivity {
  // 1 — neighbourhood
  const area = pick(random, destination.neighbourhoods);

  // 2 — name: two draws whatever the template turns out to be
  const template = pick(random, ACTIVITY_NAME_TEMPLATES[category]);
  const noun = pick(random, ACTIVITY_NOUNS[category]);

  // 3 — position: two draws
  const placed = offsetWithinRadius(
    area,
    ACTIVITY_OFFSET_MAX_M,
    random(),
    random(),
  );
  const lat = roundCoordinate(placed.lat);
  const lon = roundCoordinate(placed.lon);

  // 4 — price, scaled by the district's index the way a stay's base is
  const [priceMin, priceMax] = ACTIVITY_PRICE_BANDS[category];
  const price = Math.max(
    0,
    Math.round((priceMin + random() * (priceMax - priceMin)) * area.priceIndex),
  );

  // 5 — duration
  const [durationMin, durationMax] = ACTIVITY_DURATION_BANDS[category];
  const durationMinutes = intInRange(random, durationMin, durationMax);

  // 6 — time of day. Drawn unconditionally even for nightlife, which then
  //     overrides it: skipping the draw would shift every later value for that
  //     one category and make the streams category-dependent.
  const drawnTime = pickWeighted(
    random,
    ACTIVITY_TIMES_OF_DAY,
    ACTIVITY_TIME_WEIGHTS[category],
  );
  const timeOfDay =
    category === 'nightlife' ? NIGHTLIFE_TIME_OF_DAY : drawnTime;

  // 7 — rating
  const rating =
    Math.round(
      clamp(
        ACTIVITY_RATING_MIN +
          random() * (ACTIVITY_RATING_MAX - ACTIVITY_RATING_MIN),
        ACTIVITY_RATING_MIN,
        ACTIVITY_RATING_MAX,
      ) * 10,
    ) / 10;

  // 8 — indoors?
  const indoor = random() < ACTIVITY_INDOOR_PROBABILITY[category];

  // 9 — highlights: one shuffle
  const highlights = shuffle(random, ACTIVITY_HIGHLIGHTS[category]).slice(0, 2);

  // 10 — a closing day, and which one. Both drawn unconditionally.
  const closes = random() < ACTIVITY_CLOSED_DAY_PROBABILITY;
  const closedDay = pick(random, ACTIVITY_CLOSED_WEEKDAYS);

  return {
    id: activityOptionId(destination.id, index),
    destinationId: destination.id,
    index,
    name: renderName(template, area.name, noun),
    category,
    neighbourhood: area.name,
    lat,
    lon,
    distanceToCentreKm: roundKm(haversineKm(destination, { lat, lon })),
    price,
    durationMinutes,
    timeOfDay,
    rating,
    indoor,
    highlights,
    closedWeekday: closes ? closedDay : null,
  };
}

/** Suffixes repeats, exactly as `catalogue.ts` does and for the same reason. */
function dedupeNames(activities: CatalogueActivity[]): CatalogueActivity[] {
  const seen = new Map<string, number>();

  return activities.map((activity) => {
    const count = (seen.get(activity.name) ?? 0) + 1;

    seen.set(activity.name, count);

    return count === 1
      ? activity
      : { ...activity, name: `${activity.name} ${count}` };
  });
}

export function generateActivities(
  destination: DestinationRecord,
  seed: number,
): readonly CatalogueActivity[] {
  const activities = Array.from(
    { length: ACTIVITIES_PER_DESTINATION },
    (_, index) => {
      const random = streamFor([
        String(seed),
        'activity',
        destination.id,
        String(index),
      ]);

      // Drawn **unconditionally**, then used only past the guaranteed block.
      // The first `INTERESTS.length` activities are one per interest, in order —
      // coverage by construction — but skipping the draw for them would leave
      // the two groups on different stream positions, so every later value in
      // an activity would depend on whether its index happened to fall inside
      // the guaranteed block. That is the draw-order contract in `prng.ts`.
      const drawn = pick(random, INTERESTS);
      const category = INTERESTS[index] ?? drawn;

      return generateActivity(destination, index, category, random);
    },
  );

  return Object.freeze(
    dedupeNames(activities).map((activity) => Object.freeze(activity)),
  );
}

/** Memoised per `(seed, destinationId)` — the same key rule as `staysFor`. */
const CACHE = new Map<string, readonly CatalogueActivity[]>();

export function activitiesFor(
  destination: DestinationRecord,
  seed: number,
): readonly CatalogueActivity[] {
  const key = `${seed}:${destination.id}`;
  const cached = CACHE.get(key);

  if (cached) {
    return cached;
  }

  const activities = generateActivities(destination, seed);

  CACHE.set(key, activities);

  return activities;
}
