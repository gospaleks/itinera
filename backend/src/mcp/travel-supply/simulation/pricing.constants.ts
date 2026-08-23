/**
 * The levers that move a simulated price, and the reason each number is the
 * number it is.
 *
 * The same rule as `travel-supply.constants.ts`: none of these is an environment
 * variable, because no deployment could be *right* to change them — they are the
 * simulation's stated model, and a thesis that cites a price has to be able to
 * cite the model that produced it. `SEED` is the only thing a deployment may
 * turn (`env.schema.ts`), and turning it re-rolls the catalogue rather than
 * changing how it behaves.
 *
 * The four factors are the standard revenue-management levers every hotel
 * pricing primer lists — **season, day of week, booking curve, length of stay** —
 * and that is the point of using them rather than inventing dynamics: at a
 * defence, "why does this price move" has an answer from the literature rather
 * than from this repository. A fifth term, seeded noise, stands for the residual
 * a real market has and a table does not.
 *
 * They combine multiplicatively over a per-night base, and the product is
 * clamped. Nothing here is calibrated against real data and the plan never
 * claimed it was; the values are defensible starting points, and the *shape* is
 * what the thesis argues for.
 */

/** ISO 4217 the catalogue quotes in. See `CATALOGUE_CURRENCY`'s note below. */
export const CATALOGUE_CURRENCY = 'EUR';

// ─── season ────────────────────────────────────────────────────────

/**
 * A month inside the destination's own `peakMonths`.
 *
 * Classified per destination rather than from a fixed northern-hemisphere curve,
 * because Athens and Ljubljana do not peak together and a single curve would
 * make one of them wrong. 1.25 is a modest peak: city-break destinations do not
 * double in August the way a beach resort does.
 */
export const SEASON_PEAK_MULTIPLIER = 1.25;

/** A month adjacent to a peak month. The reference level — the base *is* shoulder. */
export const SEASON_SHOULDER_MULTIPLIER = 1.0;

/**
 * Everything else.
 *
 * 18 % below shoulder, inside the 10–20 % band the plan's §5 names as the
 * defensible default for an off-season discount.
 */
export const SEASON_LOW_MULTIPLIER = 0.82;

// ─── day of week ───────────────────────────────────────────────────

/**
 * Indexed by `getUTCDay()` of the night — Sunday `0` … Saturday `6`.
 *
 * **Leisure-shaped, deliberately.** Friday and Saturday nights carry the
 * premium and Monday–Wednesday is the trough, which is the curve of a
 * city-break market. A business-travel city inverts it exactly, and a catalogue
 * covering both would need a per-destination profile — noted, not built, because
 * every destination here is a city break.
 *
 * A night is attributed to the day it *begins*.
 */
export const WEEKEND_MULTIPLIER_BY_DAY = [
  0.96, // Sunday
  0.94, // Monday
  0.94, // Tuesday
  0.96, // Wednesday
  1.0, // Thursday
  1.18, // Friday
  1.16, // Saturday
] as const;

// ─── lead time ─────────────────────────────────────────────────────

/**
 * The booking curve: how far ahead the stay is booked.
 *
 * The first band whose `maxDaysAhead` is at least the days remaining wins, so the
 * table must stay sorted ascending. Close-in dates carry a premium because the
 * cheap inventory is gone by then; a booking made three months out gets the
 * early-bird discount. This is the one clock-dependent factor in the whole
 * model, which is why `calendar.ts` quantises its input to whole UTC midnights —
 * without that, a price would drift while the traveller reads the cards that
 * quoted it.
 */
export const LEAD_TIME_BANDS = [
  { maxDaysAhead: 2, multiplier: 1.22 },
  { maxDaysAhead: 6, multiplier: 1.12 },
  { maxDaysAhead: 13, multiplier: 1.05 },
  { maxDaysAhead: 29, multiplier: 1.0 },
  { maxDaysAhead: 89, multiplier: 0.95 },
  { maxDaysAhead: Number.POSITIVE_INFINITY, multiplier: 0.92 },
] as const;

// ─── length of stay ────────────────────────────────────────────────

/**
 * The weekly rate, expressed as a per-night taper rather than a bracket table.
 *
 * 1.5 % off each night beyond the first, so two nights is 1.5 % down and a week
 * is 9 % down — a smooth curve rather than a cliff at seven nights, which is
 * what a traveller comparing 6 and 7 nights would otherwise see.
 */
export const LENGTH_OF_STAY_DISCOUNT_PER_NIGHT = 0.015;

/** The floor of that taper, reached at nine nights. Nobody gives a month away. */
export const LENGTH_OF_STAY_MIN_MULTIPLIER = 0.88;

// ─── noise ─────────────────────────────────────────────────────────

/**
 * ±6 % of seeded residual.
 *
 * Small on purpose: large enough that four options for one query do not read as
 * four evaluations of one formula, small enough that it never overwhelms a lever
 * the demo is trying to show. Seeded, so it is reproducible — the whole
 * distinction between this and a mock.
 */
export const PRICE_NOISE_SPREAD = 0.06;

// ─── clamps ────────────────────────────────────────────────────────

/**
 * The product of every factor is clamped into this band before it meets the base.
 *
 * Not defensive programming — the bands above *can* stack. A peak-season Friday
 * booked two days out with a high noise draw reaches ≈1.9, and the floor and
 * ceiling are what stop a demo showing a number a reader would not believe from
 * a place they have heard of.
 */
export const PRICE_MULTIPLIER_MIN = 0.7;
export const PRICE_MULTIPLIER_MAX = 1.9;

/** No stay is ever quoted below this, whatever the levers say. */
export const MIN_PRICE_PER_NIGHT = 10;

// ─── availability ──────────────────────────────────────────────────

/**
 * The demand-neutral chance that a stay is gone for the requested dates.
 *
 * A catalogue that always says yes teaches the agent nothing and demonstrates
 * nothing (`00-project-overview.md` §5), so roughly one option in eight is
 * unavailable at neutral demand. Scaled by the *same* demand index that raises
 * the price — season × lead time — because that is the real relationship and it
 * is one sentence at a defence: the dates that cost more are the dates that sell
 * out.
 */
export const SOLD_OUT_BASE_PROBABILITY = 0.12;

/**
 * The ceiling on that scaling.
 *
 * Without it, a peak-season weekend booked tomorrow would roll ~34 % and a search
 * could plausibly come back with nothing to show. A demo whose failure case is
 * "no results" is worse than one whose failure case is "three of these four are
 * fine".
 */
export const SOLD_OUT_MAX_PROBABILITY = 0.45;
