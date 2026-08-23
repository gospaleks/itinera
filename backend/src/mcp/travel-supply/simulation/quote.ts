import type { StayAvailability } from '../supply.schemas';
import type { CatalogueStay } from './catalogue';
import { quotePrice, type PriceQuote } from './pricing';
import {
  SOLD_OUT_BASE_PROBABILITY,
  SOLD_OUT_MAX_PROBABILITY,
} from './pricing.constants';
import { streamFor } from './prng';

/**
 * One stay, priced and checked for one set of dates.
 *
 * The only place the inventory (`catalogue.ts`) and the economic model
 * (`pricing.ts`) meet, and it is deliberately tiny — everything either side of it
 * is pure and separately testable, so a failure here is a failure of *joining*
 * rather than of pricing or of generation.
 *
 * **The stream key is exactly the `AvailabilityQuery`** — option id, check-in,
 * nights (`prng.ts`). That is what makes the guarantee `simulated-supply-source`
 * publishes true by construction rather than by discipline: a search and a later
 * re-check of the same option for the same dates cannot disagree, because they
 * cannot build different streams. Anything that filters rather than prices —
 * `guests`, `budgetPerNight`, `kind` — is deliberately not in the key.
 */

/** What the intrinsic check can say. `over_budget` is not here — see below. */
export type IntrinsicAvailability = Extract<
  StayAvailability,
  'available' | 'minimum_stay' | 'sold_out'
>;

export interface StayQuote {
  price: PriceQuote;
  /**
   * What is true of this stay on these dates, **irrespective of who is asking**.
   *
   * `over_budget` is missing on purpose and it is the most important thing in
   * this file. A budget is a property of the *question*, not of the option, and
   * `AvailabilityQuery` carries none — so if the budget were folded in here,
   * `checkAvailability` could never reproduce what `searchStays` returned, which
   * is the exact drift the whole seam exists to prevent. The overlay is applied
   * by the source, after this.
   */
  availability: IntrinsicAvailability;
}

export interface StayQuoteInput {
  stay: CatalogueStay;
  peakMonths: readonly number[];
  checkIn: string;
  nights: number;
  /** From `SupplyContext.now`. Never read from the runtime inside `simulation/`. */
  now: Date;
  seed: number;
}

export function quoteStay(input: StayQuoteInput): StayQuote {
  const random = streamFor([
    String(input.seed),
    'quote',
    input.stay.id,
    input.checkIn,
    String(input.nights),
  ]);

  // **Two draws, both unconditional, in this order** — the draw-order contract in
  // `prng.ts`. Taking the sold-out draw only when the price is above some
  // threshold, say, would make availability depend on the price *through the
  // stream* rather than through the model, and the two would drift apart in a way
  // nothing reports.
  const noiseDraw = random();
  const soldOutDraw = random();

  const price = quotePrice({
    basePricePerNight: input.stay.basePricePerNight,
    checkIn: input.checkIn,
    nights: input.nights,
    now: input.now,
    peakMonths: input.peakMonths,
    noiseDraw,
  });

  // The dates that cost more are the dates that sell out: the roll is scaled by
  // the same season × lead-time index that raised the price.
  const soldOutProbability = Math.min(
    SOLD_OUT_BASE_PROBABILITY * price.demandIndex,
    SOLD_OUT_MAX_PROBABILITY,
  );

  const availability: IntrinsicAvailability =
    soldOutDraw < soldOutProbability
      ? 'sold_out'
      : input.stay.minimumNights > input.nights
        ? 'minimum_stay'
        : 'available';

  return { price, availability };
}
