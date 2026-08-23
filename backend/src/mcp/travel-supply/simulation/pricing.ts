import { daysBetween, monthOf, nightOfWeek, parseIsoDate } from './calendar';
import {
  LEAD_TIME_BANDS,
  LENGTH_OF_STAY_DISCOUNT_PER_NIGHT,
  LENGTH_OF_STAY_MIN_MULTIPLIER,
  MIN_PRICE_PER_NIGHT,
  PRICE_MULTIPLIER_MAX,
  PRICE_MULTIPLIER_MIN,
  PRICE_NOISE_SPREAD,
  SEASON_LOW_MULTIPLIER,
  SEASON_PEAK_MULTIPLIER,
  SEASON_SHOULDER_MULTIPLIER,
  WEEKEND_MULTIPLIER_BY_DAY,
} from './pricing.constants';

/**
 * What a stay costs, and why.
 *
 * **Pure, and it draws nothing.** The seeded noise arrives as a number the caller
 * has already drawn, so this module can be tested one factor at a time with no
 * generator in the way — which is what makes the mutation tests in
 * `pricing.spec.ts` surgical rather than "change something, watch the suite go
 * red". It also reads no clock: `now` is a parameter, per `calendar.ts`.
 *
 * The model is `base × season × weekend × leadTime × lengthOfStay × noise`,
 * clamped, rounded **once**, and the constants file explains every number in it.
 */

/** Where a month sits relative to a destination's peak. */
function isAdjacentMonth(month: number, peak: number): boolean {
  // 12 and 1 are adjacent; the modulo is what makes a December–January peak
  // behave like any other run rather than splitting at the year boundary.
  const distance = Math.abs(month - peak);

  return Math.min(distance, 12 - distance) === 1;
}

/** Peak inside the destination's own months, shoulder beside them, low elsewhere. */
export function seasonFactor(
  month: number,
  peakMonths: readonly number[],
): number {
  if (peakMonths.includes(month)) {
    return SEASON_PEAK_MULTIPLIER;
  }

  if (peakMonths.some((peak) => isAdjacentMonth(month, peak))) {
    return SEASON_SHOULDER_MULTIPLIER;
  }

  return SEASON_LOW_MULTIPLIER;
}

/**
 * The mean day-of-week multiplier over the nights of the stay.
 *
 * A mean rather than the arrival day's value, so a three-night stay that spans a
 * weekend prices between a weekday and a weekend one — which is what the card's
 * `pricePerNight` claims to be.
 */
export function weekendFactor(checkIn: string, nights: number): number {
  let total = 0;

  for (let night = 0; night < nights; night += 1) {
    const day = nightOfWeek(checkIn, night);

    total += day === null ? 1 : (WEEKEND_MULTIPLIER_BY_DAY[day] ?? 1);
  }

  return nights > 0 ? total / nights : 1;
}

/**
 * The booking curve.
 *
 * `daysBetween` flattens both ends to UTC midnight, so this is a step function of
 * the *day* rather than of the moment — the whole reason `calendar.ts` exists.
 * A check-in already past clamps to the closest band rather than falling off the
 * table; the source refuses a past date before it ever reaches here, and this is
 * the second line of defence.
 */
export function leadTimeFactor(now: Date, checkIn: string): number {
  const arrival = parseIsoDate(checkIn);

  if (arrival === null) {
    return 1;
  }

  const daysAhead = Math.max(daysBetween(now, arrival), 0);

  return (
    LEAD_TIME_BANDS.find((band) => daysAhead <= band.maxDaysAhead)
      ?.multiplier ?? 1
  );
}

/** The weekly rate as a taper: 1.5 % off each night past the first, floored. */
export function lengthOfStayFactor(nights: number): number {
  const taper = 1 - LENGTH_OF_STAY_DISCOUNT_PER_NIGHT * Math.max(nights - 1, 0);

  return Math.max(taper, LENGTH_OF_STAY_MIN_MULTIPLIER);
}

/** A draw in `[0, 1)` mapped onto `1 ± PRICE_NOISE_SPREAD`. */
export function noiseFactor(draw: number): number {
  return 1 + (draw * 2 - 1) * PRICE_NOISE_SPREAD;
}

export interface PriceQuote {
  /** Integer, in `CATALOGUE_CURRENCY`'s major unit. */
  pricePerNight: number;
  /** Always exactly `pricePerNight × nights` — see the note in `quotePrice`. */
  total: number;
  /**
   * Season × lead time.
   *
   * Returned rather than recomputed by the caller, because the sold-out roll uses
   * it: **the same two levers that raise the price raise the chance the room is
   * gone.** That is the real revenue-management relationship, and having one
   * number for it is what stops the price model and the availability model
   * drifting apart.
   */
  demandIndex: number;
  factors: {
    season: number;
    weekend: number;
    leadTime: number;
    lengthOfStay: number;
    noise: number;
  };
}

export interface PriceQuoteInput {
  /** The stay's own per-night base, before any lever. */
  basePricePerNight: number;
  checkIn: string;
  nights: number;
  /** From `SupplyContext.now`. Never read from the runtime here. */
  now: Date;
  peakMonths: readonly number[];
  /** A draw in `[0, 1)`, already taken from the quote stream by the caller. */
  noiseDraw: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/**
 * The whole model, in one place.
 *
 * **Rounded exactly once, and `total` is derived from the rounded figure.**
 * Pricing each night separately and summing would give a card reading "88 a
 * night, 3 nights, 265 total", which reads as a bug when it is said out loud in a
 * demo — and the card carries both numbers, so a reader will multiply. One
 * rounding is the only arrangement where the arithmetic on the card is true.
 */
export function quotePrice(input: PriceQuoteInput): PriceQuote {
  const month = monthOf(input.checkIn);

  const season = month === null ? 1 : seasonFactor(month, input.peakMonths);
  const weekend = weekendFactor(input.checkIn, input.nights);
  const leadTime = leadTimeFactor(input.now, input.checkIn);
  const lengthOfStay = lengthOfStayFactor(input.nights);
  const noise = noiseFactor(input.noiseDraw);

  const multiplier = clamp(
    season * weekend * leadTime * lengthOfStay * noise,
    PRICE_MULTIPLIER_MIN,
    PRICE_MULTIPLIER_MAX,
  );

  const pricePerNight = Math.max(
    MIN_PRICE_PER_NIGHT,
    Math.round(input.basePricePerNight * multiplier),
  );

  return {
    pricePerNight,
    total: pricePerNight * input.nights,
    demandIndex: season * leadTime,
    factors: { season, weekend, leadTime, lengthOfStay, noise },
  };
}
