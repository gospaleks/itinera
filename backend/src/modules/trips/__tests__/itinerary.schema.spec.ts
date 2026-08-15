import {
  ITINERARY_MAX_DAYS,
  ITINERARY_MAX_ITEMS_PER_DAY,
  ITINERARY_SCHEMA_VERSION,
  ItinerarySchema,
  parseStoredItinerary,
} from '../dto/itinerary.schema';

/**
 * The itinerary contract.
 *
 * Two things make this worth asserting rather than reading. It is the schema a
 * *model* fills in, so every rule here is one the agent can get wrong at
 * runtime and nothing but validation will catch. And its read behaviour is
 * deliberately the opposite of `parseStoredPreferences`'s — an asymmetry that
 * looks like an oversight unless it is pinned down.
 */
describe('ItinerarySchema', () => {
  const minimal = { destination: 'Rome' };

  describe('defaults', () => {
    it('completes a minimal document rather than rejecting it', () => {
      // The agent will send exactly this on a "just save the destination" turn.
      // Every optional field defaults, so the stored document is dense in the
      // same way the preferences document is — an unset scalar is `null`, never
      // absent, and a client never has to distinguish the two.
      const parsed = ItinerarySchema.parse(minimal);

      expect(parsed).toEqual({
        schemaVersion: ITINERARY_SCHEMA_VERSION,
        destination: 'Rome',
        startDate: null,
        endDate: null,
        currency: null,
        days: [],
      });
    });

    it('completes an item, so a client never sees a missing field', () => {
      const parsed = ItinerarySchema.parse({
        destination: 'Rome',
        days: [{ day: 1, items: [{ title: 'Pantheon' }] }],
      });

      expect(parsed.days[0]).toEqual({
        day: 1,
        date: null,
        summary: null,
        items: [
          {
            title: 'Pantheon',
            startTime: null,
            place: null,
            lat: null,
            lon: null,
            notes: null,
            cost: null,
          },
        ],
      });
    });

    it('accepts a plan with no days at all', () => {
      // Not an oversight. A destination with no days yet is a legitimate
      // intermediate state, and rejecting it would push the agent into inventing
      // filler days to satisfy a validator.
      expect(ItinerarySchema.parse(minimal).days).toEqual([]);
    });
  });

  describe('the closed shape', () => {
    it('rejects a field it does not declare', () => {
      // `strictObject`, so an invented field is an error rather than silently
      // dropped. This is what lets `save_trip` be written against the schema:
      // the model finds out it guessed, instead of the guess vanishing.
      expect(() =>
        ItinerarySchema.parse({ ...minimal, budgetInEuros: 500 }),
      ).toThrow();
    });

    it('rejects an invented field inside an item', () => {
      // The nested case, which is the one a `strictObject` at the top level
      // would not have caught.
      expect(() =>
        ItinerarySchema.parse({
          destination: 'Rome',
          days: [{ day: 1, items: [{ title: 'Pantheon', bookingRef: 'X1' }] }],
        }),
      ).toThrow();
    });

    it('has no userId to supply', () => {
      // Hard rule 4 as a property of the schema. There is no field through
      // which a model could name a user, so `save_trip` cannot express a write
      // against somebody else's account.
      expect(() =>
        ItinerarySchema.parse({ ...minimal, userId: 'someone-else' }),
      ).toThrow();
    });

    it('will not take a schemaVersion other than the server’s', () => {
      expect(() =>
        ItinerarySchema.parse({ ...minimal, schemaVersion: 2 }),
      ).toThrow();
    });
  });

  describe('the caps', () => {
    const day = (n: number) => ({ day: 1, summary: `Day ${n}`, items: [] });

    it('rejects more days than the ceiling allows', () => {
      // `jsonb` has no size bound, so this is the only thing standing between a
      // model asked for "a month in Japan" and an unbounded document.
      const days = Array.from({ length: ITINERARY_MAX_DAYS + 1 }, (_, i) =>
        day(i),
      );

      expect(() => ItinerarySchema.parse({ ...minimal, days })).toThrow();
      expect(() =>
        ItinerarySchema.parse({
          ...minimal,
          days: days.slice(0, ITINERARY_MAX_DAYS),
        }),
      ).not.toThrow();
    });

    it('rejects more items in a day than the ceiling allows', () => {
      const items = Array.from(
        { length: ITINERARY_MAX_ITEMS_PER_DAY + 1 },
        (_, i) => ({ title: `Item ${i}` }),
      );

      expect(() =>
        ItinerarySchema.parse({ ...minimal, days: [{ day: 1, items }] }),
      ).toThrow();
    });
  });

  describe('field formats', () => {
    it('normalises a lower-case currency before checking it', () => {
      // The reused `CurrencyCodeSchema`, and the reason it is reused rather than
      // rewritten: it carries the Zod 4 ordering fix, so a model writing `eur`
      // is accepted and stored as `EUR` instead of being rejected by a regex
      // that ran before the transform.
      expect(
        ItinerarySchema.parse({ ...minimal, currency: 'eur' }).currency,
      ).toBe('EUR');
    });

    it('rejects a time that is not 24-hour HH:MM', () => {
      const withTime = (startTime: string) => ({
        destination: 'Rome',
        days: [{ day: 1, items: [{ title: 'Pantheon', startTime }] }],
      });

      expect(() => ItinerarySchema.parse(withTime('09:30'))).not.toThrow();
      expect(() => ItinerarySchema.parse(withTime('9:30'))).toThrow();
      expect(() => ItinerarySchema.parse(withTime('24:00'))).toThrow();
      expect(() => ItinerarySchema.parse(withTime('half past nine'))).toThrow();
    });

    it('rejects coordinates outside the globe', () => {
      const withCoords = (lat: number, lon: number) => ({
        destination: 'Rome',
        days: [{ day: 1, items: [{ title: 'Pantheon', lat, lon }] }],
      });

      expect(() => ItinerarySchema.parse(withCoords(41.9, 12.5))).not.toThrow();
      expect(() => ItinerarySchema.parse(withCoords(91, 12.5))).toThrow();
      expect(() => ItinerarySchema.parse(withCoords(41.9, 181))).toThrow();
    });

    it('rejects a negative cost', () => {
      expect(() =>
        ItinerarySchema.parse({
          destination: 'Rome',
          days: [{ day: 1, items: [{ title: 'Pantheon', cost: -5 }] }],
        }),
      ).toThrow();
    });
  });

  describe('parseStoredItinerary', () => {
    it('reads back a document this schema wrote', () => {
      const stored = ItinerarySchema.parse(minimal);

      expect(parseStoredItinerary(stored)).toEqual(stored);
    });

    it('answers null for a document it cannot read', () => {
      // **The deliberate inverse of `parseStoredPreferences`**, which falls back
      // to the empty document. Preferences are advisory, so guessing is better
      // than failing the turn; an itinerary *is* the thing the user asked for,
      // and serving half of it as though it were the plan is worse than saying
      // it could not be read. `TripsService` turns this `null` into a 500.
      expect(parseStoredItinerary({ notAnItinerary: true })).toBeNull();
      expect(parseStoredItinerary({})).toBeNull();
      expect(parseStoredItinerary(null)).toBeNull();
    });
  });
});
