import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { TRIP_STATUSES } from '../../../database/schema/trips';
import type { Trip } from '../../../database/schema/trips';
import {
  ItinerarySchema,
  type Itinerary,
  type ItineraryInput,
} from './itinerary.schema';

/**
 * The status vocabulary, derived from the `pgEnum` so the two cannot drift.
 *
 * Here rather than in `itinerary.schema.ts`, which would be its natural home,
 * because that file is inside the stdio MCP server's import closure and this
 * line is a *value* import of the Drizzle schema. See the note there.
 */
export const TripStatusSchema = z.enum(TRIP_STATUSES);

/**
 * The two trip shapes the API serves, and why there are two.
 *
 * A saved itinerary is the largest document this application stores, and a list
 * of them is the one place that size becomes a problem: rendering a sidebar of
 * twenty trips would ship twenty full plans to draw twenty lines of text. So the
 * list answers `TripSummary` — everything a list row needs and nothing else —
 * and `GET /trips/{id}` answers the whole thing.
 *
 * **The summary's `destination`, `startDate`, `endDate` and `dayCount` are
 * derived, never stored.** They live inside the itinerary document and the
 * repository reads them out of it with jsonb operators; there is no second copy
 * in a column. See the note on the `trips` table.
 */

const TripBaseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: TripStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/**
 * A row in a list of trips.
 *
 * Every derived field is nullable because the itinerary it came from may not
 * carry it — `startDate` is optional in the document, and a plan can legitimately
 * have no days yet. `dayCount` is a number rather than nullable, because "no
 * days" is `0` and not "unknown".
 */
export const TripSummarySchema = TripBaseSchema.extend({
  destination: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dayCount: z.number().int().nonnegative(),
});

export type TripSummary = z.infer<typeof TripSummarySchema>;

export class TripSummaryDto extends createZodDto(TripSummarySchema) {}

/**
 * The list envelope.
 *
 * An object with a `trips` member rather than a bare array, matching
 * `GET /agent/threads`. A top-level array cannot grow a field — a count, a
 * cursor — without breaking every client that parsed it.
 */
export const TripListResponseSchema = z.object({
  trips: z.array(TripSummarySchema),
});

export type TripListResponse = z.infer<typeof TripListResponseSchema>;

export class TripListResponseDto extends createZodDto(TripListResponseSchema) {}

/** One trip in full, itinerary included. */
export const TripResponseSchema = TripBaseSchema.extend({
  itinerary: ItinerarySchema,
});

export type TripResponse = z.infer<typeof TripResponseSchema>;

export class TripResponseDto extends createZodDto(TripResponseSchema) {}

/**
 * Domain object to wire format.
 *
 * Explicit rather than a spread, for the reason `toUserResponse` is explicit:
 * `z.iso.datetime()` rejects a `Date` instance, so a forgotten conversion fails
 * loudly through the serialiser rather than quietly emitting the wrong type.
 *
 * The itinerary arrives already parsed on a read — the service is what turns
 * the column's `Record<string, unknown>` into an `Itinerary`, because it is also
 * what decides what to do when it cannot.
 *
 * **On a write it arrives as an `ItineraryInput`, one field short.** Both create
 * paths echo the document they just sent rather than reading the row back, and
 * since `schemaVersion` became the server's alone that document no longer
 * carries one — while the response must, because a client reading a plan needs
 * to know which shape it is reading. Normalising here rather than at the two
 * call sites keeps the rule in the one function that builds every trip response:
 * a stored trip always reports a version, whichever shape its caller held.
 *
 * The parse is idempotent on an already-stored itinerary, so the read path is
 * unchanged, and it cannot fail on either — both inputs have been through the
 * same schema already.
 */
export function toTripResponse(
  trip: Trip,
  itinerary: Itinerary | ItineraryInput,
): TripResponse {
  return {
    id: trip.id,
    title: trip.title,
    status: trip.status,
    itinerary: ItinerarySchema.parse(itinerary),
    createdAt: trip.createdAt.toISOString(),
    updatedAt: trip.updatedAt.toISOString(),
  };
}
