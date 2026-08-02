import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { randomTokenBase64Url, sha256Hex } from '../../common';
import { loadConfiguration } from '../../config';
import type { DrizzleExecutor } from '../../database';
import type { VerificationTokenType } from '../../database/schema';
import { InvalidTokenException } from './exceptions';
import { VerificationTokenRepository } from './verification-token.repository';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;

/**
 * The single-use tokens that back email verification and password reset.
 *
 * One mechanism serves both flows (docs/01-architecture.md §4.3): 32 random
 * bytes go out in the emailed link, only the SHA-256 hash is kept, and
 * redemption is a single conditional statement so a token cannot be spent twice.
 */
@Injectable()
export class VerificationTokenService {
  private readonly ttlMs: Record<VerificationTokenType, number>;

  constructor(
    private readonly repository: VerificationTokenRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(VerificationTokenService.name);

    const { tokens } = loadConfiguration();

    this.ttlMs = {
      email_verification: tokens.emailVerificationTtlHours * MS_PER_HOUR,
      password_reset: tokens.passwordResetTtlMinutes * MS_PER_MINUTE,
    };
  }

  /**
   * Issues a token and returns the raw value — the only moment it exists in a
   * readable form. Put it in a link; it cannot be recovered afterwards.
   *
   * Outstanding tokens of the same type for the same user are retired first, so
   * asking for a new link cannot leave two working ones in two inboxes
   * (docs/04-api-contract.md §3.8, §3.9).
   */
  async issue(
    userId: string,
    type: VerificationTokenType,
    executor?: DrizzleExecutor,
  ): Promise<string> {
    const invalidated = await this.repository.invalidateOutstanding(
      userId,
      type,
      executor,
    );

    const raw = randomTokenBase64Url();
    const expiresAt = new Date(Date.now() + this.ttlMs[type]);

    await this.repository.create(
      { userId, tokenHash: sha256Hex(raw), type, expiresAt },
      executor,
    );

    this.logger.info(
      { userId, type, invalidated },
      'auth.verification_token.issued',
    );

    return raw;
  }

  /**
   * Spends a token and returns the user it belongs to.
   *
   * `executor` exists so redemption can join the transaction of the action it
   * authorises — resetting a password marks the token used, writes the new hash
   * and revokes every session, and those three either all happen or none do
   * (docs/03-backend-conventions.md §5.8).
   *
   * @throws InvalidTokenException if the token is unknown, of the wrong type,
   * expired, or already spent.
   */
  async redeem(
    raw: string,
    type: VerificationTokenType,
    executor?: DrizzleExecutor,
  ): Promise<string> {
    const consumed = await this.repository.consume(
      sha256Hex(raw),
      type,
      executor,
    );

    if (!consumed) {
      // Nothing identifying is logged: the caller may be holding a token for an
      // account that is not theirs, and the hash would be enough to correlate
      // repeated attempts against a specific link.
      this.logger.warn({ type }, 'auth.verification_token.redeem_failed');
      throw new InvalidTokenException();
    }

    this.logger.info(
      { userId: consumed.userId, type },
      'auth.verification_token.redeemed',
    );

    return consumed.userId;
  }
}
