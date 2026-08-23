import {
  DESTINATIONS,
  resolveDestination,
  toSupplyDestination,
  type DestinationRecord,
} from './data/destinations';
import type {
  AvailabilityQuery,
  SupplyContext,
  SupplyDestination,
  SupplyReservation,
  SupplySource,
} from './supply-source';
import type {
  ActivityOption,
  SearchActivitiesInput,
  SearchStaysInput,
  StayAvailability,
  StayOption,
} from './supply.schemas';
import { MAX_STAY_OPTIONS } from './travel-supply.constants';
import { activitiesFor, type CatalogueActivity } from './simulation/activities';
import {
  parseStayOptionId,
  staysFor,
  type CatalogueStay,
} from './simulation/catalogue';
import { daysBetween, nightOfWeek, parseIsoDate } from './simulation/calendar';
import { CATALOGUE_CURRENCY } from './simulation/pricing.constants';
import { quoteStay } from './simulation/quote';

/**
 * The seeded catalogue, bound to the `SupplySource` seam.
 *
 * **This file is the one door into the simulation.** Nothing outside
 * `src/mcp/travel-supply/` may import `simulation/` — a static spec enforces it
 * — so a caller that wants stays gets them through this factory and through the
 * interface, which is what makes swapping in a real provider a change to one
 * line rather than a change to five tools.
 *
 * ## What it guarantees
 *
 * **Reproducibility.** Every value descends from `SEED` through a named stream,
 * so the same query answers identically on any machine, and a figure in the
 * thesis can cite the seed that produced it.
 *
 * **Re-resolution.** `checkAvailability(ctx, { optionId, checkIn, nights })`
 * returns a byte-identical price and availability to the one `searchStays`
 * produced for the same option and the same dates, **for as long as `ctx.now`
 * falls on the same UTC day**. The only clock-dependent term in the model is the
 * lead-time band, and `calendar.ts` quantises it to whole midnights — so a
 * traveller who takes forty seconds to choose cannot move a price, while one who
 * comes back a week later can, and that is exactly what stage 3's re-check on
 * resume exists to catch.
 *
 * **No method throws.** The invariant the interface states, and the reason is
 * `AllExceptionsFilter`'s early return on `headersSent` (CLAUDE.md §4.5.17): this
 * runs inside a reply that has already begun streaming, so an escaping exception
 * truncates the traveller's answer and can never become an error envelope. An
 * unknown city, a malformed option id, thirty nights in a hostel — all `[]` or
 * `null`.
 *
 * ## What it does not do
 *
 * **It quotes in EUR and ignores `context.currency`.** The bands in
 * `data/destinations.ts` are euro-denominated, so stamping a requested code onto
 * them would put a number on a card that is wrong by a factor of a hundred and
 * seventeen. Converting is not this file's job either — `convert_currency` does
 * that against a real central bank, and `SupplyContext`'s own comment already
 * says prices are *quoted*, never converted. A real provider binding here would
 * honour the field; this one is a European supplier that prices in euros, and it
 * says so.
 *
 * **It has no capacity calendar.** `sold_out` is a seeded roll per (option,
 * dates) rather than a consequence of earlier holds — plan 05 stage 1's named
 * cut-first item, cut because holds do not exist until stage 4 and a per-day
 * inventory would have had no writer. Reproducible, and honest about what it is.
 */

export interface SimulatedSupplyOptions {
  /**
   * `config.supply.seed`. Every stream in the catalogue descends from it.
   *
   * An object parameter rather than a bare number, because stage 4 injects a
   * `BookingStore` here and renaming three call sites then is the change nobody
   * wants to make under time pressure.
   */
  seed: number;

  /** Only a spec asks for more than {@link MAX_STAY_OPTIONS}. */
  maxStayOptions?: number;
}

/** Ranking weights. Lower total is better; they sum to 1 for readability. */
const RANK_WEIGHT_PRICE = 0.5;
const RANK_WEIGHT_RATING = 0.3;
const RANK_WEIGHT_DISTANCE = 0.2;

/** Beyond this the walk stops mattering and everything is "a taxi away". */
const RANK_DISTANCE_CEILING_KM = 5;

/** How many flagged options a result set may carry. One is a lesson; two is noise. */
const IMPERFECT_OPTION_SLOTS = 1;

interface PricedStay {
  stay: CatalogueStay;
  pricePerNight: number;
  total: number;
  /** Before the budget overlay — see {@link StayQuote.availability}. */
  intrinsic: StayAvailability;
}

/**
 * The single writer of `availability` and `note`.
 *
 * A `Record` over the enum rather than an if-chain, so **adding a fifth
 * availability value fails to compile until it has a sentence** — and setting one
 * of the two fields without the other is unexpressible rather than merely
 * discouraged. The note is what the agent reads aloud, so the two drifting apart
 * would show up as the model confidently explaining the wrong problem.
 */
const NOTE_FOR: Record<
  StayAvailability,
  (detail: {
    minimumNights: number;
    pricePerNight: number;
    budgetPerNight: number | null;
    currency: string;
  }) => string | null
> = {
  available: () => null,
  sold_out: () => 'Sold out for these dates.',
  minimum_stay: ({ minimumNights }) =>
    `The minimum stay here is ${minimumNights} nights.`,
  over_budget: ({ pricePerNight, budgetPerNight, currency }) =>
    budgetPerNight === null
      ? `${pricePerNight} ${currency} a night.`
      : `${pricePerNight} ${currency} a night, above the ${budgetPerNight} ${currency} you mentioned.`,
};

function toStayOption(
  destination: DestinationRecord,
  priced: PricedStay,
  availability: StayAvailability,
  budgetPerNight: number | null,
): StayOption {
  return {
    id: priced.stay.id,
    name: priced.stay.name,
    kind: priced.stay.kind,
    neighbourhood: priced.stay.neighbourhood,
    pricePerNight: priced.pricePerNight,
    total: priced.total,
    currency: CATALOGUE_CURRENCY,
    rating: priced.stay.rating,
    highlights: priced.stay.highlights,
    lat: priced.stay.lat,
    lon: priced.stay.lon,
    availability,
    note: NOTE_FOR[availability]({
      minimumNights: priced.stay.minimumNights,
      pricePerNight: priced.pricePerNight,
      budgetPerNight,
      currency: CATALOGUE_CURRENCY,
    }),
    distanceToCentreKm: priced.stay.distanceToCentreKm,
    minimumNights: priced.stay.minimumNights,
    destinationId: destination.id,
    destinationName: destination.name,
  };
}

/** The median of a non-empty list, used as the price reference when no budget was given. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

/**
 * Fit, lower is better.
 *
 * The price term is measured against a *reference* rather than an absolute
 * number, so the same weights work in Niš and in Barcelona with no per-city
 * tuning: the reference is the traveller's budget when they gave one, and the
 * median of this result set when they did not.
 */
function fitScore(
  priced: PricedStay,
  reference: number,
  ignorePrice = false,
): number {
  const priceFit = ignorePrice
    ? 0
    : Math.min(priced.pricePerNight / Math.max(reference, 1), 2) / 2;

  return (
    RANK_WEIGHT_PRICE * priceFit +
    RANK_WEIGHT_RATING * ((5 - priced.stay.rating) / 2) +
    RANK_WEIGHT_DISTANCE *
      (Math.min(priced.stay.distanceToCentreKm, RANK_DISTANCE_CEILING_KM) /
        RANK_DISTANCE_CEILING_KM)
  );
}

/** Total ordering — the id break stops a later `filter`/`map` moving a card. */
function byFit(reference: number, ignorePrice = false) {
  return (a: PricedStay, b: PricedStay): number => {
    const difference =
      fitScore(a, reference, ignorePrice) - fitScore(b, reference, ignorePrice);

    return difference !== 0 ? difference : a.stay.id.localeCompare(b.stay.id);
  };
}

function toActivityOption(
  destination: DestinationRecord,
  activity: CatalogueActivity,
): ActivityOption {
  return {
    id: activity.id,
    name: activity.name,
    category: activity.category,
    neighbourhood: activity.neighbourhood,
    price: activity.price,
    currency: CATALOGUE_CURRENCY,
    durationMinutes: activity.durationMinutes,
    timeOfDay: activity.timeOfDay,
    rating: activity.rating,
    indoor: activity.indoor,
    highlights: activity.highlights,
    lat: activity.lat,
    lon: activity.lon,
    distanceToCentreKm: activity.distanceToCentreKm,
    closedWeekday: activity.closedWeekday,
    destinationId: destination.id,
    destinationName: destination.name,
  };
}

export function createSimulatedSupplySource(
  options: SimulatedSupplyOptions,
): SupplySource {
  const { seed, maxStayOptions = MAX_STAY_OPTIONS } = options;

  /** Prices every stay in a destination for one query. Shared by both readers. */
  function priceAll(
    destination: DestinationRecord,
    checkIn: string,
    nights: number,
    now: Date,
  ): PricedStay[] {
    return staysFor(destination, seed).map((stay) => {
      const quote = quoteStay({
        stay,
        peakMonths: destination.peakMonths,
        checkIn,
        nights,
        now,
        seed,
      });

      return {
        stay,
        pricePerNight: quote.price.pricePerNight,
        total: quote.price.total,
        intrinsic: quote.availability,
      };
    });
  }

  return {
    listDestinations(): Promise<SupplyDestination[]> {
      // Sorted by name, so the stage-2 `supply://destinations` resource is
      // byte-stable across processes and a client can diff two reads.
      return Promise.resolve(
        [...DESTINATIONS]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(toSupplyDestination),
      );
    },

    searchStays(
      context: SupplyContext,
      query: SearchStaysInput,
    ): Promise<StayOption[]> {
      const destination = resolveDestination(query.destination);
      const arrival = parseIsoDate(query.checkIn);

      // An empty array is a real answer meaning "nothing matches"; the tool
      // turns it into a sentence. A check-in already past is one of those
      // answers rather than an error, and the tool's existing wording —
      // "suggest different dates" — is already right for it.
      if (
        destination === null ||
        arrival === null ||
        daysBetween(context.now, arrival) < 0
      ) {
        return Promise.resolve([]);
      }

      const budgetPerNight = query.budgetPerNight ?? null;

      const candidates = priceAll(
        destination,
        query.checkIn,
        query.nights,
        context.now,
      ).filter(
        (priced) =>
          priced.stay.maxGuests >= query.guests &&
          (query.kind == null || priced.stay.kind === query.kind),
      );

      if (candidates.length === 0) {
        return Promise.resolve([]);
      }

      // **The budget overlay is applied here and nowhere else.** It is a
      // property of the question, not of the option — `AvailabilityQuery`
      // carries no budget, so folding it into the quote would leave
      // `checkAvailability` unable to reproduce a search result.
      const overBudget = (priced: PricedStay): boolean =>
        budgetPerNight !== null &&
        priced.intrinsic === 'available' &&
        priced.pricePerNight > budgetPerNight;

      const reference =
        budgetPerNight ??
        median(candidates.map((priced) => priced.pricePerNight));

      const clean = candidates
        .filter(
          (priced) => priced.intrinsic === 'available' && !overBudget(priced),
        )
        .sort(byFit(reference));

      const flagged = candidates
        .filter(
          (priced) => priced.intrinsic !== 'available' || overBudget(priced),
        )
        // Ranked ignoring price, so the one that gets the slot is the one worth
        // explaining — a good place slightly over budget — rather than simply
        // the cheapest thing that failed.
        .sort(byFit(reference, true));

      // **The imperfect option is a ranking rule, not a roll.** Keep one slot
      // for a flagged option when there is a real one to keep it for, so a tight
      // budget reliably produces the card the agent has to talk about, and a
      // generous one produces four clean ones. Deterministic, and therefore
      // assertable in both directions.
      const cleanSlots =
        flagged.length > 0 && clean.length >= maxStayOptions
          ? maxStayOptions - IMPERFECT_OPTION_SLOTS
          : maxStayOptions;

      const chosen = [
        ...clean.slice(0, cleanSlots),
        ...flagged.slice(
          0,
          maxStayOptions - Math.min(clean.length, cleanSlots),
        ),
      ].slice(0, maxStayOptions);

      return Promise.resolve(
        chosen.map((priced) =>
          toStayOption(
            destination,
            priced,
            overBudget(priced) ? 'over_budget' : priced.intrinsic,
            budgetPerNight,
          ),
        ),
      );
    },

    searchActivities(
      _context: SupplyContext,
      query: SearchActivitiesInput,
    ): Promise<ActivityOption[]> {
      const destination = resolveDestination(query.destination);

      if (destination === null) {
        return Promise.resolve([]);
      }

      const wanted = query.interests ?? null;
      const weekday = query.date == null ? null : nightOfWeek(query.date);

      const matching = activitiesFor(destination, seed)
        .filter(
          (activity) => wanted === null || wanted.includes(activity.category),
        )
        .filter(
          (activity) =>
            query.timeOfDay == null || activity.timeOfDay === query.timeOfDay,
        )
        // A card the traveller cannot use on the day they asked about is worse
        // than one fewer card.
        .filter(
          (activity) => weekday === null || activity.closedWeekday !== weekday,
        )
        .map((activity) => toActivityOption(destination, activity))
        .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id));

      return Promise.resolve(matching);
    },

    checkAvailability(
      context: SupplyContext,
      query: AvailabilityQuery,
    ): Promise<StayOption | null> {
      const parsed = parseStayOptionId(query.optionId);
      const destination =
        parsed === null
          ? null
          : (DESTINATIONS.find(
              (record) => record.id === parsed.destinationId,
            ) ?? null);
      const arrival = parseIsoDate(query.checkIn);

      if (parsed === null || destination === null || arrival === null) {
        return Promise.resolve(null);
      }

      const stays = staysFor(destination, seed);
      const stay = stays[parsed.index];

      // `null` means **this id names nothing**, and that distinction is the
      // contract: a sold-out option is *returned*, carrying
      // `availability: 'sold_out'`, so the tool can say what happened to the
      // thing the traveller picked rather than reporting that it never existed.
      if (!stay) {
        return Promise.resolve(null);
      }

      const quote = quoteStay({
        stay,
        peakMonths: destination.peakMonths,
        checkIn: query.checkIn,
        nights: query.nights,
        now: context.now,
        seed,
      });

      return Promise.resolve(
        toStayOption(
          destination,
          {
            stay,
            pricePerNight: quote.price.pricePerNight,
            total: quote.price.total,
            intrinsic: quote.availability,
          },
          quote.availability,
          null,
        ),
      );
    },

    /**
     * Stage 4's, not stage 1's.
     *
     * `null` is the interface's answer for a caller that cannot be identified,
     * and until there is a `BookingStore` behind it that is every caller. No
     * memory store is built here, against plan 05's stage-1 text and in agreement
     * with stage 4's own file list: nothing calls either method —
     * `TRAVEL_SUPPLY_TOOL_IDS` holds one id — and an interface with no second
     * binding is the speculative structure this repository does not build.
     *
     * What matters now is only that neither throws.
     */
    // Declared with **no parameters at all**, which satisfies the interface —
    // TypeScript accepts a function that ignores arguments where a longer
    // signature is expected. It also says the thing plainly: nothing here reads
    // a user, a clock or a request, because nothing here does anything yet.
    hold(): Promise<SupplyReservation | null> {
      return Promise.resolve(null);
    },

    book(): Promise<SupplyReservation | null> {
      return Promise.resolve(null);
    },
  };
}
