import { z } from 'zod';

import { CurrencyCodeSchema } from '../../users/dto';

/**
 * The shape of `trips.itinerary`.
 *
 * The same arrangement as `TravelPreferencesSchema`: the column stays `jsonb` so
 * the plan's shape can grow without a migration, and this closed, versioned
 * schema is what actually governs its contents. Everything that writes the
 * column passes through here — `POST /trips` and the agent's `save_trip` tool —
 * and both use `.parse`, not `.safeParse`.
 *
 * **It is deliberately tight, and the reason is token cost rather than taste.**
 * This schema is serialised into `save_trip`'s tool definition and sent to the
 * model on *every* turn, whether or not the turn saves anything. A JSON Schema
 * costs roughly 1.6 characters per token rather than the 4 a prose estimate
 * assumes (CLAUDE.md §4.6.49), so every optional field and every long
 * `.describe()` here is paid perpetually. Fields earn their place by being
 * something the phase 4 map or cost view cannot render without.
 *
 * The caps are not cosmetic either. `jsonb` has no size bound and a model asked
 * for "a month in Japan" will happily emit one; without a ceiling the only limit
 * on what lands in the column is how long the model felt like writing.
 *
 * **This file imports nothing but `zod` and the users DTO, and it must stay that
 * way.** It is reached from `save_trip`'s `inputSchema`, and therefore from the
 * import closure of the stdio MCP entry point, which
 * `mcp/travel-profile/__tests__/stdio-entrypoint.spec.ts` walks and asserts is
 * free of the database layer. `TripStatusSchema` consequently lives in
 * `trip.dto.ts` rather than here, even though it belongs to the same vocabulary:
 * it is derived from the `pgEnum`, and importing that would drag `drizzle-orm`
 * into a subprocess that opens no connection.
 */

/**
 * The version stamped into every itinerary this code writes.
 *
 * Same purpose as `PREFERENCES_SCHEMA_VERSION`: nothing branches on it yet,
 * which is exactly why it is written now. When a field is renamed,
 * `parseStoredItinerary` gains a branch for the older number and every stored
 * row already carries the number it needs to be read by.
 */
export const ITINERARY_SCHEMA_VERSION = 1;

/** How many days one saved plan may hold, and how many entries a day may have. */
export const ITINERARY_MAX_DAYS = 30;
export const ITINERARY_MAX_ITEMS_PER_DAY = 12;

/** Free-text lengths, bounded for the same reason the day counts are. */
const TITLE_MAX_LENGTH = 120;
const SUMMARY_MAX_LENGTH = 200;
const NOTES_MAX_LENGTH = 400;
const PLACE_MAX_LENGTH = 120;

/** `HH:MM`, 24-hour. Local to the destination; no timezone is stored. */
const TimeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be a 24-hour time, e.g. 09:30');

/**
 * One thing to do, at one place, at one time.
 *
 * `lat`/`lon` are plain numbers rather than a PostGIS `geometry` column, and
 * that is a decision rather than a shortcut: nothing queries by distance, and a
 * geometry column would be a second copy of coordinates that are already in this
 * document — the mistake migration `0002_drop_home_city` undid. If a spatial
 * query ever appears, the column is derived from here, not stored beside it.
 */
export const ItineraryItemSchema = z.strictObject({
  title: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
  startTime: TimeOfDaySchema.nullable().default(null),
  place: z
    .string()
    .trim()
    .min(1)
    .max(PLACE_MAX_LENGTH)
    .nullable()
    .default(null),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lon: z.number().min(-180).max(180).nullable().default(null),
  notes: z
    .string()
    .trim()
    .min(1)
    .max(NOTES_MAX_LENGTH)
    .nullable()
    .default(null),
  /** In the itinerary's `currency`, per person. `null` when not estimated. */
  cost: z.number().nonnegative().finite().nullable().default(null),
});

export type ItineraryItem = z.infer<typeof ItineraryItemSchema>;

export const ItineraryDaySchema = z.strictObject({
  /** 1-based, and the position in the array — carried so a day can be named. */
  day: z.number().int().min(1).max(ITINERARY_MAX_DAYS),
  date: z.iso.date().nullable().default(null),
  summary: z
    .string()
    .trim()
    .min(1)
    .max(SUMMARY_MAX_LENGTH)
    .nullable()
    .default(null),
  items: z.array(ItineraryItemSchema).max(ITINERARY_MAX_ITEMS_PER_DAY),
});

export type ItineraryDay = z.infer<typeof ItineraryDaySchema>;

/**
 * A saved plan.
 *
 * `strictObject` throughout, so an unknown key is rejected rather than silently
 * stripped. That is what makes this a contract the `save_trip` tool can be
 * written against, and — with the same rule on the request DTOs — what makes
 * hard rule 4 structural here: there is no `userId` field, so a model cannot
 * express one.
 *
 * `days` may be empty. A plan with a destination and no days is a legitimate
 * intermediate state, and rejecting it would push the agent into inventing
 * filler to satisfy a validator.
 */
export const ItinerarySchema = z.strictObject({
  schemaVersion: z
    .literal(ITINERARY_SCHEMA_VERSION)
    .default(ITINERARY_SCHEMA_VERSION),

  destination: z.string().trim().min(1).max(TITLE_MAX_LENGTH),
  startDate: z.iso.date().nullable().default(null),
  endDate: z.iso.date().nullable().default(null),

  // Reused rather than rewritten, exactly as `convert_currency` reuses it: this
  // is the ISO 4217 check the travel profile already validates against, and it
  // carries the Zod 4 normalise-then-check ordering fix that a fresh one would
  // get wrong (docs/03-backend-conventions.md §3).
  currency: CurrencyCodeSchema.nullable().default(null),

  days: z.array(ItineraryDaySchema).max(ITINERARY_MAX_DAYS).default([]),
});

export type Itinerary = z.infer<typeof ItinerarySchema>;

/**
 * The same plan, as a *caller* may send it: everything above except
 * `schemaVersion`.
 *
 * **The version is the server's, exactly as it is for preferences**
 * (CLAUDE.md §4.5.29). `strictObject` therefore makes sending one a 400 rather
 * than an ignored key, and `ItinerarySchema.parse` fills in the current number
 * on the way to the column — so every stored document still carries a version
 * and no caller can claim to have written a different one.
 *
 * **It exists because a numeric literal is not portable into a tool
 * definition, and that cost a working agent for a whole stage.** `z.literal(1)`
 * becomes `{ type: 'number', const: 1 }`, which the AI SDK renders as
 * `enum: [1]` in a Gemini function declaration — and Gemini rejects a non-string
 * enum member outright:
 *
 * > Invalid value at 'tools[0].function_declarations[5].parameters
 * > .properties[1].value.properties[0].value.enum[0]' (TYPE_STRING), 1
 *
 * That is a **400 on the request itself**, before the prompt is read, so from
 * the moment `save_trip` joined the toolset in stage 5 *every* turn against the
 * real model failed — not only turns that saved a trip, because tool
 * declarations are sent whether or not a tool is used. Nothing caught it: every
 * spec in the suite drives a mock model, and stage 5's verification was the
 * Inspector, which validates against the MCP schema rather than a provider's.
 * Found in stage 6, by the first script since stage 5 that put a real model in
 * front of the shipped tool set.
 *
 * The general lesson, which is why this comment is long: **a schema is not only
 * a validator here, it is a wire format for a third party's function-calling
 * API**, and the subset those APIs accept is narrower than JSON Schema.
 */
export const ItineraryInputSchema = ItinerarySchema.omit({
  schemaVersion: true,
});

export type ItineraryInput = z.infer<typeof ItineraryInputSchema>;

/**
 * Reads whatever the `jsonb` column holds, and refuses to guess.
 *
 * **This is deliberately the opposite of `parseStoredPreferences`, and the
 * asymmetry is the point.** Preferences are advisory: a document that cannot be
 * parsed falls back to the empty one, because planning a trip without knowing
 * somebody likes museums is a better answer than failing the turn. An itinerary
 * is not advisory — it *is* the thing the user asked for. Serving half a plan,
 * or an empty one, as though it were the plan is worse than saying the plan
 * could not be read.
 *
 * So this returns `null` on failure and the caller decides. Unreachable today,
 * because the only writers parse strictly before inserting; it becomes reachable
 * the first time `ITINERARY_SCHEMA_VERSION` moves, which is when a branch for
 * the older number belongs here.
 */
export function parseStoredItinerary(raw: unknown): Itinerary | null {
  const parsed = ItinerarySchema.safeParse(raw ?? {});

  return parsed.success ? parsed.data : null;
}
