import { sql } from 'drizzle-orm';
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './users';

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    // SHA-256 of the raw token. The raw value exists only in the client's
    // cookie: a database leak must not hand over usable sessions.
    tokenHash: text('token_hash').notNull(),

    // Rotation lineage. Every refresh issues a new row in the same family, so
    // presenting an already-rotated token identifies the whole family as
    // compromised and revokes it in one statement.
    familyId: uuid('family_id').notNull(),

    // Context for the future "active sessions" view, and for explaining a
    // family revocation after the fact.
    userAgent: text('user_agent'),
    ip: text('ip'),

    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash),
    index('refresh_tokens_user_idx').on(t.userId),
    index('refresh_tokens_family_idx').on(t.familyId),
  ],
);

export type RefreshToken = typeof refreshTokens.$inferSelect;
export type NewRefreshToken = typeof refreshTokens.$inferInsert;
