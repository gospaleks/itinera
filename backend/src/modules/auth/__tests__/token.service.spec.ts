import { JwtService } from '@nestjs/jwt';
import { and, eq } from 'drizzle-orm';

import { sha256Hex } from '../../../common';
import { loadConfiguration } from '../../../config';
import { schema } from '../../../database';
import { InvalidRefreshTokenException } from '../exceptions';
import { TokenService } from '../token.service';
import { createAuthTestContext, type AuthTestContext } from './test-helpers';

const { refreshTokens } = schema;

describe('TokenService', () => {
  let context: AuthTestContext;
  let service: TokenService;
  let jwt: JwtService;
  let user: { id: string; email: string };

  const config = loadConfiguration();

  /** Every stored token row for a user, oldest first. */
  const rowsForUser = async (userId: string) =>
    context.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.userId, userId))
      .orderBy(refreshTokens.createdAt);

  const rowFor = async (raw: string) => {
    const [row] = await context.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, sha256Hex(raw)))
      .limit(1);

    return row ?? null;
  };

  beforeAll(async () => {
    context = await createAuthTestContext();
    service = context.module.get(TokenService);
    jwt = context.module.get(JwtService);
  });

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    // A fresh user per test, so revocation in one cannot leak into another.
    user = await context.createUser();
  });

  describe('issueAccessToken', () => {
    it('signs with the access secret and reports its own lifetime', async () => {
      const { accessToken, expiresIn } = await service.issueAccessToken(user);

      const payload = await jwt.verifyAsync<{ sub: string; email: string }>(
        accessToken,
        { secret: config.jwt.accessSecret },
      );

      expect(payload.sub).toBe(user.id);
      expect(payload.email).toBe(user.email);
      expect(expiresIn).toBe(900);
    });

    it('cannot be verified with the refresh secret', async () => {
      const { accessToken } = await service.issueAccessToken(user);

      // The two secrets exist so that compromising one does not yield the
      // other; env.schema.ts enforces that they differ, and this is the
      // behaviour that requirement is protecting.
      await expect(
        jwt.verifyAsync(accessToken, { secret: config.jwt.refreshSecret }),
      ).rejects.toThrow();
    });
  });

  describe('issueRefreshToken', () => {
    it('stores only the hash, with the request context', async () => {
      const { token } = await service.issueRefreshToken(user, {
        userAgent: 'jest/spec',
        ip: '203.0.113.7',
      });

      const row = await rowFor(token);

      expect(row).not.toBeNull();
      expect(row?.tokenHash).toBe(sha256Hex(token));
      expect(row?.tokenHash).not.toContain(token);
      expect(row?.userAgent).toBe('jest/spec');
      expect(row?.ip).toBe('203.0.113.7');
      expect(row?.revokedAt).toBeNull();
    });

    it('starts a new family per session and keeps the stored expiry equal to the token expiry', async () => {
      const first = await service.issueRefreshToken(user);
      const second = await service.issueRefreshToken(user);

      expect(first.familyId).not.toBe(second.familyId);

      const claims = jwt.decode<{ exp: number }>(first.token);
      expect(first.expiresAt.getTime()).toBe(claims.exp * 1000);

      const row = await rowFor(first.token);
      expect(row?.expiresAt.getTime()).toBe(claims.exp * 1000);
    });

    it('mints distinct tokens for the same user in immediate succession', async () => {
      // Without a per-token `jti` these would be byte-identical, hash
      // identically, and collide on `refresh_tokens_hash_uq`.
      const [first, second] = await Promise.all([
        service.issueRefreshToken(user),
        service.issueRefreshToken(user),
      ]);

      expect(first.token).not.toBe(second.token);
      expect(await rowsForUser(user.id)).toHaveLength(2);
    });
  });

  describe('rotateRefreshToken', () => {
    it('revokes the presented token and issues a replacement in the same family', async () => {
      const issued = await service.issueRefreshToken(user);

      const rotated = await service.rotateRefreshToken(issued.token, {
        userAgent: 'jest/rotate',
        ip: '198.51.100.4',
      });

      expect(rotated.refreshToken).not.toBe(issued.token);

      const oldRow = await rowFor(issued.token);
      const newRow = await rowFor(rotated.refreshToken);

      expect(oldRow?.revokedAt).not.toBeNull();
      expect(newRow?.revokedAt).toBeNull();
      expect(newRow?.familyId).toBe(oldRow?.familyId);
      expect(newRow?.userAgent).toBe('jest/rotate');
    });

    it('carries the subject into the new access token', async () => {
      const issued = await service.issueRefreshToken(user);
      const rotated = await service.rotateRefreshToken(issued.token);

      const payload = await jwt.verifyAsync<{ sub: string; email: string }>(
        rotated.accessToken,
        { secret: config.jwt.accessSecret },
      );

      expect(payload.sub).toBe(user.id);
      expect(payload.email).toBe(user.email);
    });

    it('refuses the token it just replaced', async () => {
      const issued = await service.issueRefreshToken(user);
      const rotated = await service.rotateRefreshToken(issued.token);

      await expect(service.rotateRefreshToken(issued.token)).rejects.toThrow(
        InvalidRefreshTokenException,
      );

      // …and the replacement went down with it — see the reuse test below.
      const replacement = await rowFor(rotated.refreshToken);
      expect(replacement?.revokedAt).not.toBeNull();
    });

    it('revokes the entire family when a rotated token is replayed', async () => {
      const issued = await service.issueRefreshToken(user);

      // Three rotations deep, so the family has a genuine lineage to destroy.
      const second = await service.rotateRefreshToken(issued.token);
      const third = await service.rotateRefreshToken(second.refreshToken);
      const live = await service.rotateRefreshToken(third.refreshToken);

      expect((await rowFor(live.refreshToken))?.revokedAt).toBeNull();

      // The attacker presents a token the legitimate holder already spent.
      await expect(service.rotateRefreshToken(issued.token)).rejects.toThrow(
        InvalidRefreshTokenException,
      );

      const rows = await rowsForUser(user.id);
      expect(rows).toHaveLength(4);
      expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
    });

    it('leaves other families alone when one is revoked for reuse', async () => {
      const compromised = await service.issueRefreshToken(user);
      const otherDevice = await service.issueRefreshToken(user);

      await service.rotateRefreshToken(compromised.token);
      await expect(
        service.rotateRefreshToken(compromised.token),
      ).rejects.toThrow(InvalidRefreshTokenException);

      // A stolen token ends its own lineage, not every session the user has.
      expect((await rowFor(otherDevice.token))?.revokedAt).toBeNull();
    });

    it('rejects an expired token', async () => {
      const issued = await service.issueRefreshToken(user);

      // Backdate the stored expiry rather than waiting seven days. The row is
      // the authority on expiry precisely so that this is possible.
      await context.db
        .update(refreshTokens)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(refreshTokens.tokenHash, sha256Hex(issued.token)));

      await expect(service.rotateRefreshToken(issued.token)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });

    it('rejects a token that was never issued', async () => {
      await expect(service.rotateRefreshToken('not-a-jwt')).rejects.toThrow(
        InvalidRefreshTokenException,
      );

      // Correctly shaped, correctly signed, but never stored: a token minted by
      // someone who learned the secret still has to exist in the table.
      const forged = await jwt.signAsync(
        { sub: user.id, email: user.email, jti: 'forged' },
        { secret: config.jwt.refreshSecret, expiresIn: '7d' },
      );

      await expect(service.rotateRefreshToken(forged)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });

    it('rejects an access token presented as a refresh token', async () => {
      const { accessToken } = await service.issueAccessToken(user);

      await expect(service.rotateRefreshToken(accessToken)).rejects.toThrow(
        InvalidRefreshTokenException,
      );
    });
  });

  describe('revocation', () => {
    it('revokes one token and stays silent about unknown ones', async () => {
      const issued = await service.issueRefreshToken(user);

      await service.revokeToken(issued.token);
      expect((await rowFor(issued.token))?.revokedAt).not.toBeNull();

      // Logout is idempotent: a second call, and a cookie that never named a
      // real token, both have to resolve rather than throw.
      await expect(service.revokeToken(issued.token)).resolves.toBeUndefined();
      await expect(service.revokeToken('garbage')).resolves.toBeUndefined();
    });

    it('revokes every live session for a user', async () => {
      await service.issueRefreshToken(user);
      await service.issueRefreshToken(user);
      const alreadyGone = await service.issueRefreshToken(user);
      await service.revokeToken(alreadyGone.token);

      // Only the two still-live rows are counted.
      await expect(service.revokeAllForUser(user.id)).resolves.toBe(2);

      const rows = await rowsForUser(user.id);
      expect(rows.every((row) => row.revokedAt !== null)).toBe(true);
    });

    it('spares the current session when asked to', async () => {
      const current = await service.issueRefreshToken(user);
      await service.issueRefreshToken(user);
      await service.issueRefreshToken(user);

      await expect(
        service.revokeAllForUserExcept(user.id, current.token),
      ).resolves.toBe(2);

      const rows = await rowsForUser(user.id);
      const live = rows.filter((row) => row.revokedAt === null);

      expect(live).toHaveLength(1);
      expect(live[0]?.tokenHash).toBe(sha256Hex(current.token));

      // The spared token still rotates, which is the point of sparing it.
      const rotated = await service.rotateRefreshToken(current.token);
      expect(rotated.refreshToken).not.toBe(current.token);
    });

    it('does not touch another user’s sessions', async () => {
      const other = await context.createUser();
      const otherToken = await service.issueRefreshToken(other);
      await service.issueRefreshToken(user);

      await service.revokeAllForUser(user.id);

      const [row] = await context.db
        .select()
        .from(refreshTokens)
        .where(
          and(
            eq(refreshTokens.userId, other.id),
            eq(refreshTokens.tokenHash, sha256Hex(otherToken.token)),
          ),
        );

      expect(row?.revokedAt).toBeNull();
    });
  });
});
