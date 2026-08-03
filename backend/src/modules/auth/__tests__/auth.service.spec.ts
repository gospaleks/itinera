import { eq } from 'drizzle-orm';

import { schema } from '../../../database';
import { AuthService } from '../auth.service';
import {
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from '../exceptions';
import { createAuthTestContext, type AuthTestContext } from './test-helpers';

const { users } = schema;

const PASSWORD = 'correct horse battery staple';

describe('AuthService', () => {
  let context: AuthTestContext;
  let service: AuthService;

  const register = async (overrides: { email?: string } = {}) => {
    const session = await service.register({
      email: overrides.email ?? context.uniqueEmail(),
      password: PASSWORD,
      displayName: 'Auth Service Spec',
    });

    context.track(session.user.id);
    return session;
  };

  beforeAll(async () => {
    context = await createAuthTestContext();
    service = context.module.get(AuthService);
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
});
