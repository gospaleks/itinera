import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { users } from './users';

/**
 * Everything the agent knows about a user's travel preferences.
 *
 * `user_id` is both the primary key and the foreign key. That single choice
 * expresses the 1:1 relationship and the ownership boundary in the schema
 * itself: there is no way to store a second profile for a user, and no way to
 * store one that belongs to nobody.
 *
 * Created at registration in the same transaction as the user, so no later code
 * has to handle a missing profile.
 *
 * The PostGIS and pgvector columns this table will eventually carry —
 * `home_location geometry(Point, 4326)` and `preference_embedding vector(768)` —
 * are added by hand-written SQL migration in phase 3, when there is something to
 * put in them. The extensions themselves are already enabled by migration 0000.
 */
export const travelProfiles = pgTable('travel_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),

  preferences: jsonb('preferences')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),

  homeCity: text('home_city'),

  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export type TravelProfile = typeof travelProfiles.$inferSelect;
export type NewTravelProfile = typeof travelProfiles.$inferInsert;
