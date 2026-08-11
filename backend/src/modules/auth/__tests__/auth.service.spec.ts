import { and, eq, isNull } from 'drizzle-orm';

import { sha256Hex } from '../../../common';
import { schema } from '../../../database';
import type { VerificationTokenType } from '../../../database/schema';
import { AuthService } from '../auth.service';
import {
  InvalidCredentialsException,
  InvalidRefreshTokenException,
  InvalidTokenException,
} from '../exceptions';
import { VerificationTokenService } from '../verification-token.service';
import { createAuthTestContext, type AuthTestContext } from './test-helpers';

const { users, verificationTokens } = schema;

const PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'a completely different passphrase';

describe('AuthService', () => {
  let context: AuthTestContext;
  let service: AuthService;
  let verificationTokenService: VerificationTokenService;

  const register = async (overrides: { email?: string } = {}) => {
    const session = await service.register({
      email: overrides.email ?? context.uniqueEmail(),
      password: PASSWORD,
      displayName: 'Auth Service Spec',
    });

    context.track(session.user.id);
    return session;
  };

  /**
   * The verification specs build their user directly rather than through
   * `register`, which dispatches its verification email **unawaited**. A token
   * issued alongside that in-flight dispatch races it — `issue` invalidates
   * outstanding tokens of the same type, so whichever lands second silently
   * retires the other. A directly inserted user sends no mail and has no race.
   */
  const issueVerificationToken = (userId: string): Promise<string> =>
    verificationTokenService.issue(userId, 'email_verification');

  const isVerified = async (userId: string): Promise<boolean | undefined> => {
    const [row] = await context.db
      .select({ emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row?.emailVerified;
  };

  const issueResetToken = (userId: string): Promise<string> =>
    verificationTokenService.issue(userId, 'password_reset');

  const outstandingTokenCount = async (
    userId: string,
    type?: VerificationTokenType,
  ): Promise<number> => {
    const rows = await context.db
      .select({ id: verificationTokens.id })
      .from(verificationTokens)
      .where(
        and(
          eq(verificationTokens.userId, userId),
          isNull(verificationTokens.usedAt),
          ...(type ? [eq(verificationTokens.type, type)] : []),
        ),
      );

    return rows.length;
  };

  /**
   * `forgotPassword` dispatches without awaiting, on purpose — waiting for the
   * token to appear is the only way to observe it, exactly as the e2e suite
   * polls Mailpit for the message it produced.
   */
  const waitForResetToken = async (
    userId: string,
    timeoutMs = 5000,
  ): Promise<void> => {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      if ((await outstandingTokenCount(userId, 'password_reset')) > 0) {
        return;
      }

      if (Date.now() >= deadline) {
        throw new Error(`No reset token for ${userId} within ${timeoutMs}ms`);
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };

  /**
   * Waits for the *replacement* token, not merely for a token.
   *
   * `waitForResetToken` is satisfied by any outstanding reset token, which is
   * already true before `forgotPassword` is even called in the test that mints
   * one itself. It therefore returned immediately and left the assertion after
   * it in a three-way race: the old token still outstanding (1), the old one
   * retired and the new one not yet written (0), or the new one written (1).
   * Only the middle state fails, so it failed rarely and looked like an
   * unrelated flake — it was reproducible on `main` before stage 7 touched
   * anything.
   *
   * Counting every row of the type, used or not, waits for the insert, which is
   * genuinely the last thing `VerificationTokenService.issue` does.
   */
  const waitForResetTokenTotal = async (
    userId: string,
    expected: number,
    timeoutMs = 5000,
  ): Promise<void> => {
    const deadline = Date.now() + timeoutMs;

    for (;;) {
      const rows = await context.db
        .select({ id: verificationTokens.id })
        .from(verificationTokens)
        .where(
          and(
            eq(verificationTokens.userId, userId),
            eq(verificationTokens.type, 'password_reset'),
          ),
        );

      if (rows.length >= expected) {
        return;
      }

      if (Date.now() >= deadline) {
        throw new Error(
          `Only ${rows.length} of ${expected} reset tokens for ${userId} within ${timeoutMs}ms`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };

  const storedHash = async (userId: string): Promise<string | null> => {
    const [row] = await context.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row?.passwordHash ?? null;
  };

  beforeAll(async () => {
    context = await createAuthTestContext();
    service = context.module.get(AuthService);
    verificationTokenService = context.module.get(VerificationTokenService);
  });

  afterAll(async () => {
    // `register` dispatches the verification email without awaiting it, on
    // purpose. Closing the module while one is still in flight tears the pool
    // out from under it — harmless, since the dispatch catches its own errors
    // and the logger is silent under NODE_ENV=test, but it leaves an open
    // handle at teardown. One turn of the event loop is enough for the ones
    // this spec started.
    await new Promise((resolve) => setTimeout(resolve, 100));
    await context.close();
  });

  describe('register', () => {
    it('returns a usable session for the new account', async () => {
      const session = await register();

      expect(session.accessToken).toEqual(expect.any(String));
      expect(session.refreshToken).toEqual(expect.any(String));
      expect(session.expiresIn).toBeGreaterThan(0);
      expect(session.refreshExpiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(session.user.emailVerified).toBe(false);
      expect(session.user.lastLoginAt).toBeNull();
    });

    it('carries no password material on the returned user', async () => {
      const session = await register();

      expect(session.user).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(session.user)).not.toContain('argon2');
    });

    it('stores a hash, never the password itself', async () => {
      const session = await register();

      const [row] = await context.db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, session.user.id))
        .limit(1);

      expect(row?.passwordHash).toEqual(expect.stringContaining('$argon2id$'));
      expect(row?.passwordHash).not.toContain(PASSWORD);
    });
  });

  describe('validateCredentials', () => {
    it('accepts the right password', async () => {
      const session = await register();

      await expect(
        service.validateCredentials(session.user.email, PASSWORD),
      ).resolves.toEqual({
        id: session.user.id,
        email: session.user.email,
      });
    });

    // One exception for three situations, on purpose: telling them apart would
    // answer "does this address have an account here?" for anyone who asks
    // (docs/03-backend-conventions.md §4).
    it('rejects a wrong password', async () => {
      const session = await register();

      await expect(
        service.validateCredentials(session.user.email, 'wrong password here'),
      ).rejects.toThrow(InvalidCredentialsException);
    });

    it('rejects an unknown email with the same exception', async () => {
      await expect(
        service.validateCredentials('nobody@example.test', PASSWORD),
      ).rejects.toThrow(InvalidCredentialsException);
    });

    it('rejects an account with no password set with the same exception', async () => {
      // Reachable once social login exists: `password_hash` is nullable so such
      // an account can be created without one.
      const user = await context.createUser();

      await expect(
        service.validateCredentials(user.email, PASSWORD),
      ).rejects.toThrow(InvalidCredentialsException);
    });
  });

  describe('login', () => {
    it('issues a new session and records the sign-in', async () => {
      const registered = await register();

      const session = await service.login({
        id: registered.user.id,
        email: registered.user.email,
      });

      expect(session.user.lastLoginAt).not.toBeNull();
      expect(session.refreshToken).not.toBe(registered.refreshToken);
    });
  });

  describe('logout', () => {
    it('is silent when there is no token at all', async () => {
      // The contract requires 204 for a missing cookie, so this cannot throw.
      await expect(service.logout(undefined)).resolves.toBeUndefined();
    });

    it('is silent for a token that was never issued', async () => {
      await expect(service.logout('not-a-real-token')).resolves.toBeUndefined();
    });

    it('makes the revoked token unusable', async () => {
      const session = await register();
      await service.logout(session.refreshToken);

      await expect(service.refresh(session.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });
  });

  describe('logoutAll', () => {
    it('ends every session for the user', async () => {
      const registered = await register();
      const second = await service.login({
        id: registered.user.id,
        email: registered.user.email,
      });

      await service.logoutAll(registered.user.id);

      await expect(service.refresh(registered.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
      await expect(service.refresh(second.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });
  });

  describe('refresh', () => {
    it('rejects an absent token without reaching the database', async () => {
      await expect(service.refresh(undefined)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });

    it('rotates a live token', async () => {
      const session = await register();

      const rotated = await service.refresh(session.refreshToken);

      expect(rotated.refreshToken).not.toBe(session.refreshToken);
      await expect(service.refresh(session.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });
  });

  describe('verifyEmail', () => {
    it('confirms the address and reports the persisted value', async () => {
      const user = await context.createUser();
      const token = await issueVerificationToken(user.id);

      const verified = await service.verifyEmail(token);

      expect(verified.id).toBe(user.id);
      expect(verified.emailVerified).toBe(true);
      await expect(isVerified(user.id)).resolves.toBe(true);
    });

    it('rejects a second redemption of the same token', async () => {
      const user = await context.createUser();
      const token = await issueVerificationToken(user.id);

      await service.verifyEmail(token);

      await expect(service.verifyEmail(token)).rejects.toThrow(
        InvalidTokenException,
      );
      // Still verified: the second attempt fails without undoing the first.
      await expect(isVerified(user.id)).resolves.toBe(true);
    });

    it('rejects an expired token and leaves the account unverified', async () => {
      const user = await context.createUser();
      const token = await issueVerificationToken(user.id);

      // Backdating the row is the only way to test a 24-hour expiry in a suite
      // that has to finish in seconds.
      await context.db
        .update(verificationTokens)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(verificationTokens.tokenHash, sha256Hex(token)));

      await expect(service.verifyEmail(token)).rejects.toThrow(
        InvalidTokenException,
      );
      await expect(isVerified(user.id)).resolves.toBe(false);
    });

    it('rejects a reset token presented as a verification token', async () => {
      const user = await context.createUser();
      const token = await verificationTokenService.issue(
        user.id,
        'password_reset',
      );

      await expect(service.verifyEmail(token)).rejects.toThrow(
        InvalidTokenException,
      );
      await expect(isVerified(user.id)).resolves.toBe(false);
    });

    it('rejects a token that was never issued', async () => {
      await expect(service.verifyEmail('not-a-real-token')).rejects.toThrow(
        InvalidTokenException,
      );
    });
  });

  describe('resendVerification', () => {
    it('issues a working token and retires the previous one', async () => {
      const user = await context.createUser();
      const first = await issueVerificationToken(user.id);

      await service.resendVerification(user.id);

      await expect(service.verifyEmail(first)).rejects.toThrow(
        InvalidTokenException,
      );
      await expect(isVerified(user.id)).resolves.toBe(false);
      await expect(outstandingTokenCount(user.id)).resolves.toBe(1);
    });

    it('does nothing for an account that is already verified', async () => {
      const user = await context.createUser();
      await context.db
        .update(users)
        .set({ emailVerified: true })
        .where(eq(users.id, user.id));

      await expect(
        service.resendVerification(user.id),
      ).resolves.toBeUndefined();

      // No token minted: a verified account has nothing to confirm, and the
      // route must not become a way to make the server send mail on demand.
      await expect(outstandingTokenCount(user.id)).resolves.toBe(0);
    });
  });

  describe('forgotPassword', () => {
    it('resolves for an address with no account', async () => {
      // The whole endpoint rests on this: an unknown address has to leave no
      // trace in the control flow, or the 204 is a lie told after the fact.
      await expect(
        service.forgotPassword('nobody@example.test'),
      ).resolves.toBeUndefined();
    });

    it('issues a reset token for a known address', async () => {
      const user = await context.createUser();

      await service.forgotPassword(user.email);
      await waitForResetToken(user.id);

      await expect(
        outstandingTokenCount(user.id, 'password_reset'),
      ).resolves.toBe(1);
    });

    it('retires an outstanding reset token when asked again', async () => {
      const user = await context.createUser();
      const first = await issueResetToken(user.id);

      await service.forgotPassword(user.email);
      // Two rows: the one minted above and the replacement. Waiting on
      // "a token exists" would be satisfied by the first one and prove nothing.
      await waitForResetTokenTotal(user.id, 2);

      // Two working links in two inboxes is the failure mode this prevents.
      await expect(
        outstandingTokenCount(user.id, 'password_reset'),
      ).resolves.toBe(1);
      await expect(service.resetPassword(first, NEW_PASSWORD)).rejects.toThrow(
        InvalidTokenException,
      );
    });

    it('matches the address case-insensitively', async () => {
      const user = await context.createUser();

      await service.forgotPassword(user.email.toUpperCase());
      await waitForResetToken(user.id);

      await expect(
        outstandingTokenCount(user.id, 'password_reset'),
      ).resolves.toBe(1);
    });
  });

  describe('resetPassword', () => {
    it('replaces the password, confirms the address and ends every session', async () => {
      const registered = await register();
      const second = await service.login({
        id: registered.user.id,
        email: registered.user.email,
      });
      const token = await issueResetToken(registered.user.id);

      await service.resetPassword(token, NEW_PASSWORD);

      await expect(
        service.validateCredentials(registered.user.email, PASSWORD),
      ).rejects.toThrow(InvalidCredentialsException);
      await expect(
        service.validateCredentials(registered.user.email, NEW_PASSWORD),
      ).resolves.toMatchObject({ id: registered.user.id });

      // Redeeming the link proved control of the mailbox, which is the same
      // thing a verification token proves.
      await expect(isVerified(registered.user.id)).resolves.toBe(true);

      // Every session, not just the one that asked — a reset may be a response
      // to compromise (docs/01-architecture.md §4.3).
      await expect(service.refresh(registered.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
      await expect(service.refresh(second.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });

    it('rejects a second redemption and leaves the password alone', async () => {
      const registered = await register();
      const token = await issueResetToken(registered.user.id);

      await service.resetPassword(token, NEW_PASSWORD);
      const afterFirst = await storedHash(registered.user.id);

      await expect(
        service.resetPassword(token, 'yet another passphrase'),
      ).rejects.toThrow(InvalidTokenException);
      await expect(storedHash(registered.user.id)).resolves.toBe(afterFirst);
    });

    it('rejects an expired token and leaves the password alone', async () => {
      const registered = await register();
      const token = await issueResetToken(registered.user.id);
      const before = await storedHash(registered.user.id);

      await context.db
        .update(verificationTokens)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(verificationTokens.tokenHash, sha256Hex(token)));

      await expect(service.resetPassword(token, NEW_PASSWORD)).rejects.toThrow(
        InvalidTokenException,
      );
      await expect(storedHash(registered.user.id)).resolves.toBe(before);
      await expect(
        service.validateCredentials(registered.user.email, PASSWORD),
      ).resolves.toMatchObject({ id: registered.user.id });
    });

    it('rejects a verification token presented as a reset token', async () => {
      const user = await context.createUser();
      const token = await issueVerificationToken(user.id);

      await expect(service.resetPassword(token, NEW_PASSWORD)).rejects.toThrow(
        InvalidTokenException,
      );
      // Nothing was written by the rolled-back transaction, the flag included.
      await expect(isVerified(user.id)).resolves.toBe(false);
      await expect(storedHash(user.id)).resolves.toBeNull();
    });

    it('rejects a token that was never issued', async () => {
      await expect(
        service.resetPassword('not-a-real-token', NEW_PASSWORD),
      ).rejects.toThrow(InvalidTokenException);
    });
  });

  describe('changePassword', () => {
    it('rejects a wrong current password and changes nothing', async () => {
      const registered = await register();
      const before = await storedHash(registered.user.id);

      await expect(
        service.changePassword(
          { id: registered.user.id, email: registered.user.email },
          {
            currentPassword: 'not the current password',
            newPassword: NEW_PASSWORD,
          },
          registered.refreshToken,
        ),
      ).rejects.toThrow(InvalidCredentialsException);

      await expect(storedHash(registered.user.id)).resolves.toBe(before);
      await expect(
        service.validateCredentials(registered.user.email, PASSWORD),
      ).resolves.toMatchObject({ id: registered.user.id });
    });

    it('keeps the presented session and ends the others', async () => {
      const registered = await register();
      const second = await service.login({
        id: registered.user.id,
        email: registered.user.email,
      });

      await service.changePassword(
        { id: registered.user.id, email: registered.user.email },
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
        registered.refreshToken,
      );

      await expect(
        service.validateCredentials(registered.user.email, NEW_PASSWORD),
      ).resolves.toMatchObject({ id: registered.user.id });
      await expect(service.refresh(second.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
      // Asserted last, because refreshing rotates it.
      const rotated = await service.refresh(registered.refreshToken);
      expect(rotated.refreshToken).not.toBe(registered.refreshToken);
    });

    it('ends every session when no refresh token is presented', async () => {
      const registered = await register();
      const second = await service.login({
        id: registered.user.id,
        email: registered.user.email,
      });

      await service.changePassword(
        { id: registered.user.id, email: registered.user.email },
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      );

      await expect(service.refresh(registered.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
      await expect(service.refresh(second.refreshToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });
  });
});
