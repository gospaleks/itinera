import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, lte, sql } from 'drizzle-orm';

import {
  DRIZZLE,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';
import type {
  BookingRow,
  BookingStatus,
  NewBookingRow,
} from '../../database/schema/bookings';

const { bookings } = schema;

/**
 * What a full read selects.
 *
 * Named once, as `TRIP_COLUMNS` is and for the same reason: no query can widen
 * itself by accident. The snapshot is the large column here, so pulling it into
 * a query that only wanted a status is the mistake worth making structurally
 * awkward.
 */
const BOOKING_COLUMNS = {
  id: bookings.id,
  userId: bookings.userId,
  tripId: bookings.tripId,
  optionId: bookings.optionId,
  optionSnapshot: bookings.optionSnapshot,
  checkIn: bookings.checkIn,
  nights: bookings.nights,
  guests: bookings.guests,
  totalAmount: bookings.totalAmount,
  currency: bookings.currency,
  status: bookings.status,
  expiresAt: bookings.expiresAt,
  createdAt: bookings.createdAt,
  updatedAt: bookings.updatedAt,
} as const;

/**
 * A list row: what a card needs, and no snapshot body.
 *
 * **The three option fields are derived in SQL out of the jsonb document**, the
 * same move `TRIP_SUMMARY_COLUMNS` makes for a trip's destination and dates, and
 * for the same two reasons. A list of twenty bookings should not ship twenty
 * full option documents — with their highlights, coordinates and ranking
 * fields — to produce twenty lines of text; and nothing on this path parses a
 * snapshot, so one unreadable document cannot take the whole list down
 * (`BookingSnapshotUnreadableException`).
 *
 * `->>` yields `null` rather than an error for a missing key, so a snapshot
 * written before a field existed simply lists it as unknown.
 */
const BOOKING_SUMMARY_COLUMNS = {
  id: bookings.id,
  userId: bookings.userId,
  tripId: bookings.tripId,
  optionId: bookings.optionId,
  checkIn: bookings.checkIn,
  nights: bookings.nights,
  guests: bookings.guests,
  totalAmount: bookings.totalAmount,
  currency: bookings.currency,
  status: bookings.status,
  expiresAt: bookings.expiresAt,
  createdAt: bookings.createdAt,
  updatedAt: bookings.updatedAt,
  optionName: sql<string | null>`${bookings.optionSnapshot}->>'name'`.as(
    'option_name',
  ),
  optionKind: sql<string | null>`${bookings.optionSnapshot}->>'kind'`.as(
    'option_kind',
  ),
  optionNeighbourhood: sql<
    string | null
  >`${bookings.optionSnapshot}->>'neighbourhood'`.as('option_neighbourhood'),
  /**
   * The city, and it is **not** on the card projection — only on the stored
   * `StayOption`.
   *
   * Worth stating because it looks like an oversight in `StayOptionCardSchema`
   * and is not: a card is rendered inside a conversation that has just named the
   * destination, so repeating it there would be noise, and every field on that
   * schema is paid for twice over (the run snapshot and the transcript). A
   * booking **list** has no such context — a row reading "Bunk Hostel, Príncipe
   * Real" never says Prague — so it reads the field the snapshot kept.
   */
  optionDestination: sql<
    string | null
  >`${bookings.optionSnapshot}->>'destinationName'`.as('option_destination'),
} as const;

/** Written out rather than inferred from the projection, as `TripSummaryRow` is. */
export type BookingSummaryRow = {
  id: string;
  userId: string;
  tripId: string | null;
  optionId: string;
  checkIn: string;
  nights: number;
  guests: number;
  totalAmount: number;
  currency: string;
  status: BookingStatus;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  optionName: string | null;
  optionKind: string | null;
  optionNeighbourhood: string | null;
  optionDestination: string | null;
};

@Injectable()
export class BookingsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  async create(
    input: NewBookingRow,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingRow | null> {
    const [row] = await executor
      .insert(bookings)
      .values(input)
      .returning(BOOKING_COLUMNS);

    return row ?? null;
  }

  async findById(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingRow | null> {
    const [row] = await executor
      .select(BOOKING_COLUMNS)
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);

    return row ?? null;
  }

  /** The caller's bookings, newest first, without their snapshot bodies. */
  async listSummariesByUser(
    userId: string,
    limit: number,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingSummaryRow[]> {
    return executor
      .select(BOOKING_SUMMARY_COLUMNS)
      .from(bookings)
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.createdAt))
      .limit(limit);
  }

  /** The caller's bookings in full, newest first — what the model's store reads. */
  async listByUser(
    userId: string,
    limit: number,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingRow[]> {
    return executor
      .select(BOOKING_COLUMNS)
      .from(bookings)
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.createdAt))
      .limit(limit);
  }

  /**
   * Expires every hold of this user's that has run out, in **one statement**.
   *
   * This is the whole of the lazy expiry, and it is deliberately a set-based
   * `UPDATE` rather than a `SELECT … FOR UPDATE` followed by a write — which is
   * what plan 05 stage 4 called for and what the memory store does in its own
   * single-threaded way.
   *
   * A single conditional `UPDATE` is *stronger* than the two-statement form, not
   * a shortcut past it: there is no window between deciding and writing, so
   * there is nothing for a row lock to protect. It also holds no lock across
   * application logic, which the `FOR UPDATE` shape would have done on every
   * read of a list. It is idempotent, so calling it on every read path costs one
   * cheap indexed statement and nothing else.
   *
   * **The transition is written back rather than computed on the way out**, and
   * that is the property that matters: two reads at the same instant cannot
   * disagree about whether a hold is live, and the row a later caller sees
   * agrees with the one this caller was shown.
   */
  async expireDueHolds(
    userId: string,
    now: Date,
    executor: DrizzleExecutor = this.db,
  ): Promise<void> {
    await executor
      .update(bookings)
      .set({ status: 'expired', expiresAt: null })
      .where(
        and(
          eq(bookings.userId, userId),
          eq(bookings.status, 'held'),
          isNotNull(bookings.expiresAt),
          lte(bookings.expiresAt, now),
        ),
      );
  }

  /**
   * The caller's live hold on one option, if they have one.
   *
   * Assumes {@link expireDueHolds} has already run for this caller and clock, so
   * `status = 'held'` here means live. Splitting it that way is what lets one
   * expiry statement serve every read path instead of each one re-deriving the
   * rule with its own predicate.
   */
  async findHeldByOption(
    userId: string,
    optionId: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingRow | null> {
    const [row] = await executor
      .select(BOOKING_COLUMNS)
      .from(bookings)
      .where(
        and(
          eq(bookings.userId, userId),
          eq(bookings.optionId, optionId),
          eq(bookings.status, 'held'),
        ),
      )
      .orderBy(desc(bookings.createdAt))
      .limit(1);

    return row ?? null;
  }

  /**
   * Moves a booking to a new status, but **only from the status it is in now**.
   *
   * The `from` predicate is what makes this safe without a transaction: two
   * concurrent approvals of the same hold both issue this statement, exactly one
   * matches a row, and the loser gets `null` rather than a second confirmation.
   * A read-then-write would need a lock to say the same thing.
   *
   * `expiresAt` is cleared on every transition out of `held`, because nothing
   * but a hold lapses — the column's own comment says so, and leaving a stale
   * instant on a confirmed row would make it look like it were still counting
   * down.
   */
  async transition(
    id: string,
    from: BookingStatus,
    to: BookingStatus,
    executor: DrizzleExecutor = this.db,
  ): Promise<BookingRow | null> {
    const [row] = await executor
      .update(bookings)
      .set({ status: to, expiresAt: null })
      .where(and(eq(bookings.id, id), eq(bookings.status, from)))
      .returning(BOOKING_COLUMNS);

    return row ?? null;
  }
}
