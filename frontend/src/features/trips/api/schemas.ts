import { z } from "zod"

/**
 * The trip and itinerary documents.
 *
 * A **mirror** of `backend/src/modules/trips/dto/` — `itinerary.schema.ts` and
 * `trip.dto.ts` — and meant to be updated in the same change that changes
 * either. Both halves live in this repository, so mirroring the server's bounds
 * is the boundary validation plan 04 D5 asks for rather than a hostage to a
 * deployment ordering. Conventions §10.3 settles the tie: **where the two
 * disagree the client is wrong.**
 *
 * Three properties are load-bearing and easy to lose:
 *
 * - **The document is dense on the way out.** Every field is always present in a
 *   response; an unset scalar is `null` and `days` is `[]`, never absent. So a
 *   reader may ask what a value *is* without first asking whether the key exists
 *   — the same contract the preferences document carries.
 * - **`schemaVersion` is the server's.** It is read here and never sent. It is
 *   typed `z.number().int()` rather than `z.literal(1)` deliberately: this is a
 *   *reader*, and a client that hard-refuses a document written by a newer
 *   server fails where it could have rendered.
 * - **`destination` and each item's `title` are the only required fields.** The
 *   smallest legal plan is one destination and no days, and `dayCount: 0` means
 *   "no days", not "unknown".
 *
 * This file is the feature's public surface (conventions §3), alongside its
 * read-only query hooks. Its mutations are not.
 */

/** Bounds, mirrored so the client rejects what the server would. */
export const ITINERARY_MAX_DAYS = 30
export const ITINERARY_MAX_ITEMS_PER_DAY = 12

const TITLE_MAX_LENGTH = 120
const SUMMARY_MAX_LENGTH = 200
const NOTES_MAX_LENGTH = 400
const PLACE_MAX_LENGTH = 120

export const TRIP_STATUSES = [
  "draft",
  "planned",
  "completed",
  "archived",
] as const

export const TripStatusSchema = z.enum(TRIP_STATUSES)
export type TripStatus = z.infer<typeof TripStatusSchema>

/** Labels, so no screen derives one from the enum member. */
export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  draft: "Draft",
  planned: "Planned",
  completed: "Completed",
  archived: "Archived",
}

/**
 * One thing to do, at one place, at one time.
 *
 * `lat`/`lon` are both nullable and independently so, which is why the map reads
 * them as a pair and skips an item carrying only one: a marker at longitude zero
 * because latitude was missing is worse than no marker.
 */
export const ItineraryItemSchema = z.object({
  title: z.string().min(1).max(TITLE_MAX_LENGTH),
  /** `HH:MM`, 24-hour, local to the destination. No timezone is stored. */
  startTime: z.string().nullable(),
  place: z.string().max(PLACE_MAX_LENGTH).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lon: z.number().min(-180).max(180).nullable(),
  notes: z.string().max(NOTES_MAX_LENGTH).nullable(),
  /** In the itinerary's `currency`, per person. `null` when not estimated. */
  cost: z.number().nonnegative().nullable(),
})

export type ItineraryItem = z.infer<typeof ItineraryItemSchema>

export const ItineraryDaySchema = z.object({
  /** 1-based, and carried in the document rather than inferred from the index. */
  day: z.number().int().min(1).max(ITINERARY_MAX_DAYS),
  /** `YYYY-MM-DD`. */
  date: z.string().nullable(),
  summary: z.string().max(SUMMARY_MAX_LENGTH).nullable(),
  items: z.array(ItineraryItemSchema).max(ITINERARY_MAX_ITEMS_PER_DAY),
})

export type ItineraryDay = z.infer<typeof ItineraryDaySchema>

export const ItinerarySchema = z.object({
  schemaVersion: z.number().int(),
  destination: z.string().min(1).max(TITLE_MAX_LENGTH),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  /** ISO 4217, upper-cased by the server. */
  currency: z.string().nullable(),
  days: z.array(ItineraryDaySchema).max(ITINERARY_MAX_DAYS),
})

export type Itinerary = z.infer<typeof ItinerarySchema>

const TripBaseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: TripStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

/**
 * A row in the trip list.
 *
 * `destination`, `startDate`, `endDate` and `dayCount` are **derived in SQL from
 * the itinerary document** and have no columns of their own, so the list ships
 * no plans at all. Every derived field is nullable except `dayCount`, because
 * "no days" is `0` rather than unknown — and note `startDate`/`endDate` are
 * plain strings here rather than dates, matching the server, which reads them
 * straight out of the jsonb without re-validating.
 */
export const TripSummarySchema = TripBaseSchema.extend({
  destination: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dayCount: z.number().int().nonnegative(),
})

export type TripSummary = z.infer<typeof TripSummarySchema>

/**
 * The list envelope.
 *
 * An object with a `trips` member rather than a bare array, matching
 * `GET /agent/threads`. Unpaginated, newest first, bounded at 100 by the server.
 */
export const TripListResponseSchema = z.object({
  trips: z.array(TripSummarySchema),
})

export type TripListResponse = z.infer<typeof TripListResponseSchema>

/** One trip in full, itinerary included. */
export const TripResponseSchema = TripBaseSchema.extend({
  itinerary: ItinerarySchema,
})

export type Trip = z.infer<typeof TripResponseSchema>

/**
 * The edit form's shape — the only two things a client may change.
 *
 * **`itinerary` is deliberately absent, and sending it is a 400 rather than an
 * ignored key** (`UpdateTripRequestSchema` is a `strictObject`). A plan changes
 * exactly one way: the agent proposes and the user approves through
 * `POST /agent/chat/approval`. A patch that could rewrite the document would be
 * a second door into it that skips the gate stage 4 exists for.
 *
 * Both fields are required *here* while both are optional on the wire, because
 * the dialog renders both and submits only what the user actually touched — an
 * empty patch is itself a 400 (`.refine`, "Provide at least one field to
 * update").
 */
export const UpdateTripFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the trip a name.")
    .max(TITLE_MAX_LENGTH),
  status: TripStatusSchema,
})

export type UpdateTripFormInput = z.input<typeof UpdateTripFormSchema>
export type UpdateTripFormValues = z.output<typeof UpdateTripFormSchema>

/** What actually travels: whichever of the two the user changed. */
export type UpdateTripPatch = Partial<UpdateTripFormValues>
