import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';

import {
  DRIZZLE,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';
import type { Trip, TripStatus } from '../../database/schema/trips';

const { trips } = schema;

/**
 * What a full read selects.
 *
 * Named once, as `USER_COLUMNS` is, so no query can widen itself by accident —
 * here the risk runs the other way round from the users table. The itinerary is
 * the biggest document this application stores, and pulling it into a query that
 * only needed a title is the mistake worth making structurally awkward.
 */
const TRIP_COLUMNS = {
  id: trips.id,
  userId: trips.userId,
  title: trips.title,
  status: trips.status,
  itinerary: trips.itinerary,
  createdAt: trips.createdAt,
  updatedAt: trips.updatedAt,
} as const;

/**
 * A list row: everything a sidebar needs, and no itinerary body.
 *
 * **The four derived fields are computed in SQL out of the jsonb document, not
 * read from columns**, because there are no such columns — see the note on the
 * `trips` table. Doing it here rather than in the service is what keeps a list
 * of twenty trips from shipping twenty full plans across the connection to
 * produce twenty lines of text, and it is also why one unparseable document
 * cannot take the whole list down: nothing on this path parses one.
 *
 * `->>` yields `null` rather than an error for a missing key, so a document that
 * predates a field simply lists it as unknown.
 */
const TRIP_SUMMARY_COLUMNS = {
  id: trips.id,
  userId: trips.userId,
  title: trips.title,
  status: trips.status,
  createdAt: trips.createdAt,
  updatedAt: trips.updatedAt,
  destination: sql<string | null>`${trips.itinerary}->>'destination'`.as(
    'destination',
  ),
  startDate: sql<string | null>`${trips.itinerary}->>'startDate'`.as(
    'start_date',
  ),
  endDate: sql<string | null>`${trips.itinerary}->>'endDate'`.as('end_date'),
  // `coalesce`, because `jsonb_array_length` errors on a non-array and answers
  // null for a missing key. A document with no `days` has zero days, not an
  // unknown number of them.
  dayCount:
    sql<number>`coalesce(jsonb_array_length(${trips.itinerary}->'days'), 0)`
      .mapWith(Number)
      .as('day_count'),
} as const;

export type TripRow = Trip;
export type TripSummaryRow = {
  id: string;
  userId: string;
  title: string;
  status: TripStatus;
  createdAt: Date;
  updatedAt: Date;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  dayCount: number;
};

/**
 * Owns the `trips` table (docs/01-architecture.md §3.2).
 *
 * Ordinary repository rules apply: it returns `null` rather than throwing, never
 * logs, never contains a business rule, and every method takes an optional
 * trailing executor so a caller already inside a transaction can enlist it.
 *
 * **Ownership is not enforced here**, deliberately. `findById` returns anybody's
 * trip, and `TripsService.requireOwned` is the single place the comparison
 * happens — the same arrangement `ThreadsService` uses, so the two owned-resource
 * families answer 403 and 404 identically instead of one of them collapsing the
 * distinction into whatever the SQL happened to return.
 */
@Injectable()
export class TripsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  async create(
    input: {
      userId: string;
      title: string;
      itinerary: Record<string, unknown>;
    },
    executor: DrizzleExecutor = this.db,
  ): Promise<Trip> {
    const [row] = await executor
      .insert(trips)
      .values(input)
      .returning(TRIP_COLUMNS);

    if (!row) {
      throw new Error('trip insert returned no row');
    }

    return row;
  }

  async findById(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<Trip | null> {
    const [row] = await executor
      .select(TRIP_COLUMNS)
      .from(trips)
      .where(eq(trips.id, id))
      .limit(1);

    return row ?? null;
  }

  /**
   * One user's trips, newest first.
   *
   * `limit` is a parameter rather than a constant because the two callers want
   * different numbers: the HTTP list serves a page a person scrolls, while
   * `list_past_trips` serves a model whose context window is the real budget.
   */
  async listByUser(
    userId: string,
    limit: number,
    executor: DrizzleExecutor = this.db,
  ): Promise<TripSummaryRow[]> {
    return executor
      .select(TRIP_SUMMARY_COLUMNS)
      .from(trips)
      .where(eq(trips.userId, userId))
      .orderBy(desc(trips.createdAt))
      .limit(limit);
  }

  async update(
    id: string,
    patch: { title?: string; status?: TripStatus },
    executor: DrizzleExecutor = this.db,
  ): Promise<Trip | null> {
    const [row] = await executor
      .update(trips)
      .set(patch)
      .where(eq(trips.id, id))
      .returning(TRIP_COLUMNS);

    return row ?? null;
  }

  /** `true` when a row was removed. Idempotent for the caller to interpret. */
  async remove(
    id: string,
    executor: DrizzleExecutor = this.db,
  ): Promise<boolean> {
    const removed = await executor
      .delete(trips)
      .where(eq(trips.id, id))
      .returning({ id: trips.id });

    return removed.length > 0;
  }
}
