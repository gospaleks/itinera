// Deep import rather than the `mcp/travel-supply` barrel — see `booking.dto.ts`.
import { toStayCard } from '../../mcp/travel-supply/supply.schemas';
import type { BookingWithOption } from './bookings.service';
import type { BookingResponse } from './dto';

/**
 * One booking as the API serves it.
 *
 * **Field by field rather than a spread**, the same discipline `toStayCard` and
 * `toBooking` keep and for the same reason: adding a column to `bookings` must
 * never silently widen what the API returns. A spread would give that away for
 * free and take the decision out of anyone's hands — and here it would leak
 * `userId` into a response, which is exactly the class of mistake
 * `@ZodSerializerDto` exists to catch as a second line rather than a first.
 *
 * `option` is narrowed to the **card**: the stored snapshot keeps the ranking
 * fields — distance to centre, minimum nights, the resolved destination — and a
 * confirmed booking has no further use for them. The row remembers everything;
 * the response shows what a card renders.
 */
export function toBookingResponse({
  booking,
  option,
}: BookingWithOption): BookingResponse {
  return {
    id: booking.id,
    tripId: booking.tripId,
    optionId: booking.optionId,
    status: booking.status,
    checkIn: booking.checkIn,
    nights: booking.nights,
    guests: booking.guests,
    total: booking.totalAmount,
    currency: booking.currency,
    expiresAt: booking.expiresAt?.toISOString() ?? null,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
    option: toStayCard(option),
  };
}
