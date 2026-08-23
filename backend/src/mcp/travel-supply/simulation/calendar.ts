/**
 * Calendar arithmetic for the catalogue, in UTC and nowhere else.
 *
 * A small file with one job, and the job is a trap rather than a convenience.
 *
 * **Nothing in `simulation/` may read the wall clock.** `new Date()` and
 * `Date.now()` are forbidden here by a static scan in
 * `__tests__/supply-boundaries.spec.ts`, for the same reason `Math.random` is:
 * a catalogue whose answers depend on when it was asked is not reproducible, its
 * specs are not deterministic, and a demo cannot be frozen. The current time
 * arrives as `SupplyContext.now`, injected by the caller, and every date
 * comparison in the simulation goes through this module.
 *
 * **And the comparison is quantised to whole UTC midnights.** That is the second
 * reason the file exists. Lead time — how far ahead a stay is booked — is the one
 * clock-dependent term in the price, so if it were computed from a raw
 * millisecond difference the price would drift *continuously*: a search at 23:00
 * and one at 01:00 the next morning would land in different bands, and worse, a
 * price could move while the traveller is reading the four cards that quoted it.
 * Flooring to midnights makes that impossible within a day, which is what turns
 * stage 3's re-check on resume into a confirmation rather than a lottery.
 *
 * Dates cross the supply boundary as `YYYY-MM-DD` strings, never as `Date`
 * (`supply.schemas.ts`), so every parser here takes one.
 */

/** Milliseconds in a day. UTC has no daylight saving, which is why this is safe. */
const MS_PER_DAY = 86_400_000;

const ISO_DATE_PARTS = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A `YYYY-MM-DD` string as UTC midnight, or `null` if it is not one.
 *
 * Built with `Date.UTC` from the three parts rather than handed to
 * `new Date(iso)`. The one-argument constructor *does* treat a bare date as UTC
 * per the specification, but it also silently accepts a dozen other shapes and
 * falls back to implementation-defined parsing for anything it does not
 * recognise — so an input the regex would have rejected becomes a plausible
 * wrong date instead of a `null`. Explicit parts remove the question.
 *
 * `null` rather than a throw: this is reached from a source that must never
 * throw, and the callers already treat an unparseable date as "no results".
 */
export function parseIsoDate(iso: string): Date | null {
  const match = ISO_DATE_PARTS.exec(iso);

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  // Rejects 2026-02-31, which `Date.UTC` would roll forward to 3 March. A
  // catalogue that answers for a date the traveller did not name is worse than
  // one that answers for none.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

/** The UTC midnight the given instant falls in. The only reader of `now`. */
export function utcMidnight(at: Date): Date {
  return new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()),
  );
}

/** The same date, `days` later. Negative values go backwards. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/**
 * Whole days from one instant to another, both flattened to UTC midnight first.
 *
 * The flattening is the point — see the file comment. `Math.round` rather than
 * `Math.floor` on the quotient because both operands are already exact
 * midnights, so the quotient is an integer up to floating-point noise.
 */
export function daysBetween(from: Date, to: Date): number {
  return Math.round(
    (utcMidnight(to).getTime() - utcMidnight(from).getTime()) / MS_PER_DAY,
  );
}

/** `0` Sunday … `6` Saturday, for the `n`th night of a stay beginning on `iso`. */
export function nightOfWeek(iso: string, offsetDays = 0): number | null {
  const date = parseIsoDate(iso);

  return date === null ? null : addDays(date, offsetDays).getUTCDay();
}

/** `1`–`12`, or `null` for an unparseable date. */
export function monthOf(iso: string): number | null {
  const date = parseIsoDate(iso);

  return date === null ? null : date.getUTCMonth() + 1;
}
