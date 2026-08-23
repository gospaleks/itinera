import type { StayKind } from '../supply.schemas';

/**
 * The shape of the inventory and the words it is built from.
 *
 * Separate from `pricing.constants.ts` on purpose: that file is the simulation's
 * *economic* model, this one is its *content*. Putting "why 800 m" beside "why
 * 1.18 on a Friday" would give both a heading that explains neither.
 *
 * Same rule as every other constants file here — none of this is configuration.
 * `SEED` is the only thing a deployment turns, and turning it re-rolls the
 * catalogue rather than changing how it is shaped.
 */

/**
 * How many stays each destination has.
 *
 * Twelve for four cards. The ranking needs enough to have rejected something —
 * a search that returns everything it knows is a list, not a search — and enough
 * that the sold-out and minimum-stay rolls have somewhere to land without
 * emptying the result. It is also small enough that generating a destination on
 * first use costs nothing measurable, which is what lets the memo be a
 * convenience rather than a requirement.
 */
export const STAYS_PER_DESTINATION = 12;

/**
 * How far from its neighbourhood's centre a stay may be placed.
 *
 * 800 m is roughly the walkable radius of a European city district, so a stay
 * that claims to be in Alfama is in Alfama. Larger and the neighbourhood label
 * stops meaning anything; smaller and twelve properties pile onto one address.
 */
export const COORDINATE_OFFSET_MAX_M = 800;

/**
 * How likely each kind is, in the order of `STAY_KINDS`.
 *
 * Hotel-heavy, because a mixed result set reads as a real search while an even
 * split reads as a demo of the enum.
 */
export const STAY_KIND_WEIGHTS = [0.45, 0.35, 0.2] as const;

/**
 * Templates a name is built from, per kind. `{neighbourhood}` and `{noun}` are
 * the only slots.
 *
 * **Using the real district name as a slot is what makes a synthetic name
 * plausible in every city at once** — "Alfama Suites", "Vračar Loft", "Malá
 * Strana Rooms". A fixed invented vocabulary produces "Casa Verde" in Prague,
 * and one wrong-sounding name undoes the impression the whole catalogue is for.
 */
export const STAY_NAME_TEMPLATES: Record<StayKind, readonly string[]> = {
  hotel: ['Hotel {noun}', '{neighbourhood} {noun}', 'The {noun}'],
  apartment: ['{neighbourhood} {noun}', '{noun} Apartments'],
  hostel: ['{neighbourhood} {noun}', '{noun} Hostel'],
};

/** The nouns those templates draw on. Deliberately pan-European and plain. */
export const STAY_NOUNS: Record<StayKind, readonly string[]> = {
  hotel: [
    'Palace',
    'Central',
    'Grand',
    'Residence',
    'Court',
    'Garden',
    'Plaza',
    'Astoria',
    'Continental',
    'Metropol',
  ],
  apartment: [
    'Loft',
    'Studio',
    'Suites',
    'Residences',
    'Terrace',
    'Attic',
    'Courtyard',
    'Rooms',
  ],
  hostel: ['Backpackers', 'Bunk', 'Nomad', 'Corner', 'Social', 'Traveller'],
};

/**
 * The two or three lines a card shows under the name.
 *
 * Capped at three by `StayOptionCardSchema` because the suspend payload is
 * persisted and replayed on every later turn of the conversation. These are
 * facilities rather than adjectives: "Full kitchen" is something the traveller
 * can act on, "Charming" is something the model would have written itself.
 */
export const STAY_HIGHLIGHTS: Record<StayKind, readonly string[]> = {
  hotel: [
    'Breakfast included',
    'Airport shuttle',
    'Rooftop bar',
    'Fitness room',
    'Late checkout',
    '24-hour reception',
  ],
  apartment: [
    'Full kitchen',
    'Washing machine',
    'Balcony',
    'Two bedrooms',
    'Workspace',
    'Self check-in',
  ],
  hostel: [
    'Free breakfast',
    'Shared kitchen',
    'Lockers',
    'Common room',
    'Laundry',
    'Bike hire',
  ],
};

/** How many of those a stay carries, before the derived one below. */
export const STAY_HIGHLIGHT_COUNT = 2;

/** Added when the stay is inside this many kilometres of the city centre. */
export const WALKABLE_TO_CENTRE_KM = 1;

/** The one highlight that is derived rather than drawn — see above. */
export const WALKABLE_HIGHLIGHT = 'Walking distance to the centre';

/**
 * Minimum-stay weights for 1, 2 and 3 nights, per kind.
 *
 * Apartments enforce a minimum far more often than hotels do, and hostels almost
 * never — which is what makes `minimum_stay` a failure case a traveller
 * recognises rather than a random flag.
 */
export const MINIMUM_NIGHTS_WEIGHTS: Record<StayKind, readonly number[]> = {
  hotel: [0.85, 0.12, 0.03],
  apartment: [0.4, 0.4, 0.2],
  hostel: [0.95, 0.05, 0],
};

/** Capacities a stay of each kind may have. Filters a search by `guests`. */
export const MAX_GUESTS: Record<StayKind, readonly number[]> = {
  hotel: [2, 2, 3, 4],
  apartment: [2, 4, 4, 6],
  hostel: [1, 2, 2, 4],
};

// ─── rating ────────────────────────────────────────────────────────

/**
 * Ratings are **correlated with price**, not drawn freely.
 *
 * A 4.9 hostel sitting beside a 3.1 luxury hotel makes the ranking meaningless
 * and makes the catalogue read as noise: the traveller cannot tell which of four
 * cards is the good one, which is precisely the judgement the cards exist to
 * support. So a stay's position within its destination's band tilts its rating,
 * and a jitter keeps it from being a function of the price.
 */
export const RATING_BASE = 3.9;

/** Per kind, on top of the base. Small — a good hostel beats a poor hotel. */
export const RATING_KIND_BONUS: Record<StayKind, number> = {
  hotel: 0.1,
  apartment: 0.15,
  hostel: -0.05,
};

/** How much the position within the price band moves the rating, end to end. */
export const RATING_PRICE_SPREAD = 0.6;

/** The seeded residual, ±. */
export const RATING_JITTER = 0.3;

/**
 * The rating is clamped into this band, and **never reaches 5.0**.
 *
 * Real listing distributions are left-truncated — nobody keeps a 2.0 listed —
 * and a perfect score reads as fabricated to anyone who has used a booking site.
 */
export const RATING_MIN = 3.0;
export const RATING_MAX = 4.9;
