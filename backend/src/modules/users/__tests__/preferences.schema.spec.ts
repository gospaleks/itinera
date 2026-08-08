import {
  PREFERENCES_SCHEMA_VERSION,
  TravelPreferencesSchema,
  UpdatePreferencesRequestSchema,
  emptyPreferences,
  parseStoredPreferences,
} from '../dto';

describe('TravelPreferencesSchema', () => {
  it('completes the empty document registration writes', () => {
    // `travel_profiles.preferences` defaults to `{}` and phase 1 never wrote
    // anything else, so every existing row takes this path. It has to produce a
    // full document without a data migration, which is what the defaults are for.
    expect(parseStoredPreferences({})).toEqual({
      schemaVersion: PREFERENCES_SCHEMA_VERSION,
      homeCity: null,
      homeAirport: null,
      budgetTier: null,
      currency: null,
      interests: [],
      pace: null,
      mornings: null,
      dietary: [],
      accommodationType: null,
      mobility: null,
      avoid: [],
    });
  });

  it('stamps the schema version so a later version knows what it is reading', () => {
    expect(emptyPreferences().schemaVersion).toBe(PREFERENCES_SCHEMA_VERSION);
  });

  it('rejects an unknown field rather than dropping it', () => {
    // The closed schema is the contract phase 3's `update_preferences` tool is
    // written against. Stripping instead of rejecting would let a caller believe
    // it had saved something it had not.
    expect(
      TravelPreferencesSchema.safeParse({ favouriteColour: 'blue' }).success,
    ).toBe(false);
  });

  it('normalises three-letter codes before validating them', () => {
    // Order matters: Zod 4 runs a format check before transforms appended after
    // it, so `regex().toUpperCase()` would reject the input it exists to fix.
    const parsed = TravelPreferencesSchema.parse({
      homeAirport: ' beg ',
      currency: 'eur',
    });

    expect(parsed.homeAirport).toBe('BEG');
    expect(parsed.currency).toBe('EUR');
  });

  it('rejects a code that is not three letters', () => {
    expect(
      TravelPreferencesSchema.safeParse({ homeAirport: 'BEOGRAD' }).success,
    ).toBe(false);
    expect(TravelPreferencesSchema.safeParse({ currency: '840' }).success).toBe(
      false,
    );
  });

  it('rejects a value outside a closed vocabulary', () => {
    expect(
      TravelPreferencesSchema.safeParse({ budgetTier: 'luxury' }).success,
    ).toBe(false);
    expect(
      TravelPreferencesSchema.safeParse({ interests: ['skydiving'] }).success,
    ).toBe(false);
  });

  it('caps the free-text avoid list', () => {
    expect(
      TravelPreferencesSchema.safeParse({
        avoid: Array.from({ length: 11 }, (_, i) => `entry ${i}`),
      }).success,
    ).toBe(false);

    expect(
      TravelPreferencesSchema.safeParse({ avoid: ['x'.repeat(41)] }).success,
    ).toBe(false);
  });
});

describe('parseStoredPreferences', () => {
  it('falls back to the empty document rather than throwing', () => {
    // A row this schema cannot read is our bug, not the user's, and preferences
    // are advisory — failing a chat turn over one would be the worse answer.
    // The write path does not inherit the leniency: it validates the merged
    // document before storing it.
    expect(parseStoredPreferences({ schemaVersion: 99 })).toEqual(
      emptyPreferences(),
    );
    expect(parseStoredPreferences(null)).toEqual(emptyPreferences());
    expect(parseStoredPreferences('not an object')).toEqual(emptyPreferences());
  });
});

describe('UpdatePreferencesRequestSchema', () => {
  it('rejects an empty patch', () => {
    expect(UpdatePreferencesRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects schemaVersion, which the server owns', () => {
    expect(
      UpdatePreferencesRequestSchema.safeParse({ schemaVersion: 1 }).success,
    ).toBe(false);
  });

  it('applies no defaults, so an absent field stays absent', () => {
    // Load-bearing for the merge. A default here would materialise every absent
    // key and the spread in `updatePreferences` would overwrite stored answers
    // with nulls — a PATCH that behaves like a PUT.
    const parsed = UpdatePreferencesRequestSchema.parse({ pace: 'relaxed' });

    expect(Object.keys(parsed)).toEqual(['pace']);
  });

  it('accepts null for a single-value field and an empty array for a list', () => {
    expect(
      UpdatePreferencesRequestSchema.safeParse({ homeCity: null }).success,
    ).toBe(true);
    expect(
      UpdatePreferencesRequestSchema.safeParse({ interests: [] }).success,
    ).toBe(true);
    // A list is cleared with `[]`, not with `null`: nullable lists would need
    // mapping back to `[]` somewhere before the dense document accepted them.
    expect(
      UpdatePreferencesRequestSchema.safeParse({ interests: null }).success,
    ).toBe(false);
  });
});
