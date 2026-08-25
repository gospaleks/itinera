import type { SupplyReservation } from './supply-source';
import { toStayCard, type Booking } from './supply.schemas';

/**
 * Where holds and bookings are kept.
 *
 * **The second seam in this directory, and it exists for a different reason from
 * the first.** `SupplySource` is about *replaceability* — the catalogue is what a
 * real provider would supply. This one is about *identity*: a catalogue holds no
 * per-user data and so the agent and the stdio entry point may share one binding
 * (`supply-source.ts` says as much), but a booking is emphatically the
 * traveller's. That is precisely the split ADR-0003 makes, applied here rather
 * than to the catalogue.
 *
 * Two bindings are planned and the second is stage 4's:
 *
 * - {@link createMemoryBookingStore} — the demo path. Used by the stdio entry
 *   point and by every spec, holds rows for the life of the process, and
 *   deliberately ignores the caller, exactly as `createDemoProfileSource` does.
 * - `createUserBookingStore(bookingsService)` — stage 4's, over the `bookings`
 *   table, where the caller is a real user id from a verified JWT and
 *   `requireOwned` decides what they may see.
 *
 * ## Two rules every binding must keep
 *
 * **No method throws.** The invariant the whole supply surface holds, for the
 * reason `AllExceptionsFilter` returns early on `headersSent` (CLAUDE.md
 * §4.5.17): this runs inside a reply that has already begun streaming, so an
 * escaping exception truncates the traveller's answer and can never become an
 * error envelope. A store that cannot answer returns `null` or an empty list.
 *
 * **Expiry is evaluated on read, against the `now` the caller passes.** Never
 * against the wall clock, and never on a timer. PostgreSQL has no row TTL, a
 * sweeper would need a scheduler dependency with no other consumer (hard rule 1)
 * and multi-instance locking this deployment will never need, and a hold that
 * lapses the moment somebody looks at it is indistinguishable from one that
 * lapsed on a timer for every purpose this demonstration has (plan 05 decision
 * 4.7). Taking `now` as a parameter is also what lets a spec freeze it and what
 * will let stage 4 evaluate the same rule inside `SELECT … FOR UPDATE`.
 *
 * ## What it deliberately does not have
 *
 * **No `cancel`.** Cancelling is a REST concern on the user's own bookings
 * (`DELETE /bookings/{id}` in stage 4), not something a tool does — the same
 * reason `PATCH /trips/{id}` cannot touch an itinerary (§4.6.63). A tool that
 * could cancel would be a second door into a row the approval gate guards.
 */
export interface BookingStore {
  /**
   * Records a new hold or booking, or `null` for a caller that cannot be
   * identified.
   *
   * The reservation arrives fully formed — the source has already resolved,
   * priced and stamped it — so a store never re-prices and never decides
   * `expiresAt`. It writes what it is given and gives back what it wrote, with
   * an id of its own.
   */
  create(
    userId: string | undefined,
    reservation: Omit<SupplyReservation, 'id'>,
  ): Promise<SupplyReservation | null>;

  /**
   * The caller's live hold on one option, if they have one.
   *
   * What makes `create_booking` able to confirm a hold rather than double-book
   * (decision 4.7). "Live" means `held` **and** unexpired at `now`, which is
   * where the lazy expiry above actually happens.
   */
  findActiveHold(
    userId: string | undefined,
    optionId: string,
    now: Date,
  ): Promise<SupplyReservation | null>;

  /**
   * Turns a live hold into a confirmed booking.
   *
   * `null` when the id is unknown, is not the caller's, or names a hold that has
   * already lapsed — a lapsed hold is **not** silently confirmed, because the
   * price it was taken at may no longer be the price.
   */
  confirm(
    userId: string | undefined,
    id: string,
    now: Date,
  ): Promise<SupplyReservation | null>;

  /**
   * The caller's reservations, newest first, at most
   * {@link BOOKING_LIST_LIMIT}.
   *
   * Expiry is applied here too, so a list never shows a `held` row that has
   * lapsed. This is what the `supply://bookings/` resource enumeration reads.
   */
  list(userId: string | undefined, now: Date): Promise<SupplyReservation[]>;

  /** One reservation, or `null` when it is unknown or not the caller's. */
  read(
    userId: string | undefined,
    id: string,
    now: Date,
  ): Promise<SupplyReservation | null>;
}

/**
 * A reservation as everything outside this directory sees it.
 *
 * The same move `toStayCard` makes and for the same reason: written out field by
 * field, so widening `SupplyReservation` never silently widens what a tool
 * returns, what the `supply://bookings/{id}` resource serves, or what stage 4
 * stores in `option_snapshot`. A spread would give that away for free and take
 * the decision out of anyone's hands.
 *
 * It lives here rather than in `supply.schemas.ts` because that file must not
 * import `supply-source.ts` — the dependency already runs the other way, and a
 * cycle between the two would be a real one rather than a type-only one the
 * moment either grows a value export the other needs.
 */
export function toBooking(reservation: SupplyReservation): Booking {
  return {
    id: reservation.id,
    status: reservation.status,
    option: toStayCard(reservation.option),
    checkIn: reservation.checkIn,
    nights: reservation.nights,
    guests: reservation.guests,
    total: reservation.total,
    currency: reservation.currency,
    expiresAt: reservation.expiresAt,
    tripId: reservation.tripId,
  };
}
