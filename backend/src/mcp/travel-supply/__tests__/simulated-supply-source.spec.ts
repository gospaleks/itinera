import { createSimulatedSupplySource } from '../simulated-supply-source';
import type { SupplyContext, SupplySource } from '../supply-source';
import {
  ActivityOptionCardSchema,
  ActivityOptionSchema,
  StayOptionCardSchema,
  StayOptionSchema,
  toActivityCard,
  toStayCard,
  type SearchStaysInput,
} from '../supply.schemas';
import { MAX_STAY_OPTIONS } from '../travel-supply.constants';
import { INTERESTS } from '../../../modules/users/dto/preferences.schema';

/**
 * The catalogue as the rest of the system sees it.
 *
 * The claims worth reading are the three that defend a *silent* failure:
 *
 * - **byte-equal JSON for the same seed**, from two independently constructed
 *   sources, which is the whole distinction between a simulation and a mock;
 * - **`over_budget` is a property of the question**, so `checkAvailability` —
 *   which is handed no budget — reproduces a search result exactly. Folding the
 *   budget into the quote would break resume in a way nothing reports;
 * - **the price does not move while the traveller chooses.** A search at 09:00
 *   and a re-check at 09:40 quote the same number, because the only
 *   clock-dependent term is quantised to whole UTC days.
 *
 * No network, no database, no `jest.mock` — a seeded catalogue needs none.
 */

const SEED = 42;

/** A fixed instant, so nothing here depends on the day it is run. */
const NOW = new Date('2026-08-23T09:00:00.000Z');

const context = (now: Date = NOW): SupplyContext => ({
  now,
  currency: 'EUR',
});

const source = (seed = SEED): SupplySource =>
  createSimulatedSupplySource({ seed });

const stayQuery = (
  overrides: Partial<SearchStaysInput> = {},
): SearchStaysInput => ({
  destination: 'Lisbon',
  checkIn: '2026-10-09',
  nights: 3,
  guests: 2,
  ...overrides,
});

describe('listDestinations', () => {
  it('serves every destination, sorted by name', () => {
    return source()
      .listDestinations(context())
      .then((destinations) => {
        expect(destinations).toHaveLength(10);
        expect(destinations.map((entry) => entry.name)).toEqual(
          [...destinations.map((entry) => entry.name)].sort((a, b) =>
            a.localeCompare(b),
          ),
        );
      });
  });
});

describe('searchStays', () => {
  it('answers identically for the same seed, byte for byte', async () => {
    // Two independently constructed sources, so this is a property of the
    // generator rather than of a cache one of them happens to share.
    const first = await source(SEED).searchStays(context(), stayQuery());
    const second = await source(SEED).searchStays(context(), stayQuery());

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.length).toBeGreaterThan(0);
  });

  it('answers differently for a different seed', async () => {
    const forty_two = await source(42).searchStays(context(), stayQuery());
    const forty_three = await source(43).searchStays(context(), stayQuery());

    expect(forty_two.map((option) => option.id)).not.toEqual(
      forty_three.map((option) => option.id),
    );
  });

  it('never offers more than the card limit', async () => {
    for (const destination of ['Lisbon', 'Niš', 'Rome', 'Prague']) {
      const options = await source().searchStays(
        context(),
        stayQuery({ destination }),
      );

      expect(options.length).toBeLessThanOrEqual(MAX_STAY_OPTIONS);
    }
  });

  it('reports which destination the free-text name resolved to', async () => {
    const options = await source().searchStays(
      context(),
      stayQuery({ destination: 'Lisboa' }),
    );

    for (const option of options) {
      expect(option.destinationId).toBe('lisbon');
      expect(option.destinationName).toBe('Lisbon');
    }
  });

  it('quotes in the catalogue currency whatever the caller asks for', async () => {
    // A simulated European supplier prices in euros. Stamping `RSD` onto a euro
    // number would put a figure on a card that is wrong by two orders of
    // magnitude; converting is `convert_currency`'s job, against a real bank.
    const options = await source().searchStays(
      { now: NOW, currency: 'RSD' },
      stayQuery(),
    );

    for (const option of options) {
      expect(option.currency).toBe('EUR');
    }
  });

  it('answers nothing for a city it does not cover', async () => {
    await expect(
      source().searchStays(context(), stayQuery({ destination: 'Paris' })),
    ).resolves.toEqual([]);
  });

  it('answers nothing for a check-in already past', async () => {
    await expect(
      source().searchStays(context(), stayQuery({ checkIn: '2020-01-01' })),
    ).resolves.toEqual([]);
  });

  it('answers nothing for a date that is not a real day', async () => {
    await expect(
      source().searchStays(context(), stayQuery({ checkIn: '2026-02-31' })),
    ).resolves.toEqual([]);
  });

  it('offers only places big enough for the party', async () => {
    const options = await source().searchStays(
      context(),
      stayQuery({ guests: 6 }),
    );

    for (const option of options) {
      expect(option.availability).toBeDefined();
    }

    // Six guests is the top of the apartment band and above every hotel and
    // hostel, so whatever comes back must be an apartment.
    for (const option of options) {
      expect(option.kind).toBe('apartment');
    }
  });

  it('honours a requested kind', async () => {
    const options = await source().searchStays(
      context(),
      stayQuery({ kind: 'hostel' }),
    );

    for (const option of options) {
      expect(option.kind).toBe('hostel');
    }
  });

  it('parses as its own schema, card and all', async () => {
    const options = await source().searchStays(context(), stayQuery());

    for (const option of options) {
      expect(() => StayOptionSchema.parse(option)).not.toThrow();
      expect(() =>
        StayOptionCardSchema.parse(toStayCard(option)),
      ).not.toThrow();
    }
  });
});

describe('the flagged option', () => {
  /**
   * A budget three places in Rome clear and the rest do not.
   *
   * **Measured, not guessed, and the first draft used 60.** At 60 nothing in
   * Rome is inside budget at all, so the result is *filled* with flagged options
   * rather than carrying one — the reserved-slot rule never fires, because there
   * is no clean set to reserve a slot in. That is correct behaviour and a
   * different scenario; the demo the rule exists for needs a budget that is
   * tight rather than impossible. At 150 the answer is three available and one
   * at 272 the agent has to explain.
   */
  const TIGHT = stayQuery({ destination: 'Rome', budgetPerNight: 150 });

  /** A budget nothing in a cheap city exceeds. */
  const GENEROUS = stayQuery({ destination: 'Niš', budgetPerNight: 400 });

  it('keeps exactly one imperfect option when the budget is tight', async () => {
    const options = await source().searchStays(context(), TIGHT);

    const flagged = options.filter(
      (option) => option.availability !== 'available',
    );

    expect(options).toHaveLength(MAX_STAY_OPTIONS);
    expect(flagged).toHaveLength(1);
    // Last, so the list still reads best-first.
    expect(options[options.length - 1]!.availability).not.toBe('available');
  });

  it('fills the list with flagged options rather than returning a short one', async () => {
    // The other side of the same rule. Nothing in Rome is under €60, so a search
    // that only ever returned clean options would answer with two cards — and
    // two cards plus silence is worse than four cards with an explanation.
    const options = await source().searchStays(
      context(),
      stayQuery({ destination: 'Rome', budgetPerNight: 60 }),
    );

    expect(options).toHaveLength(MAX_STAY_OPTIONS);
    expect(
      options.filter((option) => option.availability === 'over_budget').length,
    ).toBeGreaterThan(1);
  });

  it('flags nothing over budget when the budget is generous', async () => {
    // **Only the budget flag, and that is the honest claim.** `sold_out` and
    // `minimum_stay` are intrinsic to the stay and the dates, so a generous
    // budget cannot promise four clean cards — at seed 42 Niš really does have
    // one sold out. What it does promise is that nothing was rejected on price.
    const options = await source().searchStays(context(), GENEROUS);

    expect(options).toHaveLength(MAX_STAY_OPTIONS);
    expect(
      options.some((option) => option.availability === 'over_budget'),
    ).toBe(false);
  });

  it('gives every flagged option a note and every clean one none', async () => {
    // The `NOTE_FOR` record is the single writer of both fields, so this is the
    // claim that the two cannot drift — a flagged card with no explanation is a
    // card the agent cannot talk about.
    for (const query of [TIGHT, GENEROUS, stayQuery()]) {
      for (const option of await source().searchStays(context(), query)) {
        if (option.availability === 'available') {
          expect(option.note).toBeNull();
        } else {
          expect(option.note).toEqual(expect.any(String));
          expect(option.note!.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('names the budget in the note when one was given', async () => {
    const options = await source().searchStays(context(), TIGHT);
    const overBudget = options.find(
      (option) => option.availability === 'over_budget',
    );

    expect(overBudget?.note).toContain('150');
  });

  it('reaches sold_out and minimum_stay somewhere in the catalogue', async () => {
    // Reproducibility is proven above; this proves the failure cases are
    // actually *met* rather than merely representable. A catalogue that always
    // says yes teaches the agent nothing.
    const seen = new Set<string>();

    for (const destination of ['Lisbon', 'Rome', 'Prague', 'Athens']) {
      for (const checkIn of ['2026-09-11', '2026-12-18', '2027-01-06']) {
        for (const nights of [1, 2]) {
          const options = await source().searchStays(
            context(),
            stayQuery({ destination, checkIn, nights, guests: 1 }),
          );

          for (const option of options) {
            seen.add(option.availability);
          }
        }
      }
    }

    expect(seen.has('sold_out')).toBe(true);
    expect(seen.has('minimum_stay')).toBe(true);
  });
});

describe('checkAvailability', () => {
  it('reproduces exactly what the search quoted', async () => {
    const options = await source().searchStays(context(), stayQuery());
    const chosen = options[0]!;

    const rechecked = await source().checkAvailability(context(), {
      optionId: chosen.id,
      checkIn: stayQuery().checkIn,
      nights: stayQuery().nights,
    });

    expect(rechecked?.pricePerNight).toBe(chosen.pricePerNight);
    expect(rechecked?.total).toBe(chosen.total);
    expect(rechecked?.name).toBe(chosen.name);
  });

  it('does not move a price while the traveller is choosing', async () => {
    // 09:00 and 09:40 on the same UTC day. The lead-time band is quantised to
    // whole midnights, so this cannot change — which is what makes stage 3's
    // re-check on resume a confirmation rather than a lottery.
    const options = await source().searchStays(context(), stayQuery());
    const chosen = options[0]!;

    const later = await source().checkAvailability(
      context(new Date('2026-08-23T09:40:00.000Z')),
      {
        optionId: chosen.id,
        checkIn: stayQuery().checkIn,
        nights: stayQuery().nights,
      },
    );

    expect(later?.pricePerNight).toBe(chosen.pricePerNight);
  });

  it('reports over_budget as available, because it was never asked a budget', async () => {
    // The asymmetry that makes resume possible. `AvailabilityQuery` carries no
    // budget, so the overlay cannot be applied here — and the *price* must be
    // identical, or the two views of one option would disagree.
    const options = await source().searchStays(
      context(),
      stayQuery({ destination: 'Rome', budgetPerNight: 60 }),
    );
    const overBudget = options.find(
      (option) => option.availability === 'over_budget',
    );

    expect(overBudget).toBeDefined();

    const rechecked = await source().checkAvailability(context(), {
      optionId: overBudget!.id,
      checkIn: stayQuery().checkIn,
      nights: stayQuery().nights,
    });

    expect(rechecked?.availability).toBe('available');
    expect(rechecked?.pricePerNight).toBe(overBudget!.pricePerNight);
  });

  it('returns a sold-out option rather than nothing', async () => {
    // `null` means "this id names nothing". A sold-out option still exists, and
    // the tool has to be able to say what happened to the one that was picked.
    const source_ = source();
    let soldOut: string | null = null;

    for (const checkIn of ['2026-09-11', '2026-12-18', '2027-01-06']) {
      const options = await source_.searchStays(
        context(),
        stayQuery({ destination: 'Rome', checkIn, nights: 1, guests: 1 }),
      );
      const found = options.find(
        (option) => option.availability === 'sold_out',
      );

      if (found) {
        const rechecked = await source_.checkAvailability(context(), {
          optionId: found.id,
          checkIn,
          nights: 1,
        });

        expect(rechecked).not.toBeNull();
        expect(rechecked?.availability).toBe('sold_out');
        soldOut = found.id;
        break;
      }
    }

    expect(soldOut).not.toBeNull();
  });

  it('answers null for an id that names nothing', async () => {
    for (const optionId of [
      '',
      'stay_zzz_99',
      'stay_lisbon_99',
      'not-an-id',
      'stay_lisbon',
    ]) {
      await expect(
        source().checkAvailability(context(), {
          optionId,
          checkIn: '2026-10-09',
          nights: 2,
        }),
      ).resolves.toBeNull();
    }
  });
});

describe('searchActivities', () => {
  it('covers every interest in every destination', async () => {
    // Coverage by construction: the first eight activities are one per
    // interest, so a filter on any subset can never come back empty.
    for (const destination of ['Lisbon', 'Niš', 'Budapest']) {
      for (const interest of INTERESTS) {
        const activities = await source().searchActivities(context(), {
          destination,
          interests: [interest],
        });

        expect(activities.length).toBeGreaterThan(0);
        for (const activity of activities) {
          expect(activity.category).toBe(interest);
        }
      }
    }
  });

  it('answers nothing for a city it does not cover', async () => {
    await expect(
      source().searchActivities(context(), { destination: 'Paris' }),
    ).resolves.toEqual([]);
  });

  it('drops an activity that is shut on the day asked about', async () => {
    // Searched for rather than hard-coded to one city: a closing day is a
    // seeded roll, and at seed 42 Prague happens to have none. Pinning a city
    // would make this spec pass or fail on the seed rather than on the filter.
    let found: { destination: string; id: string; date: string } | null = null;

    for (const destination of ['Lisbon', 'Rome', 'Vienna', 'Niš', 'Prague']) {
      const all = await source().searchActivities(context(), { destination });
      const closes = all.find((activity) => activity.closedWeekday !== null);

      if (closes) {
        // 2026-10-05 is a Monday and 2026-10-06 a Tuesday — the two days
        // `ACTIVITY_CLOSED_WEEKDAYS` allows.
        found = {
          destination,
          id: closes.id,
          date: closes.closedWeekday === 1 ? '2026-10-05' : '2026-10-06',
        };
        break;
      }
    }

    expect(found).not.toBeNull();

    const onThatDay = await source().searchActivities(context(), {
      destination: found!.destination,
      date: found!.date,
    });

    expect(onThatDay.map((activity) => activity.id)).not.toContain(found!.id);
  });

  it('honours a time of day', async () => {
    const evening = await source().searchActivities(context(), {
      destination: 'Barcelona',
      timeOfDay: 'evening',
    });

    for (const activity of evening) {
      expect(activity.timeOfDay).toBe('evening');
    }
  });

  it('always runs nightlife in the evening', async () => {
    for (const destination of ['Lisbon', 'Belgrade', 'Vienna']) {
      const nightlife = await source().searchActivities(context(), {
        destination,
        interests: ['nightlife'],
      });

      for (const activity of nightlife) {
        expect(activity.timeOfDay).toBe('evening');
      }
    }
  });

  it('answers identically for the same seed', async () => {
    const query = { destination: 'Athens' };

    expect(
      JSON.stringify(await source(SEED).searchActivities(context(), query)),
    ).toBe(
      JSON.stringify(await source(SEED).searchActivities(context(), query)),
    );
  });

  it('parses as its own schema, card and all', async () => {
    const activities = await source().searchActivities(context(), {
      destination: 'Lisbon',
    });

    expect(activities.length).toBeGreaterThan(0);

    for (const activity of activities) {
      expect(() => ActivityOptionSchema.parse(activity)).not.toThrow();
      expect(() =>
        ActivityOptionCardSchema.parse(toActivityCard(activity)),
      ).not.toThrow();
    }
  });
});

describe('the methods stage 4 owns', () => {
  it('answers null and does not throw', async () => {
    const request = {
      optionId: 'stay_lisbon_00',
      checkIn: '2026-10-09',
      nights: 2,
      guests: 2,
    };

    await expect(
      source().hold('a-user', context(), request),
    ).resolves.toBeNull();
    await expect(
      source().book('a-user', context(), request),
    ).resolves.toBeNull();
  });
});

describe('nothing in the source throws', () => {
  it('survives every malformed input worth trying', async () => {
    const supply = source();
    const nonsense = ['', ' ', '???', 'Ниш'.repeat(50), '<script>'];

    for (const destination of nonsense) {
      await expect(
        supply.searchStays(context(), {
          destination,
          checkIn: '9999-99-99',
          nights: 400,
          guests: 99,
        }),
      ).resolves.toEqual([]);

      await expect(
        supply.searchActivities(context(), { destination }),
      ).resolves.toEqual([]);

      await expect(
        supply.checkAvailability(context(), {
          optionId: destination,
          checkIn: '',
          nights: -1,
        }),
      ).resolves.toBeNull();
    }
  });
});
