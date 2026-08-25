import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { BookingRow } from '../../database/schema/bookings';
// Deep import rather than the `mcp/travel-supply` barrel — see `booking.dto.ts`.
import {
  StayOptionSchema,
  type StayOption,
} from '../../mcp/travel-supply/supply.schemas';
import { TripsService } from '../trips';
import {
  BookingsRepository,
  type BookingSummaryRow,
} from './bookings.repository';
import type { BookingSummary } from './dto';
import {
  BookingAccessDeniedException,
  BookingNotFoundException,
  BookingSnapshotUnreadableException,
} from './exceptions';

/**
 * How many bookings a list returns.
 *
 * Matched to `BOOKING_LIST_LIMIT` in `travel-supply.constants.ts` rather than
 * imported from it, because the two are bounded by different things that happen
 * to agree today: that one bounds an MCP resource enumeration which runs on
 * every resource *read*, this one bounds an HTTP page. Importing it would tie a
 * page size to a protocol detail.
 */
export const BOOKING_LIST_LIMIT_HTTP = 50;

/** What a booking is, once its snapshot has been read back. */
export interface BookingWithOption {
  booking: BookingRow;
  option: StayOption;
}

/** What `create` is given — a priced reservation, not a request to price one. */
export interface CreateBookingInput {
  option: StayOption;
  optionId: string;
  checkIn: string;
  nights: number;
  guests: number;
  total: number;
  currency: string;
  status: 'held' | 'confirmed';
  expiresAt: string | null;
  tripId?: string | null;
}

/**
 * Owns `bookings`.
 *
 * **Every method takes a plain `userId`, never an `AgentRequestContext`**, for
 * the reason `TripsService`'s doc gives: `src/modules/` must not import
 * `src/agent/`, and a context is a value only a chat turn has while this service
 * also serves three HTTP routes that never build one. The agent-side adapter is
 * `createUserBookingStore`, exactly as `createUserTripSource` is for trips.
 *
 * **Ownership is checked here and nowhere else**, and answered as 403/404 rather
 * than collapsed — the same decision `/trips` and `/agent/threads` already made,
 * kept identical so a client does not have to learn which owned resources
 * distinguish the two (`BookingAccessDeniedException`).
 *
 * ## The expiry rule, which is the only interesting thing in this file
 *
 * A hold lapses **when somebody reads it**, never on a timer. Nothing sweeps
 * this table: PostgreSQL has no row TTL, a sweeper would need a scheduler
 * dependency with no other consumer (hard rule 1) plus multi-instance locking
 * this deployment will never need, and for every purpose this demonstration has,
 * a hold that lapses when observed is indistinguishable from one that lapsed on
 * a timer (plan 05 decision 4.7).
 *
 * So `expireDueHolds` runs at the head of every read path, and it is **one
 * set-based statement** rather than the `SELECT … FOR UPDATE` plan 05 asked for.
 * That is stronger and not a shortcut: a single conditional `UPDATE` has no
 * window between deciding and writing, so there is nothing for a row lock to
 * protect, and it holds no lock across application logic. `transition` is the
 * same idea for a single row — it names the status it expects to move *from*, so
 * two concurrent approvals of one hold produce exactly one confirmation and the
 * loser gets `null`.
 *
 * The clock is always a **parameter**. Never `new Date()` here: a spec has to be
 * able to cross the fifteen-minute window by arithmetic rather than by waiting,
 * and a demo has to be freezable.
 */
@Injectable()
export class BookingsService {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly trips: TripsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(BookingsService.name);
  }

  /**
   * The one place a booking is proved to belong to the caller.
   *
   * @throws BookingNotFoundException @throws BookingAccessDeniedException
   */
  async requireOwned(userId: string, id: string): Promise<BookingRow> {
    const booking = await this.bookings.findById(id);

    if (!booking) {
      throw new BookingNotFoundException();
    }

    if (booking.userId !== userId) {
      throw new BookingAccessDeniedException();
    }

    return booking;
  }

  /**
   * Records a hold or a booking.
   *
   * **The reservation arrives priced.** This service never quotes: the supply
   * source has already resolved the option, priced it and decided `expiresAt`,
   * and re-deriving any of that here would be a second opinion that could
   * disagree with the one the traveller was shown.
   *
   * **A `tripId` is verified before it is written, and this is the second of the
   * two checks that guard it.** The tool checks first, so it can give the agent a
   * precise reason to say out loud; this one exists because this is the thing
   * that writes the row, and a service that trusted its caller's ownership claim
   * would be a service whose guarantee lives somewhere else. An unowned or
   * unknown trip drops the link rather than failing the booking — the room is
   * still reserved, it is simply not filed against that plan.
   */
  async create(
    userId: string,
    input: CreateBookingInput,
  ): Promise<BookingRow | null> {
    const tripId = await this.linkableTripId(userId, input.tripId);

    const row = await this.bookings.create({
      userId,
      tripId,
      optionId: input.optionId,
      optionSnapshot: input.option,
      checkIn: input.checkIn,
      nights: input.nights,
      guests: input.guests,
      totalAmount: input.total,
      currency: input.currency,
      status: input.status,
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    });

    if (row) {
      this.logger.info(
        {
          userId,
          bookingId: row.id,
          optionId: row.optionId,
          status: row.status,
          tripId,
        },
        'booking.created',
      );
    }

    return row;
  }

  /** The caller's bookings, newest first, lapsed holds already settled. */
  async list(userId: string, now: Date): Promise<BookingSummary[]> {
    await this.bookings.expireDueHolds(userId, now);

    const rows = await this.bookings.listSummariesByUser(
      userId,
      BOOKING_LIST_LIMIT_HTTP,
    );

    return rows.map((row) => toSummary(row));
  }

  /**
   * The caller's bookings in full — what the agent's store reads.
   *
   * **A row whose snapshot cannot be parsed is skipped, not raised**, which is
   * the opposite of {@link get} and is the right answer for this caller: it
   * feeds a tool, and a tool must never throw (CLAUDE.md §4.5.39). Fewer rows is
   * the only honest degradation available there. It is logged, because a silent
   * skip is how a table quietly loses rows nobody investigates.
   */
  async listWithOptions(
    userId: string,
    now: Date,
    limit: number,
  ): Promise<BookingWithOption[]> {
    await this.bookings.expireDueHolds(userId, now);

    const rows = await this.bookings.listByUser(userId, limit);
    const readable: BookingWithOption[] = [];

    for (const booking of rows) {
      const option = StayOptionSchema.safeParse(booking.optionSnapshot);

      if (option.success) {
        readable.push({ booking, option: option.data });
      } else {
        this.logger.warn(
          { userId, bookingId: booking.id },
          'booking.snapshot_unreadable',
        );
      }
    }

    return readable;
  }

  /**
   * One booking in full.
   *
   * @throws BookingNotFoundException @throws BookingAccessDeniedException
   * @throws BookingSnapshotUnreadableException
   */
  async get(userId: string, id: string, now: Date): Promise<BookingWithOption> {
    await this.bookings.expireDueHolds(userId, now);

    const booking = await this.requireOwned(userId, id);

    return { booking, option: this.readOption(booking) };
  }

  /**
   * The caller's live hold on one option, if they have one.
   *
   * What lets `create_booking` confirm rather than double-book: the traveller
   * was quoted a price and it is that price they get, even if the lead-time band
   * has since moved. Expiry runs first, so `held` here means live.
   */
  async findActiveHold(
    userId: string,
    optionId: string,
    now: Date,
  ): Promise<BookingWithOption | null> {
    await this.bookings.expireDueHolds(userId, now);

    const booking = await this.bookings.findHeldByOption(userId, optionId);

    if (!booking) {
      return null;
    }

    const option = StayOptionSchema.safeParse(booking.optionSnapshot);

    return option.success ? { booking, option: option.data } : null;
  }

  /**
   * Turns a live hold into a confirmed booking.
   *
   * `null` when the id is unknown, is not the caller's, or names a hold that has
   * already lapsed. A lapsed hold is **not** silently confirmed: the price it
   * was taken at may no longer be the price, and the caller turns this `null`
   * into a sentence the agent can say.
   */
  async confirm(
    userId: string,
    id: string,
    now: Date,
  ): Promise<BookingWithOption | null> {
    await this.bookings.expireDueHolds(userId, now);

    const existing = await this.bookings.findById(id);

    if (!existing || existing.userId !== userId) {
      return null;
    }

    const confirmed = await this.bookings.transition(id, 'held', 'confirmed');

    if (!confirmed) {
      return null;
    }

    this.logger.info(
      { userId, bookingId: confirmed.id, optionId: confirmed.optionId },
      'booking.confirmed',
    );

    const option = StayOptionSchema.safeParse(confirmed.optionSnapshot);

    return option.success ? { booking: confirmed, option: option.data } : null;
  }

  /**
   * Cancels a booking. Never a hard delete.
   *
   * A traveller's record of what happened is not silently rewritten — the row
   * stays and says `cancelled`, which is also what gives that enum member its
   * only writer. Cancelling something already `cancelled` or `expired` is a
   * no-op rather than an error: the outcome the caller asked for already holds.
   *
   * @throws BookingNotFoundException @throws BookingAccessDeniedException
   */
  async cancel(userId: string, id: string, now: Date): Promise<void> {
    await this.bookings.expireDueHolds(userId, now);

    const booking = await this.requireOwned(userId, id);

    if (booking.status === 'cancelled' || booking.status === 'expired') {
      return;
    }

    await this.bookings.transition(id, booking.status, 'cancelled');

    this.logger.info({ userId, bookingId: id }, 'booking.cancelled');
  }

  /**
   * The trip a booking may be filed against, or `null`.
   *
   * Silent rather than throwing, and the choice is deliberate: both callers
   * reach this through a tool, where an exception cannot become an error
   * envelope, and the tool has already checked and reported the case where the
   * traveller named a trip that is not theirs. Reaching here with a bad id means
   * something raced — a trip deleted between the two checks — and losing the
   * link is a far better outcome than losing the booking.
   */
  private async linkableTripId(
    userId: string,
    tripId: string | null | undefined,
  ): Promise<string | null> {
    if (!tripId) {
      return null;
    }

    try {
      await this.trips.requireOwned(userId, tripId);

      return tripId;
    } catch {
      this.logger.warn({ userId, tripId }, 'booking.trip_link_refused');

      return null;
    }
  }

  /** @throws BookingSnapshotUnreadableException */
  private readOption(booking: BookingRow): StayOption {
    const option = StayOptionSchema.safeParse(booking.optionSnapshot);

    if (!option.success) {
      throw new BookingSnapshotUnreadableException(booking.id);
    }

    return option.data;
  }
}

/** A list row as the API serves it. */
function toSummary(row: BookingSummaryRow): BookingSummary {
  return {
    id: row.id,
    tripId: row.tripId,
    optionId: row.optionId,
    status: row.status,
    checkIn: row.checkIn,
    nights: row.nights,
    guests: row.guests,
    total: row.totalAmount,
    currency: row.currency,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    optionName: row.optionName,
    optionKind: row.optionKind,
    optionNeighbourhood: row.optionNeighbourhood,
    optionDestination: row.optionDestination,
  };
}
