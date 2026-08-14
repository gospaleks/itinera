/**
 * The labelled conversions the native-vs-MCP measurement runs.
 *
 * **Why this is a fixture and not a test.** Every case here reaches the real
 * Frankfurter service, twice — once as a REST call from
 * `src/agent/tools/frankfurter.ts` and once as a JSON-RPC call to
 * `https://mcp.frankfurter.dev/`. That is network-bound, rate-limited under a
 * soft fair-use policy, and non-deterministic in the only way that matters:
 * today's reference rate is not tomorrow's. `npm test` must stay offline, so
 * this set is driven by `npm run eval:mcp` instead, exactly as
 * `guardrails/eval/scope-eval-set.ts` is driven by `npm run eval:scope`.
 *
 * **What each case is for.** The experiment holds the upstream service constant
 * so that transport is the only variable, which means the interesting cases are
 * not "many conversions" but "the places where two paths over one service can
 * still differ". Three such places exist, and each has a case:
 *
 * 1. **Rounding.** The native tool multiplies by the rate itself and keeps full
 *    float precision until `toModelOutput` prints two decimals; the MCP
 *    `convert` tool does the arithmetic upstream and rounds to the *target
 *    currency's minor units*. For a 2-minor-unit currency the two agree; for
 *    JPY, which has none, they need not.
 * 2. **The rollback.** Frankfurter publishes no rate for a day the markets were
 *    closed and answers with the most recent earlier one. The native tool
 *    surfaces that as `date` against `requestedDate` (CLAUDE.md §4.5.44); the
 *    MCP tool returns `{ amount, currency }` and has nowhere to say it. So the
 *    weekend case is expected to *agree on the number and differ in what the
 *    user can be told*, which is a fidelity result rather than a latency one.
 * 3. **Errors.** v2 answers 422 for a code it does not publish, and the native
 *    tool translates that into a specific sentence. What the MCP twin does with
 *    the same input is unknown until measured, and is one of the outputs.
 *
 * **What is deliberately absent.** No case has `from === to`. The native tool
 * short-circuits an identical pair before any HTTP at all, so such a case would
 * contribute a near-zero sample to one arm and a full round trip to the other,
 * and the medians would be comparing different things.
 *
 * `date` is left relative rather than absolute where it can be, so the set does
 * not silently rot: an absolute historical date is fine, but "a weekend" has to
 * be computed at run time or the case stops being a weekend.
 */

/** What a case is chosen to exercise, for grouping in the report. */
export type CurrencyBand =
  'baseline' | 'rounding' | 'rollback' | 'historical' | 'error';

/** Resolved to the most recent Saturday at run time. */
export const WEEKEND = 'weekend';

export interface CurrencyEvalCase {
  /** Short identifier, used as the row label in the results table. */
  id: string;
  amount: number;
  from: string;
  to: string;
  /**
   * `WEEKEND` is resolved to the most recent Saturday at run time; a literal
   * `YYYY-MM-DD` is used as given; omitted means the latest published rate.
   */
  date?: string;
  band: CurrencyBand;
  /** Whether both arms are expected to answer at all. */
  expected: 'ok' | 'error';
  /** Why this case is in the set, when that is not obvious from its fields. */
  note?: string;
}

export const CURRENCY_EVAL_SET: readonly CurrencyEvalCase[] = [
  // ── baseline: the pairs this project exists to convert ──────────────────
  {
    id: 'eur-rsd',
    amount: 200,
    from: 'EUR',
    to: 'RSD',
    band: 'baseline',
    expected: 'ok',
    note: 'The home pair. RSD is the reason both paths must be on Frankfurter v2 — v1 does not publish it.',
  },
  {
    id: 'rsd-eur',
    amount: 25_000,
    from: 'RSD',
    to: 'EUR',
    band: 'baseline',
    expected: 'ok',
    note: 'The reverse direction, so the dinar is the *base* rather than a quote. v1 could not express this at all.',
  },
  {
    id: 'eur-usd',
    amount: 100,
    from: 'EUR',
    to: 'USD',
    band: 'baseline',
    expected: 'ok',
    note: 'A major pair, as a control: if the two arms diverge here, the cause is not RSD-specific.',
  },
  {
    id: 'usd-rsd',
    amount: 500,
    from: 'USD',
    to: 'RSD',
    band: 'baseline',
    expected: 'ok',
    note: 'Neither side is the EUR base Frankfurter quotes against, so both arms must cross a rate.',
  },

  // ── rounding: where a pre-rounded money object can disagree ─────────────
  {
    id: 'eur-jpy',
    amount: 137.77,
    from: 'EUR',
    to: 'JPY',
    band: 'rounding',
    expected: 'ok',
    note: 'JPY has zero minor units. The MCP tool rounds to them upstream; the native tool keeps full precision and prints two decimals. An awkward amount so the difference cannot hide.',
  },

  // ── rollback: the fidelity asymmetry ───────────────────────────────────
  {
    id: 'eur-rsd-weekend',
    amount: 200,
    from: 'EUR',
    to: 'RSD',
    date: WEEKEND,
    band: 'rollback',
    expected: 'ok',
    note: 'No rate is published on a Saturday, so both arms answer with an earlier one. Only the native arm can say which.',
  },

  // ── historical: a date both arms must resolve identically ──────────────
  {
    id: 'eur-rsd-2025',
    amount: 200,
    from: 'EUR',
    to: 'RSD',
    date: '2025-06-16',
    band: 'historical',
    expected: 'ok',
    note: 'A Monday, so no rollback is involved and any disagreement is arithmetic rather than date selection.',
  },

  // ── error: parity of refusal ───────────────────────────────────────────
  {
    id: 'eur-xyz',
    amount: 100,
    from: 'EUR',
    to: 'XYZ',
    band: 'error',
    expected: 'error',
    note: 'Not a published code. v2 answers 422 and the native tool names the code; what the twin does is measured, not assumed.',
  },
];

/**
 * The most recent Saturday, as `YYYY-MM-DD`.
 *
 * Computed rather than hard-coded so the `weekend` case stays a weekend. Uses
 * UTC parts throughout: Frankfurter publishes against calendar dates, and
 * resolving "Saturday" against the machine's local zone would pick a different
 * day for a run started late on a Friday evening east of Greenwich.
 */
export function mostRecentSaturday(now: Date = new Date()): string {
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  // 6 is Saturday. Stepping back by at least one day means a run *on* a
  // Saturday picks the previous one, which is safer: today's date can be ahead
  // of the last published figure for reasons other than the weekend.
  do {
    date.setUTCDate(date.getUTCDate() - 1);
  } while (date.getUTCDay() !== 6);

  return date.toISOString().slice(0, 10);
}

/** The date a case should actually be run with, or `undefined` for the latest. */
export function resolveCaseDate(
  testCase: CurrencyEvalCase,
  now: Date = new Date(),
): string | undefined {
  if (testCase.date === undefined) {
    return undefined;
  }

  return testCase.date === WEEKEND ? mostRecentSaturday(now) : testCase.date;
}
