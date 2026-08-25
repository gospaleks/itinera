import { z } from 'zod';

// Deep import rather than the `modules/users/dto` barrel, and for the reason
// `trip.tools.ts` deep-imports its own: this file is reachable from the stdio
// entry point stage 2 adds, and the barrel re-exports `preferences.dto` and
// `user.dto`, which pull `nestjs-zod` and a type reference to the users
// repository into a subprocess that opens no connection.
// `preferences.schema.ts` imports zod and nothing else.
import { INTERESTS } from '../../modules/users/dto/preferences.schema';

/**
 * The shapes the supply surface speaks in.
 *
 * Three of them, and the distinction between the first two is the one worth
 * reading carefully:
 *
 * - **`StayOption`** is what a `SupplySource` returns. It is the whole option,
 *   including the fields only the ranking and the model need.
 * - **`StayOptionCard`** is what travels in the *suspend payload*. That payload
 *   is persisted — into `mastra_workflow_snapshot` while the run waits, and into
 *   the transcript as part of a non-transient data part — so it is replayed on
 *   every later turn of the conversation. Everything in it is paid for more than
 *   once, which is why it carries what a card renders and nothing else
 *   (plan 05 §5, the Gemini note).
 * - **`SearchStaysInput`** is what the *model* sends. It is a wire format for
 *   somebody else's function-calling API, so it obeys the portability rule in
 *   `docs/03-backend-conventions.md` §3.1: no `z.literal`, no non-string enum
 *   member. `tool-schema-portability.spec.ts` enforces the class.
 *
 * Stage 0 ships the card fields and nothing more. Stage 1 may widen `StayOption`
 * as the catalogue grows; **`StayOptionCard` is pinned**, because widening it
 * widens what every conversation carries forever.
 */

/** `YYYY-MM-DD`. Dates cross this boundary as strings, never as `Date`. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const IsoDate = z
  .string()
  .regex(ISO_DATE, 'must be a calendar date in YYYY-MM-DD form');

/**
 * What kind of place a stay is.
 *
 * A string enum, so it renders as `enum: ['hotel', …]` and survives a Gemini
 * function declaration. The names are the traveller's words rather than an
 * industry taxonomy — the model has to put them in a sentence.
 */
export const STAY_KINDS = ['hotel', 'apartment', 'hostel'] as const;

export const StayKindSchema = z.enum(STAY_KINDS);

export type StayKind = (typeof STAY_KINDS)[number];

/**
 * Why an option is imperfect, when it is.
 *
 * `available` is the ordinary case. The other three exist because a catalogue
 * that always says yes teaches the agent nothing and demonstrates nothing: the
 * point of a simulation over a mock is that the agent meets problems it has to
 * reason around and explain (`00-project-overview.md` §5).
 */
export const STAY_AVAILABILITY = [
  'available',
  'sold_out',
  'minimum_stay',
  'over_budget',
] as const;

export const StayAvailabilitySchema = z.enum(STAY_AVAILABILITY);

export type StayAvailability = (typeof STAY_AVAILABILITY)[number];

/**
 * One option exactly as a card renders it.
 *
 * Prices are integers in the currency's major unit. Not minor units, and not
 * floats: this is a simulation whose numbers are read aloud in a demo, and a
 * rounding artefact in a price is a distraction that costs more than the
 * precision is worth.
 *
 * `highlights` is capped at three for the same reason the option count is capped
 * at four — it is persisted, and a model given room to write five sentences will.
 */
export const StayOptionCardSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: StayKindSchema,
  neighbourhood: z.string().min(1),
  pricePerNight: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** ISO 4217, upper case. Quoted, never converted — that is `convert_currency`'s job. */
  currency: z.string().length(3),
  /** 0–5, one decimal place. */
  rating: z.number().min(0).max(5),
  highlights: z.array(z.string().min(1)).max(3),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  availability: StayAvailabilitySchema,
  /**
   * One sentence saying what is wrong with this option, or `null`.
   *
   * Derived rather than stored, so the reason a card is flagged and the
   * `availability` it is flagged by cannot drift apart.
   */
  note: z.string().nullable(),
});

export type StayOptionCard = z.infer<typeof StayOptionCardSchema>;

/**
 * One option as the source knows it.
 *
 * Stage 0 adds exactly two fields over the card, and both are things the
 * *ranking* uses and the traveller does not need on a tile: how far the place is
 * from the centre, and the minimum stay it enforces. Stage 1 adds more.
 */
export const StayOptionSchema = StayOptionCardSchema.extend({
  distanceToCentreKm: z.number().nonnegative(),
  minimumNights: z.number().int().min(1),
  /**
   * Which destination the free-text `destination` actually resolved to.
   *
   * Source-only, dropped by {@link toStayCard}, and the reason is the lesson the
   * weather tool already carries (`open-meteo.ts`: "the tool reports back which
   * it picked so the agent can name it"). The model sends a place *name*, the
   * source resolves it, and without these two fields nothing downstream could
   * say which city it searched — so the agent could not name it and the traveller
   * could not correct it. It costs the persisted payload nothing, because the
   * card projection is written out field by field.
   */
  destinationId: z.string().min(1),
  destinationName: z.string().min(1),
});

export type StayOption = z.infer<typeof StayOptionSchema>;

/**
 * The card projection.
 *
 * Explicit field-by-field rather than a destructured rest, so adding a field to
 * `StayOption` never silently widens what is persisted. That is the whole reason
 * the two schemas are separate; a spread would give it away.
 */
export function toStayCard(option: StayOption): StayOptionCard {
  return {
    id: option.id,
    name: option.name,
    kind: option.kind,
    neighbourhood: option.neighbourhood,
    pricePerNight: option.pricePerNight,
    total: option.total,
    currency: option.currency,
    rating: option.rating,
    highlights: option.highlights,
    lat: option.lat,
    lon: option.lon,
    availability: option.availability,
    note: option.note,
  };
}

/**
 * What `search_stays` accepts from the model.
 *
 * `strictObject`, so an invented key — `userId` above all — is a validation
 * failure rather than an ignored field. That is hard rule 4 expressed in the
 * schema: naming another traveller is *unexpressible* here, not filtered later.
 *
 * `destination` is a place name rather than an id, and that is deliberate for
 * the reason the weather tool takes one (CLAUDE.md §4.5.45): an id from the
 * model is a guess, and a wrong guess produces confident results for the wrong
 * city rather than an error. The source resolves it and reports what it
 * resolved.
 */
export const SearchStaysInputSchema = z.strictObject({
  destination: z
    .string()
    .min(1)
    .describe('City or town to search in, as the traveller named it.'),
  checkIn: IsoDate.describe('First night, YYYY-MM-DD.'),
  nights: z.number().int().min(1).max(30).describe('How many nights, 1 to 30.'),
  guests: z
    .number()
    .int()
    .min(1)
    .max(8)
    .describe('How many people are staying, 1 to 8.'),
  budgetPerNight: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe(
      'Rough ceiling per night in the traveller’s currency. Omit or send null ' +
        'when they have not said.',
    ),
  kind: StayKindSchema.nullable()
    .optional()
    .describe('Only this kind of place. Omit or send null for any.'),
});

export type SearchStaysInput = z.infer<typeof SearchStaysInputSchema>;

/**
 * What the suspended run hands the client.
 *
 * `kind` discriminates because stage 3 adds an activities search that suspends
 * the same way, and a client switching on the payload should not have to infer
 * which it got from which fields are present.
 *
 * A **string** literal, not a `z.literal(1)`: this schema is not sent to the
 * model, but it is adjacent to one that is, and the rule in
 * `docs/03-backend-conventions.md` §3.1 is cheaper to keep than to remember when
 * it applies.
 */
export const StaySelectionSuspendSchema = z.object({
  kind: z.literal('stay'),
  /** What the traveller is choosing between, already projected to card size. */
  options: z.array(StayOptionCardSchema),
  /** What was searched for, so a reloaded page can caption the cards. */
  query: z.object({
    destination: z.string(),
    checkIn: IsoDate,
    nights: z.number().int(),
    guests: z.number().int(),
  }),
  /** One sentence for the client to render above the cards. */
  prompt: z.string(),
});

export type StaySelectionSuspend = z.infer<typeof StaySelectionSuspendSchema>;

/**
 * What resumes the run.
 *
 * One field, and it is an option id from the payload the server itself wrote —
 * never a free-text answer. Stage 3 validates it against the snapshot, so
 * choosing an option that was not offered is a 400 rather than a silent pick.
 */
export const StaySelectionResumeSchema = z.strictObject({
  selectedOptionId: z.string().min(1),
});

export type StaySelectionResume = z.infer<typeof StaySelectionResumeSchema>;

/**
 * What `check_availability` accepts from the model.
 *
 * The three fields that identify a quote and nothing else. **`optionId` is the
 * only channel through which a destination survives a round trip** — it is
 * parsed back into `stay_<destinationId>_<nn>` — so there is no `destination`
 * here to disagree with it, and an id the source cannot parse is an option that
 * simply cannot be found again rather than one found in the wrong city.
 */
export const CheckAvailabilityInputSchema = z.strictObject({
  optionId: z
    .string()
    .min(1)
    .describe('The id of an option from an earlier search.'),
  checkIn: IsoDate.describe('First night, YYYY-MM-DD.'),
  nights: z.number().int().min(1).max(30).describe('How many nights, 1 to 30.'),
});

export type CheckAvailabilityInput = z.infer<
  typeof CheckAvailabilityInputSchema
>;

/**
 * What `hold_option` and `create_booking` accept from the model.
 *
 * One schema for both, because they reserve the same thing and differ only in
 * how long the reservation lasts. Sharing it also makes it impossible for the
 * two to drift into accepting different fields, which is the failure
 * `CreateTripRequestSchema` being shared by `POST /trips` and `save_trip`
 * already prevents on the trips side (§4.6.64).
 *
 * **No `tripId`, though `SupplyReservationRequest` carries one.** Linking a
 * booking to a trip is only meaningful with the ownership check that goes with
 * it — `TripsService.requireOwned`, which the stdio process has no import path
 * to and which nothing calls until stage 4. An input the server accepts and
 * ignores is worse than an absent one: it reads as a working feature.
 *
 * **And no `userId`**, structurally — `strictObject` makes naming another
 * traveller a validation failure rather than a filtered field. Hard rule 4 in
 * the schema.
 */
export const ReserveOptionInputSchema = z.strictObject({
  optionId: z
    .string()
    .min(1)
    .describe('The id of the option the traveller chose.'),
  checkIn: IsoDate.describe('First night, YYYY-MM-DD.'),
  nights: z.number().int().min(1).max(30).describe('How many nights, 1 to 30.'),
  guests: z
    .number()
    .int()
    .min(1)
    .max(8)
    .describe('How many people are staying, 1 to 8.'),
});

export type ReserveOptionInput = z.infer<typeof ReserveOptionInputSchema>;

/**
 * The same schema **plus `tripId`**, for the binding that can honour it.
 *
 * **This is the answer to the objection written above, not a reversal of it.**
 * That note argues that a `tripId` the server accepts and ignores is worse than
 * an absent one, because it reads as a working feature — and it is right, which
 * is why the field is not on the shared schema. It is here instead, and
 * `createTravelSupplyTools` uses this one *only* when it is given something that
 * can prove a trip belongs to the caller. The stdio binding gets the schema
 * above and cannot express the question at all.
 *
 * So one tool name advertises two different input schemas depending on where it
 * is reached from. That sounds like a smell and is the third application of the
 * pattern ADR-0003 established: **one definition, parameterised by what the
 * transport can honour.** `search_stays` already suspends in-process and returns
 * over MCP for the same reason. A remote client has no user, therefore no trips,
 * therefore no honest way to answer this question — and offering it the field
 * anyway would be the exact failure the note above describes.
 *
 * Still `strictObject`, so `userId` remains unexpressible (hard rule 4).
 */
export const ReserveOptionWithTripInputSchema = ReserveOptionInputSchema.extend(
  {
    tripId: z
      .string()
      .nullable()
      .optional()
      .describe(
        'The saved trip this belongs to, when the traveller has one open. Omit ' +
          'or send null otherwise. Use an id from list_past_trips — never invent ' +
          'one.',
      ),
  },
);

export type ReserveOptionWithTripInput = z.infer<
  typeof ReserveOptionWithTripInputSchema
>;

/**
 * A hold or a booking, as a tool reports it and as the
 * `supply://bookings/{id}` resource serves it.
 *
 * Carries the **card** projection of the option rather than the whole
 * `StayOption`, for the reason {@link StayOptionCardSchema} exists: this
 * document is read by the model on every later turn and, from stage 4, stored in
 * `bookings.option_snapshot`. `distanceToCentreKm` and `minimumNights` are
 * ranking inputs that a confirmed booking has no further use for.
 *
 * The snapshot is the point rather than a side effect: the catalogue can be
 * re-rolled under a different `SEED`, or replaced by a real provider outright,
 * and a booking still says what was booked (plan 05 decision 4.1).
 */
export const BookingSchema = z.strictObject({
  id: z.string().min(1),
  /**
   * `expired` and `cancelled` are reported, never hidden.
   *
   * A hold that lapsed is a thing the agent has to be able to explain, and a
   * booking that silently disappears from a list is worse than one that says
   * what became of it.
   *
   * **This union is written out rather than derived from the `pgEnum`**, unlike
   * `BookingStatusSchema` in `modules/bookings/dto`, and the duplication is
   * deliberate: deriving it would be a *value* import of the Drizzle schema, and
   * this file is inside the stdio entry point's import closure, which must
   * contain no database layer (`stdio-entrypoints.spec.ts`). It is the same
   * trade `TripStatusSchema` makes in the other direction — there the derived
   * copy lives in the DTO layer for exactly this reason.
   */
  status: z.enum(['held', 'confirmed', 'expired', 'cancelled']),
  option: StayOptionCardSchema,
  checkIn: IsoDate,
  nights: z.number().int().min(1),
  guests: z.number().int().min(1),
  total: z.number().int().nonnegative(),
  currency: z.string().length(3),
  /** ISO 8601. When a hold lapses, or `null` for a confirmed booking. */
  expiresAt: z.string().nullable(),
  /**
   * The trip this is filed against, or `null`.
   *
   * What was *written*, which can differ from what was asked for — an unowned
   * trip drops the link rather than failing the booking. Always `null` over
   * stdio, where there is no user and therefore no trips.
   */
  tripId: z.string().nullable(),
});

export type Booking = z.infer<typeof BookingSchema>;

// ─── activities ────────────────────────────────────────────────────

/**
 * What an activity is *about*.
 *
 * **The traveller's own `interests` vocabulary, imported rather than restated.**
 * The preferences document already has these eight words
 * (`preferences.schema.ts`), the profile the agent is given is written in them,
 * and a second list here would be two ideas of one thing — the failure
 * `NewPasswordSchema` was exported to prevent on the frontend. It also makes
 * "search for things they like" a lookup rather than a mapping.
 */
export const ActivityCategorySchema = z.enum(INTERESTS);

export type ActivityCategory = z.infer<typeof ActivityCategorySchema>;

export const ACTIVITY_TIMES_OF_DAY = [
  'morning',
  'afternoon',
  'evening',
] as const;

export const ActivityTimeOfDaySchema = z.enum(ACTIVITY_TIMES_OF_DAY);

export type ActivityTimeOfDay = (typeof ACTIVITY_TIMES_OF_DAY)[number];

/**
 * One activity as a card renders it.
 *
 * Two deliberate differences from {@link StayOptionCardSchema}, both worth
 * defending rather than reading as an oversight:
 *
 * **No `availability` and no `note`.** "Sold out" for a walking tour is a thin
 * idea, activities are the *cut-first* item of plan 05 stage 3, and every field
 * here is persisted into the snapshot and replayed for the rest of the
 * conversation. What replaces it is `closedWeekday` on the source shape, which
 * *filters* — a museum shut on Mondays is why the `date` parameter means
 * anything.
 *
 * **`indoor` is on the card.** One boolean, and it is the only field in the whole
 * supply surface that lets the model pair an option with another tool it already
 * has: rain in the forecast makes an indoor activity the better suggestion.
 *
 * `price` is per person and **may be zero** — a viewpoint is free, and a
 * catalogue that cannot express that would price one.
 */
export const ActivityOptionCardSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  category: ActivityCategorySchema,
  neighbourhood: z.string().min(1),
  price: z.number().int().nonnegative(),
  currency: z.string().length(3),
  durationMinutes: z.number().int().positive(),
  timeOfDay: ActivityTimeOfDaySchema,
  rating: z.number().min(0).max(5),
  indoor: z.boolean(),
  highlights: z.array(z.string().min(1)).max(2),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export type ActivityOptionCard = z.infer<typeof ActivityOptionCardSchema>;

/** One activity as the source knows it. */
export const ActivityOptionSchema = ActivityOptionCardSchema.extend({
  distanceToCentreKm: z.number().nonnegative(),
  /**
   * The one day of the week this is shut, `0` Sunday … `6` Saturday, or `null`.
   *
   * Source-only, because it *removes* an activity from a dated search rather
   * than appearing on a card. A card the traveller cannot book on the day they
   * asked about is worse than one fewer card.
   */
  closedWeekday: z.number().int().min(0).max(6).nullable(),
  destinationId: z.string().min(1),
  destinationName: z.string().min(1),
});

export type ActivityOption = z.infer<typeof ActivityOptionSchema>;

/** The card projection. Field by field, for the reason on {@link toStayCard}. */
export function toActivityCard(option: ActivityOption): ActivityOptionCard {
  return {
    id: option.id,
    name: option.name,
    category: option.category,
    neighbourhood: option.neighbourhood,
    price: option.price,
    currency: option.currency,
    durationMinutes: option.durationMinutes,
    timeOfDay: option.timeOfDay,
    rating: option.rating,
    indoor: option.indoor,
    highlights: option.highlights,
    lat: option.lat,
    lon: option.lon,
  };
}

/**
 * What `search_activities` accepts from the model.
 *
 * Registered as a tool in stage 2, so it is already a wire format for a
 * function-calling API and obeys the same portability rule as
 * {@link SearchStaysInputSchema}: plain strings, numbers and enums **of strings**
 * (`docs/03-backend-conventions.md` §3.1). `tool-schema-portability.spec.ts`
 * walks every registered tool, so it covers this with no edit once the tool
 * exists.
 */
export const SearchActivitiesInputSchema = z.strictObject({
  destination: z
    .string()
    .min(1)
    .describe('City or town to search in, as the traveller named it.'),
  date: IsoDate.nullable()
    .optional()
    .describe(
      'The day they would do it, YYYY-MM-DD. Omit or send null for any day.',
    ),
  interests: z
    .array(ActivityCategorySchema)
    .max(INTERESTS.length)
    .nullable()
    .optional()
    .describe('Only these kinds of thing. Omit or send null for anything.'),
  timeOfDay: ActivityTimeOfDaySchema.nullable()
    .optional()
    .describe('Only activities that run at this time of day.'),
});

export type SearchActivitiesInput = z.infer<typeof SearchActivitiesInputSchema>;
