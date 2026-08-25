import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { BOOKING_STATUSES } from '../../../database/schema/bookings';
// Deep import rather than the `mcp/travel-supply` barrel, matching the reason
// `trip.tools.ts` deep-imports its own: the barrel pulls the simulated
// catalogue, the tools and the booking store into anything that wants one
// schema. This file needs the option shape and nothing else.
import { StayOptionCardSchema } from '../../../mcp/travel-supply/supply.schemas';

/**
 * The status vocabulary, derived from the `pgEnum` so the two cannot drift.
 *
 * The same move `TripStatusSchema` makes, and it lands in the DTO layer for the
 * same reason: this is a *value* import of the Drizzle schema, which the stdio
 * MCP server's import closure must not contain. The supply surface's
 * `BookingSchema` carries its own three-member union for exactly that reason —
 * it is reachable from `travel-supply-stdio.ts` — and this four-member one is
 * the superset that adds `cancelled`, whose only writer is `DELETE /bookings/{id}`.
 */
export const BookingStatusSchema = z.enum(BOOKING_STATUSES);

export type BookingStatus = z.infer<typeof BookingStatusSchema>;

/**
 * The two booking shapes the API serves, and why there are two.
 *
 * The same split as trips, arrived at from the same pressure: a booking carries
 * a full option snapshot, and a list of twenty would ship twenty of them —
 * highlights, coordinates, ranking fields and all — to draw twenty rows. So the
 * list answers `BookingSummary`, whose three option fields are read out of the
 * jsonb **in SQL**, and `GET /bookings/{id}` answers the whole thing.
 *
 * There is a second benefit and it is the one that matters more here: nothing on
 * the list path parses a snapshot, so a single unreadable document cannot take
 * the whole list down (`BookingSnapshotUnreadableException`).
 */

const BookingBaseSchema = z.object({
  id: z.uuid(),
  /** The trip this belongs to, or `null` — a booking outlives the plan. */
  tripId: z.uuid().nullable(),
  optionId: z.string(),
  status: BookingStatusSchema,
  /** `YYYY-MM-DD`. A calendar day, never an instant — see the column's note. */
  checkIn: z.string(),
  nights: z.number().int().positive(),
  guests: z.number().int().positive(),
  /** Integer, in the currency's major unit. */
  total: z.number().int().nonnegative(),
  currency: z.string(),
  /** ISO 8601. When a hold lapses; `null` for every other status. */
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/**
 * A row in a list of bookings.
 *
 * The three option fields are nullable because they are derived with `->>` from
 * a document that a future version may not carry — the same reasoning as
 * `TripSummary`'s derived fields. A row whose snapshot cannot be read at all
 * still lists, with those three as `null`, which is the whole point of deriving
 * them in SQL rather than parsing.
 */
export const BookingSummarySchema = BookingBaseSchema.extend({
  optionName: z.string().nullable(),
  optionKind: z.string().nullable(),
  optionNeighbourhood: z.string().nullable(),
  /**
   * The city. On the summary but **not** on `option` in the full response,
   * because it is not a card field — see the note on the projection.
   */
  optionDestination: z.string().nullable(),
});

export type BookingSummary = z.infer<typeof BookingSummarySchema>;

export class BookingSummaryDto extends createZodDto(BookingSummarySchema) {}

/** One booking in full, with the option exactly as it was when reserved. */
export const BookingResponseSchema = BookingBaseSchema.extend({
  /**
   * What was booked, frozen at the moment of booking.
   *
   * The **card** projection rather than the stored `StayOption`: the extra
   * fields on the source shape — distance to centre, minimum nights, the
   * resolved destination id — are ranking inputs a confirmed booking has no
   * further use for. The row keeps them; the response does not.
   */
  option: StayOptionCardSchema,
});

export type BookingResponse = z.infer<typeof BookingResponseSchema>;

export class BookingResponseDto extends createZodDto(BookingResponseSchema) {}

export const BookingListResponseSchema = z.object({
  bookings: z.array(BookingSummarySchema),
});

export type BookingListResponse = z.infer<typeof BookingListResponseSchema>;

export class BookingListResponseDto extends createZodDto(
  BookingListResponseSchema,
) {}

export const BookingIdParamSchema = z.object({ id: z.uuid() });

export class BookingIdParamDto extends createZodDto(BookingIdParamSchema) {}
