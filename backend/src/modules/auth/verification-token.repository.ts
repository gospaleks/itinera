import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull } from 'drizzle-orm';

import {
  DRIZZLE,
  schema,
  type DrizzleDatabase,
  type DrizzleExecutor,
} from '../../database';
import type { VerificationTokenType } from '../../database/schema';

const { verificationTokens } = schema;

/**
 * Owns the `verification_tokens` table (docs/01-architecture.md §3.2).
 *
 * Both single-use flows — email verification and password reset — share it;
 * the `type` column is what keeps a reset token from being spent as a
 * verification token.
 */
@Injectable()
export class VerificationTokenRepository {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDatabase) {}

  async create(
    input: {
      userId: string;
      tokenHash: string;
      type: VerificationTokenType;
      expiresAt: Date;
    },
    executor: DrizzleExecutor = this.db,
  ): Promise<void> {
    await executor.insert(verificationTokens).values(input);
  }

  /**
   * Marks every outstanding token of one type for one user as used.
   *
   * Issuing a new link must retire the previous one, or a leaked older email
   * stays live for its full window (docs/04-api-contract.md §3.8, §3.9). There
   * is no separate `invalidated_at` column on purpose: "spent" and "superseded"
   * both mean the same thing to redemption, and one nullable column cannot
   * disagree with itself.
   */
  async invalidateOutstanding(
    userId: string,
    type: VerificationTokenType,
    executor: DrizzleExecutor = this.db,
  ): Promise<number> {
    const rows = await executor
      .update(verificationTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationTokens.userId, userId),
          eq(verificationTokens.type, type),
          isNull(verificationTokens.usedAt),
        ),
      )
      .returning({ id: verificationTokens.id });

    return rows.length;
  }

  /**
   * Spends a token and returns whose it was, or `null` if it could not be spent.
   *
   * Hash, type, expiry and unused state are all in the `WHERE` clause of a
   * single statement, so there is no window between checking that the token is
   * unused and marking it used — the property that makes "single use" true under
   * two simultaneous redemptions rather than merely likely.
   */
  async consume(
    tokenHash: string,
    type: VerificationTokenType,
    executor: DrizzleExecutor = this.db,
  ): Promise<{ userId: string } | null> {
    const [row] = await executor
      .update(verificationTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(verificationTokens.tokenHash, tokenHash),
          eq(verificationTokens.type, type),
          isNull(verificationTokens.usedAt),
          gt(verificationTokens.expiresAt, new Date()),
        ),
      )
      .returning({ userId: verificationTokens.userId });

    return row ?? null;
  }
}
