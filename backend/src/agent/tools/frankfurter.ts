import { z } from 'zod';

import { requestJson, type ToolHttpDeps } from './http';

/**
 * Frankfurter exchange-rate client (API **v2**).
 *
 * **v2 rather than v1, and the difference decides whether this app works.** v1
 * still responds and is the version most examples show, but it serves only the
 * ~31-currency ECB reference set — which does **not** include RSD — and it drops
 * an unsupported code from the response *silently*: asking v1 for `USD,RSD`
 * returns USD alone, with a 200 and no hint that half the question went
 * unanswered. For an application whose users plan trips from Serbia, "koliko je
 * 100 evra u dinarima" is the single most likely currency question there is, so
 * v1 is not a candidate. v2 covers 180 currencies including RSD, and answers an
 * unknown code with **HTTP 422** — a real error path instead of a silent hole.
 *
 * The cost of v2 is that it aggregates providers beyond the ECB, so its figures
 * are not strictly ECB reference rates and it publishes on weekends. That is
 * recorded rather than hidden: the effective date always travels with the rate.
 *
 * Verified against `https://api.frankfurter.dev/v2/openapi.json` on 2026-08-09.
 */

const RATES_URL = 'https://api.frankfurter.dev/v2/rates';

/**
 * v2 answers with a flat array, one entry per quote currency — not v1's
 * `{ base, date, rates: { USD: 1.15 } }` map. Anything written against the old
 * shape type-checks against `unknown` and fails at run time, so the shape is
 * pinned here.
 */
const RateSchema = z.object({
  date: z.string(),
  base: z.string(),
  quote: z.string(),
  rate: z.number().positive(),
});

const RatesResponseSchema = z.array(RateSchema);

export interface FetchedRate {
  /** The rate itself, at full upstream precision. */
  rate: number;
  /**
   * The date the rate is actually for.
   *
   * Not necessarily the date requested. The service rolls back to the most
   * recent published figure when asked about a day it has none for — a weekend
   * or a holiday — and reports which day that was. That is why no
   * nearest-business-day search is implemented here: doing it again on our side
   * would be guessing at an answer the response already contains.
   */
  date: string;
}

/**
 * Fetches one conversion rate, or `null` when the service published nothing for
 * the requested pair.
 *
 * Throws `UpstreamError` for transport and HTTP failures, including the 422 that
 * identifies an unknown currency code; the calling tool translates those.
 */
export async function fetchRate(
  from: string,
  to: string,
  date: string | undefined,
  deps: ToolHttpDeps = {},
  signal?: AbortSignal,
): Promise<FetchedRate | null> {
  const url = new URL(RATES_URL);
  url.searchParams.set('base', from);
  url.searchParams.set('quotes', to);

  if (date) {
    url.searchParams.set('date', date);
  }

  const rates = await requestJson(url, {
    schema: RatesResponseSchema,
    signal,
    fetch: deps.fetch,
    timeoutMs: deps.timeoutMs,
  });

  // Matched on `quote` rather than taken positionally: the array carries one
  // entry per requested currency and its order is not part of the contract.
  const match = rates.find(
    (entry) => entry.quote.toUpperCase() === to.toUpperCase(),
  );

  return match ? { rate: match.rate, date: match.date } : null;
}
