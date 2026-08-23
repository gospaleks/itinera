import { INTERESTS } from '../../../../modules/users/dto/preferences.schema';
import { DESTINATIONS } from '../../data/destinations';
import {
  ACTIVITY_TIMES_OF_DAY,
  ActivityCategorySchema,
} from '../../supply.schemas';
import { ACTIVITIES_PER_DESTINATION } from '../activities.constants';
import {
  activitiesFor,
  activityOptionId,
  generateActivities,
  parseActivityOptionId,
} from '../activities';

/**
 * The activity inventory.
 *
 * One claim here is mechanical rather than behavioural and is the reason the file
 * exists: **the categories are the traveller's own `interests` vocabulary**, and
 * that is only true while it is imported. A second list would compile, pass every
 * behavioural test, and quietly mean that a profile saying `sport` matched
 * nothing — so the spec compares the two by value.
 */

const SEED = 42;

const NIS = DESTINATIONS.find((record) => record.id === 'nis')!;

describe('the activity categories', () => {
  it('are exactly the preferences vocabulary', () => {
    // The negative control for "import, do not re-declare": dropping one entry
    // from a local copy reddens this and nothing else.
    expect(ActivityCategorySchema.options).toEqual([...INTERESTS]);
  });
});

describe('the generated activities', () => {
  it('give every destination the same number', () => {
    for (const destination of DESTINATIONS) {
      expect(activitiesFor(destination, SEED)).toHaveLength(
        ACTIVITIES_PER_DESTINATION,
      );
    }
  });

  it('cover every interest in every destination, by construction', () => {
    // Not "usually" and not "at this seed" — the first `INTERESTS.length`
    // activities are one per interest, so this holds for any seed. Checked
    // across several to say so honestly.
    for (const seed of [1, 42, 99]) {
      for (const destination of DESTINATIONS) {
        const categories = new Set(
          generateActivities(destination, seed).map(
            (activity) => activity.category,
          ),
        );

        for (const interest of INTERESTS) {
          expect(categories.has(interest)).toBe(true);
        }
      }
    }
  });

  it('is byte-equal for the same seed and different for another', () => {
    expect(JSON.stringify(activitiesFor(NIS, SEED))).toBe(
      JSON.stringify(generateActivities(NIS, SEED)),
    );
    expect(activitiesFor(NIS, 42).map((a) => a.name)).not.toEqual(
      activitiesFor(NIS, 43).map((a) => a.name),
    );
  });

  it('round-trips every id', () => {
    for (const destination of DESTINATIONS) {
      for (const activity of activitiesFor(destination, SEED)) {
        expect(parseActivityOptionId(activity.id)).toEqual({
          destinationId: destination.id,
          index: activity.index,
        });
      }
    }
  });

  it('refuses an id that names nothing', () => {
    expect(parseActivityOptionId('act_nis')).toBeNull();
    expect(parseActivityOptionId('stay_nis_01')).toBeNull();
    expect(activityOptionId('nis', 3)).toBe('act_nis_03');
  });

  it('always runs nightlife in the evening and everything else somewhere', () => {
    for (const destination of DESTINATIONS) {
      for (const activity of activitiesFor(destination, SEED)) {
        expect(ACTIVITY_TIMES_OF_DAY).toContain(activity.timeOfDay);

        if (activity.category === 'nightlife') {
          expect(activity.timeOfDay).toBe('evening');
        }
      }
    }
  });

  it('lets an activity be free but never negative, and always takes time', () => {
    const prices = DESTINATIONS.flatMap((destination) =>
      activitiesFor(destination, SEED).map((activity) => activity.price),
    );

    expect(Math.min(...prices)).toBeGreaterThanOrEqual(0);

    // **A free activity is reachable, and it is rare** — measured at 31 in 6 000
    // across sixty seeds, because only the nature and shopping bands start at
    // zero and the district index then multiplies it. Asserted over a scan
    // rather than at seed 42, where there happens to be none: the first draft
    // claimed it at one seed and failed, which is the right way round. The point
    // is that the schema and the bands *permit* zero — a catalogue that could
    // not express a free viewpoint would put a price on one.
    const acrossSeeds: number[] = [];

    for (let seed = 1; seed <= 60; seed += 1) {
      for (const destination of DESTINATIONS) {
        acrossSeeds.push(
          ...activitiesFor(destination, seed).map((activity) => activity.price),
        );
      }
    }

    expect(acrossSeeds.some((price) => price === 0)).toBe(true);

    for (const destination of DESTINATIONS) {
      for (const activity of activitiesFor(destination, SEED)) {
        expect(activity.durationMinutes).toBeGreaterThan(0);
        expect(Number.isInteger(activity.price)).toBe(true);
      }
    }
  });

  it('closes some activities one day a week, and only on a Monday or Tuesday', () => {
    const closed = DESTINATIONS.flatMap((destination) =>
      activitiesFor(destination, SEED)
        .map((activity) => activity.closedWeekday)
        .filter((day): day is number => day !== null),
    );

    expect(closed.length).toBeGreaterThan(0);
    for (const day of closed) {
      expect([1, 2]).toContain(day);
    }
  });

  it('never shows the same name twice in one destination', () => {
    for (const destination of DESTINATIONS) {
      const names = activitiesFor(destination, SEED).map(
        (activity) => activity.name,
      );

      expect(new Set(names).size).toBe(names.length);
    }
  });
});
