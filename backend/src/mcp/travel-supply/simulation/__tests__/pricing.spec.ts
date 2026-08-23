import { addDays, daysBetween, parseIsoDate, utcMidnight } from '../calendar';
import {
  LENGTH_OF_STAY_MIN_MULTIPLIER,
  MIN_PRICE_PER_NIGHT,
  PRICE_MULTIPLIER_MAX,
  PRICE_MULTIPLIER_MIN,
  SEASON_LOW_MULTIPLIER,
  SEASON_PEAK_MULTIPLIER,
  SEASON_SHOULDER_MULTIPLIER,
} from '../pricing.constants';
import {
  leadTimeFactor,
  lengthOfStayFactor,
  noiseFactor,
  quotePrice,
  seasonFactor,
  weekendFactor,
} from '../pricing';

/**
 * The four revenue-management levers, one at a time.
 *
 * This file is only writable because `pricing.ts` is pure and takes both the
 * clock and the noise draw as parameters. That is what lets each claim below be a
 * **single-variable experiment** — and the most important one, "closer arrival
 * costs more", is *only* expressible that way: moving `checkIn` to bring the stay
 * nearer would change the day of the week, the month and the noise stream at the
 * same time, so the honest test holds `checkIn` still and moves `now`. Every
 * claim was proven to fail before it was kept, and each names its mutation.
 *
 * Dates in here are chosen, not arbitrary. 2026-10-09 is a Friday and 2026-10-07
 * a Wednesday — asserted below rather than trusted, because a spec built on a
 * mis-remembered weekday passes for the wrong reason.
 */

const PEAK_MONTHS = [6, 7, 8] as const;

/** A fixed noise draw of 0.5 is exactly neutral — `noiseFactor(0.5) === 1`. */
const NEUTRAL = 0.5;

const quote = (overrides: Partial<Parameters<typeof quotePrice>[0]> = {}) =>
  quotePrice({
    basePricePerNight: 100,
    checkIn: '2026-10-07',
    nights: 2,
    now: new Date('2026-08-23T10:00:00.000Z'),
    peakMonths: PEAK_MONTHS,
    noiseDraw: NEUTRAL,
    ...overrides,
  });

describe('the calendar the levers are built on', () => {
  it('reads the weekdays this file depends on', () => {
    // 5 is Friday, 3 is Wednesday. If this ever fails, every weekend claim below
    // is meaningless rather than merely wrong.
    expect(parseIsoDate('2026-10-09')?.getUTCDay()).toBe(5);
    expect(parseIsoDate('2026-10-07')?.getUTCDay()).toBe(3);
  });

  it('rejects a date that is not a real day', () => {
    // Date.UTC would roll this forward to 3 March. A catalogue that answers for a
    // date the traveller did not name is worse than one that answers for none.
    expect(parseIsoDate('2026-02-31')).toBeNull();
    expect(parseIsoDate('not-a-date')).toBeNull();
  });

  it('counts whole UTC midnights, not elapsed time', () => {
    const late = new Date('2026-08-23T23:30:00.000Z');
    const early = new Date('2026-08-23T00:30:00.000Z');

    expect(daysBetween(late, parseIsoDate('2026-09-01')!)).toBe(
      daysBetween(early, parseIsoDate('2026-09-01')!),
    );
  });

  it('addDays and utcMidnight stay on the same instant grid', () => {
    const midnight = utcMidnight(new Date('2026-08-23T17:45:00.000Z'));

    expect(midnight.toISOString()).toBe('2026-08-23T00:00:00.000Z');
    expect(addDays(midnight, 9).toISOString()).toBe('2026-09-01T00:00:00.000Z');
  });
});

describe('seasonFactor', () => {
  it('is peak inside the destination’s own months', () => {
    expect(seasonFactor(7, PEAK_MONTHS)).toBe(SEASON_PEAK_MULTIPLIER);
  });

  it('is shoulder in the month beside a peak', () => {
    expect(seasonFactor(5, PEAK_MONTHS)).toBe(SEASON_SHOULDER_MULTIPLIER);
    expect(seasonFactor(9, PEAK_MONTHS)).toBe(SEASON_SHOULDER_MULTIPLIER);
  });

  it('is low elsewhere', () => {
    expect(seasonFactor(2, PEAK_MONTHS)).toBe(SEASON_LOW_MULTIPLIER);
  });

  it('treats December and January as adjacent', () => {
    // A winter-peak destination must not have its season split at the year
    // boundary, which a plain |a − b| would do.
    expect(seasonFactor(11, [12])).toBe(SEASON_SHOULDER_MULTIPLIER);
    expect(seasonFactor(1, [12])).toBe(SEASON_SHOULDER_MULTIPLIER);
  });
});

describe('weekendFactor', () => {
  it('prices a Friday night above a Wednesday night', () => {
    expect(weekendFactor('2026-10-09', 1)).toBeGreaterThan(
      weekendFactor('2026-10-07', 1),
    );
  });

  it('averages across the nights of a stay that spans a weekend', () => {
    const spanning = weekendFactor('2026-10-08', 3); // Thu, Fri, Sat

    expect(spanning).toBeGreaterThan(weekendFactor('2026-10-08', 1));
    expect(spanning).toBeLessThan(weekendFactor('2026-10-09', 1));
  });
});

describe('leadTimeFactor', () => {
  it('charges more the closer the arrival is', () => {
    const checkIn = '2026-10-09';

    const far = leadTimeFactor(new Date('2026-06-01T00:00:00.000Z'), checkIn);
    const near = leadTimeFactor(new Date('2026-10-07T00:00:00.000Z'), checkIn);

    expect(near).toBeGreaterThan(far);
  });

  it('is a step function of the day, not of the moment', () => {
    // The claim the whole `calendar.ts` module exists for: a price may not drift
    // while the traveller is reading the cards that quoted it.
    //
    // The date is chosen to sit **on a band boundary** — 2026-09-25 is exactly
    // 14 days before the check-in, and the bands break at 13. A day in the
    // middle of a band would pass this test under a millisecond-based lead time
    // too, which is how a spec ends up green for the wrong reason.
    const checkIn = '2026-10-09';

    expect(leadTimeFactor(new Date('2026-09-25T00:30:00.000Z'), checkIn)).toBe(
      leadTimeFactor(new Date('2026-09-25T23:30:00.000Z'), checkIn),
    );
  });

  it('clamps a check-in already in the past to the closest band', () => {
    expect(
      leadTimeFactor(new Date('2026-10-20T00:00:00.000Z'), '2026-10-09'),
    ).toBe(leadTimeFactor(new Date('2026-10-09T00:00:00.000Z'), '2026-10-09'));
  });
});

describe('lengthOfStayFactor', () => {
  it('tapers with each additional night', () => {
    expect(lengthOfStayFactor(2)).toBeLessThan(lengthOfStayFactor(1));
    expect(lengthOfStayFactor(7)).toBeLessThan(lengthOfStayFactor(4));
  });

  it('is floored, so a month is not given away', () => {
    expect(lengthOfStayFactor(30)).toBe(LENGTH_OF_STAY_MIN_MULTIPLIER);
  });
});

describe('noiseFactor', () => {
  it('is neutral at the midpoint and symmetric at the ends', () => {
    expect(noiseFactor(0.5)).toBeCloseTo(1, 10);
    expect(noiseFactor(0) + noiseFactor(1)).toBeCloseTo(2, 10);
  });
});

describe('quotePrice', () => {
  it('charges more for a peak month than the same dates off peak', () => {
    const peak = quote({ checkIn: '2026-07-08', peakMonths: [7] });
    const low = quote({ checkIn: '2026-07-08', peakMonths: [1] });

    expect(peak.pricePerNight).toBeGreaterThan(low.pricePerNight);
  });

  it('charges more for a closer arrival on a peak month, dates held fixed', () => {
    // The single-variable experiment: `checkIn` does not move, only `now`.
    const checkIn = '2026-07-10';
    const far = quote({
      checkIn,
      peakMonths: [7],
      now: new Date('2026-04-01T09:00:00.000Z'),
    });
    const near = quote({
      checkIn,
      peakMonths: [7],
      now: new Date('2026-07-08T09:00:00.000Z'),
    });

    expect(far.factors.season).toBe(SEASON_PEAK_MULTIPLIER);
    expect(near.factors.season).toBe(SEASON_PEAK_MULTIPLIER);
    expect(near.pricePerNight).toBeGreaterThan(far.pricePerNight);
  });

  it('always reports a total that is the nightly price times the nights', () => {
    for (const nights of [1, 2, 3, 5, 7, 14, 30]) {
      const result = quote({ nights });

      expect(result.total).toBe(result.pricePerNight * nights);
    }
  });

  it('answers an integer at or above the floor', () => {
    const result = quote({ basePricePerNight: 4, noiseDraw: 0 });

    expect(Number.isInteger(result.pricePerNight)).toBe(true);
    expect(result.pricePerNight).toBeGreaterThanOrEqual(MIN_PRICE_PER_NIGHT);
  });

  it('clamps the combined multiplier at both ends', () => {
    // Every lever pushed the same way at once. Without the clamp the product
    // leaves the band, and a demo shows a number a reader would not believe.
    const hottest = quote({
      checkIn: '2026-07-10', // a Friday in a peak month
      nights: 1,
      peakMonths: [7],
      now: new Date('2026-07-09T00:00:00.000Z'),
      noiseDraw: 1,
    });
    const coldest = quote({
      checkIn: '2026-02-03', // a Tuesday, off peak
      nights: 30,
      peakMonths: [7],
      now: new Date('2025-06-01T00:00:00.000Z'),
      noiseDraw: 0,
    });

    const combined = (result: ReturnType<typeof quote>) =>
      result.factors.season *
      result.factors.weekend *
      result.factors.leadTime *
      result.factors.lengthOfStay *
      result.factors.noise;

    expect(combined(hottest)).toBeGreaterThan(PRICE_MULTIPLIER_MAX);
    expect(hottest.pricePerNight).toBe(Math.round(100 * PRICE_MULTIPLIER_MAX));

    expect(combined(coldest)).toBeLessThan(PRICE_MULTIPLIER_MIN);
    expect(coldest.pricePerNight).toBe(Math.round(100 * PRICE_MULTIPLIER_MIN));
  });

  it('reports a demand index that is season times lead time', () => {
    // Not decoration: the sold-out roll multiplies by it, which is what keeps
    // "the dates that cost more are the dates that sell out" true by construction.
    const result = quote({ checkIn: '2026-07-10', peakMonths: [7] });

    expect(result.demandIndex).toBeCloseTo(
      result.factors.season * result.factors.leadTime,
      10,
    );
  });
});
