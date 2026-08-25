import { z } from "zod"

/**
 * What `/api/v1/bookings` speaks.
 *
 * Restated from the backend's DTO rather than shared — the two projects have no
 * code in common and the wire is the contract (§4.9.1) — and **permissive where
 * it can afford to be**: `status` is a plain string rather than an enum, so a
 * fifth one added server-side lists rather than blanking the page. What a row
 * *renders* branches on the four it knows and falls back to showing the value.
 */

/**
 * The four a booking can be in.
 *
 * `held` is the only one that changes on its own: it lapses when somebody reads
 * it, which is why this page has a countdown at all. `cancelled` is the one the
 * traveller causes, and it is a status rather than a deletion — the row survives
 * so the record of what happened is not quietly rewritten.
 */
export const BOOKING_STATUSES = [
  "held",
  "confirmed",
  "expired",
  "cancelled",
] as const

export type BookingStatus = (typeof BOOKING_STATUSES)[number]

export const BookingSummarySchema = z.object({
  id: z.uuid(),
  /** The trip it is filed against, or null — a booking outlives the plan. */
  tripId: z.uuid().nullable(),
  optionId: z.string(),
  status: z.string(),
  /** `YYYY-MM-DD`. A calendar day in the destination, never an instant. */
  checkIn: z.string(),
  nights: z.number(),
  guests: z.number(),
  /** Integer, major units. The catalogue quotes whole euros. */
  total: z.number(),
  currency: z.string(),
  /** ISO 8601, and non-null **only** while `held`. The countdown's deadline. */
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /**
   * The four option fields, all nullable because the server derives them from
   * the stored snapshot with `->>` rather than reading columns — a document
   * written before a field existed simply lists it as unknown.
   */
  optionName: z.string().nullable(),
  optionKind: z.string().nullable(),
  optionNeighbourhood: z.string().nullable(),
  optionDestination: z.string().nullable(),
})

export type BookingSummary = z.infer<typeof BookingSummarySchema>

export const BookingListResponseSchema = z.object({
  bookings: z.array(BookingSummarySchema),
})

/** Whether a booking is still ahead of the traveller, or already history. */
export function isActive(booking: BookingSummary): boolean {
  return booking.status === "held" || booking.status === "confirmed"
}
