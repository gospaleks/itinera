import {
  CURRENCY_EVAL_SET,
  mostRecentSaturday,
  resolveCaseDate,
} from '../eval/currency-eval-set';

/**
 * The measurement fixture itself is data and needs no test, but the one piece
 * of logic in it does: "a weekend" has to be computed, or the case that exists
 * to expose Frankfurter's date rollback stops being a weekend within a week of
 * being written.
 *
 * The set's own invariants are asserted too, because they are the assumptions
 * the experiment's validity rests on rather than stylistic preferences.
 */

describe('mostRecentSaturday', () => {
  it('walks back to Saturday from mid-week', () => {
    // 2026-08-12 is a Wednesday.
    expect(mostRecentSaturday(new Date('2026-08-12T10:00:00Z'))).toBe(
      '2026-08-08',
    );
  });

  it('returns the previous Saturday when run on a Saturday', () => {
    // Not today's: the current date can outrun the last published figure for
    // reasons other than the weekend, and the case is about the rollback.
    expect(mostRecentSaturday(new Date('2026-08-08T10:00:00Z'))).toBe(
      '2026-08-01',
    );
  });

  it('returns yesterday when run on a Sunday', () => {
    expect(mostRecentSaturday(new Date('2026-08-09T10:00:00Z'))).toBe(
      '2026-08-08',
    );
  });

  it('always lands on a Saturday, whatever day it is asked on', () => {
    for (let day = 0; day < 14; day += 1) {
      const now = new Date(Date.UTC(2026, 7, 1 + day));
      const saturday = new Date(`${mostRecentSaturday(now)}T00:00:00Z`);

      expect(saturday.getUTCDay()).toBe(6);
      expect(saturday.getTime()).toBeLessThan(now.getTime());
    }
  });

  it('resolves a case with a UTC date rather than a local one', () => {
    // Frankfurter publishes against calendar dates. Resolving "Saturday"
    // against the machine's zone would pick a different day for a run started
    // late on a Friday evening east of Greenwich.
    expect(mostRecentSaturday(new Date('2026-08-14T23:30:00Z'))).toBe(
      '2026-08-08',
    );
  });
});

describe('resolveCaseDate', () => {
  const find = (id: string) => {
    const testCase = CURRENCY_EVAL_SET.find((entry) => entry.id === id);

    if (!testCase) {
      throw new Error(`No eval case ${id}`);
    }

    return testCase;
  };

  it('leaves a case with no date on the latest rate', () => {
    expect(resolveCaseDate(find('eur-rsd'))).toBeUndefined();
  });

  it('passes a literal date through untouched', () => {
    expect(resolveCaseDate(find('eur-rsd-2025'))).toBe('2025-06-16');
  });

  it('computes the weekend case', () => {
    expect(
      resolveCaseDate(
        find('eur-rsd-weekend'),
        new Date('2026-08-12T10:00:00Z'),
      ),
    ).toBe('2026-08-08');
  });
});

describe('the eval set', () => {
  it('never converts a currency into itself', () => {
    // The native tool short-circuits an identical pair with no HTTP at all, so
    // such a case would contribute a near-zero sample to one arm and a full
    // round trip to the other. The medians would then be comparing different
    // things, and nothing would say so.
    for (const testCase of CURRENCY_EVAL_SET) {
      expect(testCase.from).not.toBe(testCase.to);
    }
  });

  it('covers RSD in both directions', () => {
    // The parity claim that makes the twin a twin: both arms are on
    // Frankfurter v2, which publishes the dinar. A v1 server would silently
    // drop it, and the experiment would be comparing two different services.
    const pairs = CURRENCY_EVAL_SET.map((c) => `${c.from}-${c.to}`);

    expect(pairs).toContain('EUR-RSD');
    expect(pairs).toContain('RSD-EUR');
  });

  it('keeps every band represented', () => {
    // Each band is a place where two paths over one upstream can still differ.
    // Losing one silently narrows the experiment.
    const bands = new Set(CURRENCY_EVAL_SET.map((c) => c.band));

    expect([...bands].sort()).toEqual([
      'baseline',
      'error',
      'historical',
      'rollback',
      'rounding',
    ]);
  });

  it('gives every case a unique id, since the results table keys on it', () => {
    const ids = CURRENCY_EVAL_SET.map((c) => c.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});
