import { sql } from 'drizzle-orm';
import {
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { trips } from './trips';
import { users } from './users';

/**
 * Where a reservation is in its life.
 *
 * Declared here rather than in the DTO layer for the reason `TRIP_STATUSES` is:
 * the database is what enforces it, so a value the application forgot to check
 * is rejected by PostgreSQL rather than by a Zod schema someone can bypass.
 * `BookingSchema`'s status union in `mcp/travel-supply/supply.schemas.ts` is
 * derived from this tuple, so there is one declaration and the two cannot drift.
 *
 * **`cancelled` is here and was deliberately absent until now.** The supply
 * surface has carried `held | confirmed | expired` since stage 2, and
 * `SupplyReservation`'s own comment says why the fourth was withheld: an enum
 * member with no writer is speculative structure. `DELETE /bookings/{id}` is
 * that writer, and it arrives in the same commit as the member.
 *
 * **There is deliberately no `kind` column beside this one.** Plan 05 stage 4's
 * DDL has `kind enum(stay|activity)`, but `SupplyReservation.option` is a
 * `StayOption` and the simulated source prices a reservation through
 * `quoteOption` — activities are not bookable and nothing in this phase makes
 * them so. A one-value enum fails exactly the test that kept `cancelled` out.
 * If an activity ever becomes bookable, the column arrives with its second
 * value and its writer at the same time.
 */
export const BOOKING_STATUSES = [
  'held',
  'confirmed',
  'expired',
  'cancelled',
] as const;

export const bookingStatusEnum = pgEnum('booking_status', BOOKING_STATUSES);

/**
 * A hold or a confirmed booking — the durable half of "the agent reserved
 * something for me".
 *
 * It is the third approval-gated write this project ships and the second one
 * with a table of its own: like `trips`, nothing creates a row here over REST.
 * `create_booking` suspends the run for a human, and only an approved call
 * writes (`05-security-model.md` §4). `DELETE /bookings/{id}` moves a row to
 * `cancelled` rather than removing it, so a traveller's record of what happened
 * is not silently rewritten.
 *
 * Three shape decisions worth reading before adding a column here:
 *
 * 1. **`option_snapshot` is the whole `StayOption`, and it is the point rather
 *    than a convenience.** The catalogue is seeded and can be re-rolled under a
 *    different `SEED`, or replaced by a real provider outright — plan 05
 *    decision 4.1 is that this must be *reversible*. A booking that stored only
 *    an `option_id` would become unreadable the moment the catalogue moved. It
 *    stores the source shape rather than the card projection, because the card
 *    is what a *client* needs and the snapshot is what the *record* needs;
 *    `toBooking` narrows it on read.
 *
 * 2. **No `option_name`, `destination` or `price_per_night` columns beside the
 *    snapshot.** They are inside the document. This is migration
 *    `0002_drop_home_city`'s lesson, now a convention
 *    (`docs/03-backend-conventions.md` §6): a column shadowing a document field
 *    is how the next reader stores the same answer twice and then has to decide
 *    which copy is right.
 *
 * 3. **`expires_at` is a timestamp and not a timer.** Nothing sweeps it. A hold
 *    lapses the moment somebody reads it, evaluated against the `now` the caller
 *    passes, inside `SELECT … FOR UPDATE` — plan 05 decision 4.7. PostgreSQL has
 *    no row TTL, a sweeper would need a scheduler dependency with no other
 *    consumer (hard rule 1), and for every purpose this demonstration has, a
 *    hold that lapses when observed is indistinguishable from one that lapsed on
 *    a timer.
 *
 * Both foreign keys are deliberate and they differ. `user_id` **cascades**, so
 * the e2e suite's user cleanup removes bookings without a statement of its own
 * and a deleted account leaves nothing behind. `trip_id` is **`set null`**,
 * because a booking outlives the plan it was made for: deleting the itinerary
 * you were going to follow does not un-book the room.
 */
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    /** The trip this belongs to, when the traveller had one open. */
    tripId: uuid('trip_id').references(() => trips.id, {
      onDelete: 'set null',
    }),

    /**
     * The catalogue id, kept beside the snapshot rather than only inside it.
     *
     * The one apparent exception to decision 2 above, and it earns it: this is
     * the column `findActiveHold` matches on, so it is an *index key* rather
     * than a second copy of a displayed value. Reading it out of the jsonb on
     * every hold lookup would be the same query with a worse plan.
     */
    optionId: text('option_id').notNull(),

    optionSnapshot: jsonb('option_snapshot')
      .$type<Record<string, unknown>>()
      .notNull(),

    /**
     * `date`, not `timestamptz`. A check-in is a calendar day in the
     * destination's own reckoning — the whole supply surface passes dates as
     * `YYYY-MM-DD` strings — and storing an instant would invent a timezone
     * nobody supplied. `mode: 'string'` keeps it a string end to end.
     */
    checkIn: date('check_in', { mode: 'string' }).notNull(),

    nights: integer('nights').notNull(),
    guests: integer('guests').notNull(),

    /**
     * Integer, in the currency's **major** unit.
     *
     * Not `numeric`, and not minor units. The catalogue quotes whole euros by
     * construction (`StayOptionCardSchema.total` is `z.number().int()`), because
     * this is a simulation whose figures are read aloud in a demo and a rounding
     * artefact in a price costs more than the precision is worth. A real
     * provider binding would be the moment to revisit this, and it would be a
     * migration rather than a surprise.
     */
    totalAmount: integer('total_amount').notNull(),

    /** ISO 4217, upper case. Quoted, never converted — see `SupplyContext`. */
    currency: text('currency').notNull(),

    status: bookingStatusEnum('status').notNull(),

    /** When a hold lapses. Null for a confirmed, expired or cancelled row. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // One traveller's bookings, newest first — the list read, and the same
    // shape `trips_user_created_idx` exists for.
    index('bookings_user_created_idx').on(t.userId, t.createdAt),
    // `findActiveHold` looks up one option for one traveller, and it runs on
    // every `create_booking`. Without this it is a scan of that user's rows.
    index('bookings_user_option_idx').on(t.userId, t.optionId),
  ],
);

/**
 * **`BookingRow`, not `Booking`, and this is the one place this project breaks
 * its own naming symmetry on purpose.**
 *
 * `trips.ts` calls its row `Trip` because nothing competes for the name. Here
 * something does: `mcp/travel-supply/supply.schemas.ts` already exports
 * `Booking` for the *document* a tool returns and the `supply://bookings/{id}`
 * resource serves. The two are different shapes — the row stores a full
 * `StayOption` snapshot and a `userId`, the document carries the card projection
 * and neither — and `user-booking-store.ts` is a file that must hold both at
 * once and convert between them. Two things called `Booking` in that file, told
 * apart only by which import won, is a bug waiting for a tired afternoon.
 */
export type BookingRow = typeof bookings.$inferSelect;
export type NewBookingRow = typeof bookings.$inferInsert;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
