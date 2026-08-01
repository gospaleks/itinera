import { sql } from 'drizzle-orm';
import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { users } from './users';

export const verificationTokenTypeEnum = pgEnum('verification_token_type', [
  'email_verification',
  'password_reset',
]);

/**
 * Single-use tokens for email verification and password reset.
 *
 * Both flows share one mechanism: 32 random bytes go out in the emailed link,
 * only the SHA-256 hash is stored here, and redemption marks `used_at` inside
 * the same transaction as the action the token authorises.
 *
 * Plain hashing rather than argon2 is correct for these: 256 bits of entropy is
 * not brute-forceable, so a deliberately slow hash would only add latency.
 */
export const verificationTokens = pgTable(
  'verification_tokens',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    tokenHash: text('token_hash').notNull(),
    type: verificationTokenTypeEnum('type').notNull(),

    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('verification_tokens_hash_uq').on(t.tokenHash),
    // Issuing a token invalidates outstanding ones of the same type for that
    // user, which is a lookup on exactly this pair.
    index('verification_tokens_user_type_idx').on(t.userId, t.type),
  ],
);

export type VerificationToken = typeof verificationTokens.$inferSelect;
export type NewVerificationToken = typeof verificationTokens.$inferInsert;
export type VerificationTokenType =
  (typeof verificationTokenTypeEnum.enumValues)[number];
