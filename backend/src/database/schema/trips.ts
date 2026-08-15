import { sql } from 'drizzle-orm';
import {
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './users';

/**
 * Where a trip is in its life.
 *
 * Declared here rather than in the DTO layer because the database is what
 * enforces it: a `pgEnum` rejects a value the application forgot to check, in
 * the same way `users_email_lowercase` enforces the lower-case rule rather than
 * trusting the Zod schema at the boundary. `TripStatusSchema` in
 * `modules/trips/dto` is derived from this tuple, so there is one declaration
 * and the two cannot drift.
 *
 * `draft` is the default because the first writer is the agent: a plan it has
 * just proposed and the user has just approved is saved, not committed to.
 */
export const TRIP_STATUSES = [
  'draft',
  'planned',
  'completed',
  'archived',
] as const;

export const tripStatusEnum = pgEnum('trip_status', TRIP_STATUSES);

/**
 * A saved itinerary — the object that makes "the database, not the transcript,
 * is the source of truth" true (docs/plans/03-mcp-integration.md §4.4).
 *
 * **The itinerary is one `jsonb` document and there are deliberately no
 * `destination`, `start_date` or `end_date` columns beside it.** They are all
 * inside the document, and `GET /trips` derives them with jsonb operators rather
 * than reading a second copy. This is migration `0002_drop_home_city`'s lesson
 * applied before the mistake rather than after it: a column shadowing a document
 * field is how the next reader ends up storing the destination in two places and
 * then has to decide which one is right.
 *
 * The column is typed as loosely as PostgreSQL actually guarantees, exactly as
 * `travel_profiles.preferences` is. `ItinerarySchema` at the service boundary is
 * the real type, and unlike preferences it is applied **strictly on write** —
 * see the note on `parseStoredItinerary`.
 */
export const trips = pgTable(
  'trips',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    // What the user calls this trip in a list. Separate from the itinerary's
    // own `destination`, because "Rome" is where it goes and "Mamin rođendan"
    // is what it is.
    title: text('title').notNull(),

    status: tripStatusEnum('status').notNull().default('draft'),

    itinerary: jsonb('itinerary').$type<Record<string, unknown>>().notNull(),

    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // The only read shape that matters: one user's trips, newest first. A plain
    // index on `user_id` would leave the sort to a heap read.
    index('trips_user_created_idx').on(t.userId, t.createdAt),
  ],
);

export type Trip = typeof trips.$inferSelect;
export type NewTrip = typeof trips.$inferInsert;
export type TripStatus = (typeof TRIP_STATUSES)[number];
