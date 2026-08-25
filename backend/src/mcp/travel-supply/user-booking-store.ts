import type {
  BookingWithOption,
  BookingsService,
} from '../../modules/bookings';
import type { BookingStore } from './booking-store';
import type { SupplyReservation } from './supply-source';
import { BOOKING_LIST_LIMIT } from './travel-supply.constants';

/**
 * The real binding of {@link BookingStore}: the `bookings` table, through the
 * module that owns it.
 *
 * **This is the ADR-0003 split applied to the thing it was really about.** The
 * catalogue is *not* per-user, so the agent and the stdio entry point share one
 * `SupplySource` — `supply-source.ts` says so. A booking is emphatically the
 * traveller's, so it gets two bindings: `createMemoryBookingStore` for a process
 * that has no caller, and this one for a chat turn that has a verified JWT
 * behind it. Neither the tools nor the source change between them; only this
 * object does.
 *
 * **`stdio-entrypoints.spec.ts` names this file as forbidden** in the supply
 * server's import closure, and has done since stage 2, before the file existed.
 * That is deliberate — a static guard written after the thing it guards is a
 * guard nobody watched fail. It reaches `BookingsService`, which reaches Drizzle
 * and `pg`; a subprocess that opens no connection must have no path to it.
 *
 * **Every method takes `userId` and every method *uses* it**, which is the whole
 * difference from the memory binding, where every method takes it and discards
 * it. An absent caller answers `null` rather than reading somebody's rows: on
 * this path `userId` comes from `MASTRA_RESOURCE_ID_KEY` and therefore from a
 * verified token, so `undefined` means the context was built somewhere it should
 * not have been (hard rule 4).
 *
 * **No method throws**, the invariant the whole supply surface holds: this runs
 * inside a reply that has already begun streaming, where `AllExceptionsFilter`
 * returns early on `headersSent` (CLAUDE.md §4.5.17), so an escaping exception
 * truncates the traveller's answer and can never become an error envelope. The
 * service *does* throw — `requireOwned` raises 403/404 for its HTTP callers — so
 * every call here is wrapped and every failure becomes `null`. That collapse is
 * not a loss of fidelity for this caller: a model has no status vocabulary, and
 * telling it apart would hand it a probe for whether somebody else's booking id
 * exists (§4.6.65).
 */
export function createUserBookingStore(
  bookings: BookingsService,
): BookingStore {
  return {
    async create(userId, reservation) {
      if (!userId) {
        return null;
      }

      try {
        const row = await bookings.create(userId, {
          option: reservation.option,
          optionId: reservation.option.id,
          checkIn: reservation.checkIn,
          nights: reservation.nights,
          guests: reservation.guests,
          total: reservation.total,
          currency: reservation.currency,
          // The source only ever produces these two on a write path; `expired`
          // and `cancelled` are outcomes, never something a caller asks for.
          status: reservation.status === 'held' ? 'held' : 'confirmed',
          expiresAt: reservation.expiresAt,
          tripId: reservation.tripId,
        });

        return row === null
          ? null
          : toReservation({ booking: row, option: reservation.option });
      } catch {
        return null;
      }
    },

    async findActiveHold(userId, optionId, now) {
      if (!userId) {
        return null;
      }

      try {
        const found = await bookings.findActiveHold(userId, optionId, now);

        return found === null ? null : toReservation(found);
      } catch {
        return null;
      }
    },

    async confirm(userId, id, now) {
      if (!userId) {
        return null;
      }

      try {
        const confirmed = await bookings.confirm(userId, id, now);

        return confirmed === null ? null : toReservation(confirmed);
      } catch {
        return null;
      }
    },

    async list(userId, now) {
      if (!userId) {
        return [];
      }

      try {
        const rows = await bookings.listWithOptions(
          userId,
          now,
          BOOKING_LIST_LIMIT,
        );

        return rows.map(toReservation);
      } catch {
        return [];
      }
    },

    async read(userId, id, now) {
      if (!userId) {
        return null;
      }

      try {
        return toReservation(await bookings.get(userId, id, now));
      } catch {
        // Unknown, somebody else's, or an unreadable snapshot — all `null`
        // here. See the note on the factory for why the model is told no more
        // than that.
        return null;
      }
    },
  };
}

/**
 * A row plus its parsed snapshot, as the supply surface sees it.
 *
 * The inverse of `toBooking`, and written field by field for the same reason: a
 * column added to `bookings` must not silently appear in what a tool returns and
 * what the `supply://bookings/{id}` resource serves. `userId` in particular has
 * no business crossing this line — the caller already knows who they are.
 */
function toReservation({
  booking,
  option,
}: BookingWithOption): SupplyReservation {
  return {
    id: booking.id,
    status: booking.status,
    option,
    checkIn: booking.checkIn,
    nights: booking.nights,
    guests: booking.guests,
    total: booking.totalAmount,
    currency: booking.currency,
    expiresAt: booking.expiresAt?.toISOString() ?? null,
    tripId: booking.tripId,
  };
}
