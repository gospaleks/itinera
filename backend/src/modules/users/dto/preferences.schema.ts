import { z } from 'zod';

/**
 * The shape of `travel_profiles.preferences`.
 *
 * The column stays `jsonb` so a new field costs no migration, but its contents
 * are governed by this closed, versioned schema (docs/plans/02-agent-core.md
 * §4.2). Everything that reads or writes the column passes through here: the two
 * `/users/me/preferences` routes, and the agent, which renders the document into
 * its system prompt.
 *
 * **One dense shape everywhere** — stored document, domain object and HTTP
 * response are the same object, with every field always present. An unset scalar
 * is `null` and an unset list is `[]`; nothing is ever merely absent. That is
 * what lets a patch merge be a plain spread (`{ ...stored, ...patch }`) and makes
 * "sending `null` clears the field" fall out of the spread rather than needing a
 * rule of its own. The alternative — storing only the keys the user set — costs a
 * few bytes less and buys a sparse/dense distinction that every caller then has
 * to remember.
 *
 * The vocabularies are `as const` tuples rather than TypeScript enums so that one
 * declaration serves as the Zod enum, the OpenAPI enum, and the union type the
 * prompt renderer switches on.
 */

/**
 * The version stamped into every document this code writes.
 *
 * Nothing branches on it yet, which is the point of writing it down now: when a
 * field is renamed or its vocabulary changes, `parseStoredPreferences` gains a
 * branch for the older number and every row already carries the number it needs
 * to be read by. Retrofitting a version onto unversioned rows is the migration
 * this avoids.
 */
export const PREFERENCES_SCHEMA_VERSION = 1;

export const BUDGET_TIERS = ['budget', 'mid', 'comfort'] as const;

export const INTERESTS = [
  'food',
  'culture',
  'history',
  'nature',
  'nightlife',
  'art',
  'shopping',
  'sport',
] as const;

export const PACES = ['relaxed', 'moderate', 'packed'] as const;

export const MORNINGS = ['early', 'late'] as const;

export const DIETARY = [
  'vegetarian',
  'vegan',
  'halal',
  'kosher',
  'gluten_free',
  'lactose_free',
  'nut_allergy',
] as const;

export const ACCOMMODATION_TYPES = ['hotel', 'apartment', 'hostel'] as const;

/** Walking tolerance, from "short distances only" to "happy to walk all day". */
export const MOBILITY = ['low', 'moderate', 'high'] as const;

/** How many free-text entries `avoid` accepts, and how long each may be. */
export const AVOID_MAX_ENTRIES = 10;
export const AVOID_MAX_LENGTH = 40;

/**
 * A three-letter code, upper-cased before it is checked.
 *
 * Normalise first and pipe into the check, never the other way round: Zod 4 runs
 * a format check before transforms appended after it, so `regex(...).toUpperCase()`
 * would reject the lower-case input it was meant to fix
 * (docs/03-backend-conventions.md §3).
 */
const threeLetterCode = (description: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.string().regex(/^[A-Z]{3}$/, description));

/** IATA airport code, e.g. `BEG`. */
export const IataCodeSchema = threeLetterCode(
  'Must be a three-letter IATA airport code',
);

/** ISO 4217 currency code, e.g. `EUR`. */
export const CurrencyCodeSchema = threeLetterCode(
  'Must be a three-letter ISO 4217 currency code',
);

/**
 * The travel profile, as stored and as served.
 *
 * `strictObject` rather than `object`: an unknown key is rejected, not silently
 * stripped. A closed schema is what makes this a contract phase 3's
 * `update_preferences` tool can be written against.
 *
 * Every field carries a `.default()`, which is what turns the `{}` that
 * registration writes into a complete document without a migration.
 */
export const TravelPreferencesSchema = z.strictObject({
  schemaVersion: z
    .literal(PREFERENCES_SCHEMA_VERSION)
    .default(PREFERENCES_SCHEMA_VERSION),

  homeCity: z.string().trim().min(1).max(80).nullable().default(null),
  homeAirport: IataCodeSchema.nullable().default(null),

  budgetTier: z.enum(BUDGET_TIERS).nullable().default(null),
  currency: CurrencyCodeSchema.nullable().default(null),

  interests: z.array(z.enum(INTERESTS)).max(INTERESTS.length).default([]),

  pace: z.enum(PACES).nullable().default(null),
  mornings: z.enum(MORNINGS).nullable().default(null),

  dietary: z.array(z.enum(DIETARY)).max(DIETARY.length).default([]),

  accommodationType: z.enum(ACCOMMODATION_TYPES).nullable().default(null),
  mobility: z.enum(MOBILITY).nullable().default(null),

  avoid: z
    .array(z.string().trim().min(1).max(AVOID_MAX_LENGTH))
    .max(AVOID_MAX_ENTRIES)
    .default([]),
});

export type TravelPreferences = z.infer<typeof TravelPreferencesSchema>;

/** The document a user who has set nothing has. */
export function emptyPreferences(): TravelPreferences {
  return TravelPreferencesSchema.parse({});
}

/**
 * Reads whatever the `jsonb` column holds into a complete document.
 *
 * Deliberately lenient. The column is typed `Record<string, unknown>` because
 * that is honestly what PostgreSQL guarantees, and the only document in it today
 * is the `{}` every registration writes — which the defaults above complete. A
 * row this schema cannot parse is our bug rather than the user's, and preferences
 * are advisory: failing a chat turn over one would be a worse answer than
 * planning a trip without knowing someone likes museums. So it falls back to the
 * empty document instead of throwing.
 *
 * The write path does not lose data to that leniency, because it validates the
 * *merged* document with `TravelPreferencesSchema.parse` before storing it.
 */
export function parseStoredPreferences(raw: unknown): TravelPreferences {
  const parsed = TravelPreferencesSchema.safeParse(raw ?? {});

  return parsed.success ? parsed.data : emptyPreferences();
}
