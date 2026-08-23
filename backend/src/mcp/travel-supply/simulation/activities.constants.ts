import type { ActivityCategory, ActivityTimeOfDay } from '../supply.schemas';

/**
 * What an activity is made of.
 *
 * Kept apart from `catalogue.constants.ts` because activities are a *smaller*
 * model on purpose, and the reduction is the interesting part: an activity's
 * price gets the season factor and the noise, and **not** the weekend, lead-time
 * or length-of-stay levers. A walking tour does not run a booking curve, does not
 * discount by the week, and does not cost more because the traveller booked it on
 * a Friday — copying the accommodation model onto it would produce dynamics
 * nobody could defend at a viva.
 */

/**
 * How many activities each destination has.
 *
 * Ten, and the first eight are **one per interest, by construction** — see
 * `activities.ts`. That is what guarantees a search filtered by any subset of
 * the traveller's interests can never come back empty, which a purely random
 * assignment could not promise. Coverage by construction, variety by seed.
 */
export const ACTIVITIES_PER_DESTINATION = 10;

/** How far from a neighbourhood centre an activity may sit. Wider than a stay. */
export const ACTIVITY_OFFSET_MAX_M = 1200;

/** Name templates per category. `{neighbourhood}` and `{noun}` are the slots. */
export const ACTIVITY_NAME_TEMPLATES: Record<
  ActivityCategory,
  readonly string[]
> = {
  food: ['{neighbourhood} {noun}', '{noun} in {neighbourhood}'],
  culture: ['{neighbourhood} {noun}', 'The {noun}'],
  history: ['{noun} of {neighbourhood}', '{neighbourhood} {noun}'],
  nature: ['{neighbourhood} {noun}', '{noun} walk'],
  nightlife: ['{neighbourhood} {noun}', '{noun} night'],
  art: ['{neighbourhood} {noun}', '{noun} studio visit'],
  shopping: ['{neighbourhood} {noun}', '{noun} run'],
  sport: ['{neighbourhood} {noun}', '{noun} session'],
};

export const ACTIVITY_NOUNS: Record<ActivityCategory, readonly string[]> = {
  food: ['food walk', 'market tour', 'tasting', 'cooking class', 'wine hour'],
  culture: ['museum tour', 'city walk', 'concert', 'theatre evening'],
  history: ['old town walk', 'fortress tour', 'ruins visit', 'crypt tour'],
  nature: ['park walk', 'river path', 'hill climb', 'garden visit'],
  nightlife: ['bar crawl', 'live set', 'rooftop', 'jazz cellar'],
  art: ['gallery walk', 'street-art tour', 'print workshop', 'ceramics class'],
  shopping: ['market', 'design quarter', 'vintage walk', 'craft shops'],
  sport: ['bike tour', 'kayak trip', 'running route', 'climbing hall'],
};

/** Two at most — the card shows less than a stay's, because it says less. */
export const ACTIVITY_HIGHLIGHTS: Record<ActivityCategory, readonly string[]> =
  {
    food: [
      'Small group',
      'Tastings included',
      'Local guide',
      'Vegetarian option',
    ],
    culture: ['Skip the queue', 'English guide', 'Audio guide', 'Small group'],
    history: ['Local historian', 'Skip the queue', 'Two hours', 'Small group'],
    nature: ['Easy pace', 'Shade most of the way', 'Free', 'Good for families'],
    nightlife: ['Entry included', 'Late finish', 'Local crowd', 'One drink'],
    art: [
      'Working studio',
      'Materials included',
      'Small group',
      'Take it home',
    ],
    shopping: ['Independent shops', 'Cash-friendly', 'Local makers', 'Free'],
    sport: ['Equipment included', 'Beginners welcome', 'Instructor', 'Showers'],
  };

/** Price bands per category, per person, in `CATALOGUE_CURRENCY`. Zero is legal. */
export const ACTIVITY_PRICE_BANDS: Record<
  ActivityCategory,
  readonly [number, number]
> = {
  food: [25, 75],
  culture: [10, 40],
  history: [8, 35],
  nature: [0, 20],
  nightlife: [12, 45],
  art: [15, 55],
  shopping: [0, 25],
  sport: [18, 60],
};

/** Duration bands in minutes. */
export const ACTIVITY_DURATION_BANDS: Record<
  ActivityCategory,
  readonly [number, number]
> = {
  food: [120, 210],
  culture: [60, 150],
  history: [75, 150],
  nature: [60, 240],
  nightlife: [120, 300],
  art: [90, 180],
  shopping: [60, 150],
  sport: [60, 180],
};

/**
 * Time-of-day weights per category, in the order of `ACTIVITY_TIMES_OF_DAY`.
 *
 * Nightlife is the one that is not a weighting at all — see `activities.ts`,
 * where it is forced. Everything else leans rather than insists, because a museum
 * in the evening is unusual and not impossible.
 */
export const ACTIVITY_TIME_WEIGHTS: Record<
  ActivityCategory,
  readonly number[]
> = {
  food: [0.2, 0.3, 0.5],
  culture: [0.4, 0.5, 0.1],
  history: [0.5, 0.4, 0.1],
  nature: [0.5, 0.4, 0.1],
  nightlife: [0, 0, 1],
  art: [0.3, 0.5, 0.2],
  shopping: [0.3, 0.6, 0.1],
  sport: [0.5, 0.35, 0.15],
};

/** The time nightlife always runs at. Not a weighting — a fact. */
export const NIGHTLIFE_TIME_OF_DAY: ActivityTimeOfDay = 'evening';

/**
 * How likely an activity of each category is to be indoors.
 *
 * A probability rather than a flag, because most categories genuinely go both
 * ways — a food walk is outdoors, a cooking class is not. This is the field the
 * model can pair with the weather tool, so it is worth its own table.
 */
export const ACTIVITY_INDOOR_PROBABILITY: Record<ActivityCategory, number> = {
  food: 0.4,
  culture: 0.8,
  history: 0.35,
  nature: 0.02,
  nightlife: 0.75,
  art: 0.85,
  shopping: 0.5,
  sport: 0.3,
};

/** How likely an activity is shut one day a week, and the days it may be shut. */
export const ACTIVITY_CLOSED_DAY_PROBABILITY = 0.25;

/** Monday and Tuesday — the days European museums and galleries actually close. */
export const ACTIVITY_CLOSED_WEEKDAYS = [1, 2] as const;

export const ACTIVITY_RATING_MIN = 3.4;
export const ACTIVITY_RATING_MAX = 4.9;
