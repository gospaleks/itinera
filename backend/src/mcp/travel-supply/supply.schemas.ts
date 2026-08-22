import { z } from 'zod';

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
