import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    // uuidv7() is native to PostgreSQL 18. Unlike a random v4, it is
    // time-ordered, so inserts append to the end of the primary key index
    // instead of scattering through it.
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),

    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),

    // Nullable on purpose: a future social-login account has no password.
    // Deferred, but the schema leaves room so adding it is not a migration of
    // existing rows.
    passwordHash: text('password_hash'),

    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),

    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      // defaultNow() only fires on insert; without this the column would stay
      // frozen at the creation time forever.
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex('users_email_uq').on(t.email),

    // The "stored lower-cased" rule is enforced by the database, not only by
    // the Zod schema at the controller boundary. Seeds, tests and anything that
    // does not pass through a controller are covered too, so two accounts
    // differing only in case cannot exist.
    check('users_email_lowercase', sql`email = lower(email)`),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
