import { Injectable } from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { PinoLogger } from 'nestjs-pino';

import { randomTokenBase64Url, sha256Hex } from '../../common';
import { loadConfiguration } from '../../config';
import type { DrizzleExecutor } from '../../database';
import { InvalidRefreshTokenException } from './exceptions';
import { RefreshTokenRepository } from './refresh-token.repository';

/** Who a token is for. Exactly the fields that end up in `req.user`. */
export interface TokenSubject {
  id: string;
  email: string;
}

/**
 * Where a refresh token was issued from. A plain object rather than a `Request`:
 * services must stay callable without HTTP (docs/03-backend-conventions.md §2).
 */
export interface TokenContext {
  userAgent?: string | null;
  ip?: string | null;
}

export interface AccessToken {
  accessToken: string;
  /** Seconds until the access token expires — the contract's `expiresIn`. */
  expiresIn: number;
}

export interface IssuedTokens extends AccessToken {
  /** The raw refresh token. Only ever leaves the API as a `Set-Cookie` value. */
  refreshToken: string;
  refreshExpiresAt: Date;
}

/** The claims an access token carries. `JwtStrategy` parses exactly these. */
export interface AccessTokenPayload {
  sub: string;
  email: string;
}

interface RefreshTokenPayload extends AccessTokenPayload {
  /**
   * A random per-token value.
   *
   * Without it two refresh tokens minted for the same user within the same
   * second are byte-identical — same payload, same `iat`, same `exp`, same
   * signature — and so hash identically and collide on `refresh_tokens_hash_uq`.
   * Registering and logging in inside one second is enough to hit it.
   */
  jti: string;
}

interface SignedClaims {
  iat?: number;
  exp?: number;
}

/**
 * Issues, rotates and revokes the two token types.
 *
 * The access token is stateless and short-lived; the refresh token is a JWT
 * whose SHA-256 hash is also stored, which is what makes it revocable. Both
 * halves are checked on rotation: the signature proves we minted it, the row
 * proves it has not already been spent (docs/01-architecture.md §4.1).
 */
@Injectable()
export class TokenService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessTtl: string;
  private readonly refreshTtl: string;

  constructor(
    private readonly jwt: JwtService,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TokenService.name);

    const { jwt: config } = loadConfiguration();

    this.accessSecret = config.accessSecret;
    this.refreshSecret = config.refreshSecret;
    this.accessTtl = config.accessTtl;
    this.refreshTtl = config.refreshTtl;
  }

  /** Signs a short-lived bearer token. Nothing is stored; it cannot be revoked. */
  async issueAccessToken(user: TokenSubject): Promise<AccessToken> {
    const payload: AccessTokenPayload = { sub: user.id, email: user.email };

    const { token, issuedAt, expiresAt } = await this.sign(
      payload,
      this.accessSecret,
      this.accessTtl,
    );

    return { accessToken: token, expiresIn: expiresAt - issuedAt };
  }

  /**
   * Signs a refresh token and records its hash.
   *
   * Omit `familyId` to start a new rotation lineage — PostgreSQL generates one.
   * Pass the existing one to continue a lineage during rotation.
   */
  async issueRefreshToken(
    user: TokenSubject,
    context: TokenContext = {},
    familyId?: string,
  ): Promise<{ token: string; expiresAt: Date; familyId: string }> {
    const payload: RefreshTokenPayload = {
      sub: user.id,
      email: user.email,
      jti: randomTokenBase64Url(16),
    };

    const signed = await this.sign(
      payload,
      this.refreshSecret,
      this.refreshTtl,
    );

    // The row's expiry is read back off the token that was just signed rather
    // than recomputed from the TTL string. One source of truth means the stored
    // expiry and the token's own `exp` cannot drift apart, and no duration
    // parser has to exist.
    const expiresAt = new Date(signed.expiresAt * 1000);

    const stored = await this.refreshTokens.create({
      userId: user.id,
      tokenHash: sha256Hex(signed.token),
      expiresAt,
      familyId,
      userAgent: context.userAgent,
      ip: context.ip,
    });

    return { token: signed.token, expiresAt, familyId: stored.familyId };
  }

  /** Starts a new session: an access token plus a refresh token in a fresh family. */
  async issueSession(
    user: TokenSubject,
    context: TokenContext = {},
  ): Promise<IssuedTokens> {
    const [access, refresh] = await Promise.all([
      this.issueAccessToken(user),
      this.issueRefreshToken(user, context),
    ]);

    return {
      ...access,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  /**
   * Exchanges a refresh token for a new pair, invalidating the one presented.
   *
   * Rotation is unconditional: the presented token is dead when this returns,
   * whether or not the response reaches the client
   * (docs/04-api-contract.md §3.4). Presenting an already-rotated token is read
   * as theft — the legitimate holder and the thief cannot both have it — and
   * ends every session in that lineage.
   *
   * @throws InvalidRefreshTokenException if the token is unsigned by us,
   * unknown, expired, or being replayed.
   */
  async rotateRefreshToken(
    raw: string,
    context: TokenContext = {},
  ): Promise<IssuedTokens> {
    // Signature only. Expiry is judged from the stored row instead, so that a
    // token replayed after its own `exp` still reaches the reuse check below
    // rather than being dismissed as merely stale — the family it belongs to may
    // well still be live.
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshTokenPayload>(raw, {
        secret: this.refreshSecret,
        ignoreExpiration: true,
      });
    } catch {
      throw new InvalidRefreshTokenException();
    }

    const tokenHash = sha256Hex(raw);
    const claimed = await this.refreshTokens.claim(tokenHash);

    if (!claimed) {
      await this.handleFailedClaim(tokenHash);
      throw new InvalidRefreshTokenException();
    }

    if (claimed.expiresAt.getTime() <= Date.now()) {
      throw new InvalidRefreshTokenException();
    }

    const user: TokenSubject = { id: claimed.userId, email: payload.email };

    const [access, refresh] = await Promise.all([
      this.issueAccessToken(user),
      this.issueRefreshToken(user, context, claimed.familyId),
    ]);

    this.logger.info(
      { userId: claimed.userId, familyId: claimed.familyId },
      'auth.refresh.rotated',
    );

    return {
      ...access,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  /**
   * Revokes one refresh token. Silent when it does not exist or is already
   * revoked — logout is idempotent, and a stale cookie still gets a 204
   * (docs/04-api-contract.md §3.5).
   *
   * The signature is deliberately not verified: the hash lookup is the
   * authority, and a forged token simply matches no row.
   */
  async revokeToken(raw: string): Promise<void> {
    await this.refreshTokens.revokeByHash(sha256Hex(raw));
  }

  /** Ends every session for a user. Returns how many were live. */
  async revokeAllForUser(
    userId: string,
    executor?: DrizzleExecutor,
  ): Promise<number> {
    const revoked = await this.refreshTokens.revokeAllForUser(
      userId,
      {},
      executor,
    );

    this.logger.info({ userId, revoked }, 'auth.sessions.revoked_all');
    return revoked;
  }

  /**
   * Ends every session for a user except the one presenting `raw`.
   *
   * Changing a password should not log you out of the browser you changed it in,
   * while still evicting anyone else holding a token.
   */
  async revokeAllForUserExcept(
    userId: string,
    raw: string,
    executor?: DrizzleExecutor,
  ): Promise<number> {
    const revoked = await this.refreshTokens.revokeAllForUser(
      userId,
      { exceptTokenHash: sha256Hex(raw) },
      executor,
    );

    this.logger.info({ userId, revoked }, 'auth.sessions.revoked_others');
    return revoked;
  }

  /**
   * Decides why a claim failed. The token was signed by us, so there are exactly
   * two possibilities: it was never stored, or it was stored and already spent.
   */
  private async handleFailedClaim(tokenHash: string): Promise<void> {
    const existing = await this.refreshTokens.findByHash(tokenHash);

    if (!existing) {
      return;
    }

    // The row exists but could not be claimed, so it was revoked before this
    // request arrived — either rotated already or explicitly logged out. Both
    // mean a token that should no longer be in circulation is in circulation.
    const revoked = await this.refreshTokens.revokeFamily(existing.familyId);

    this.logger.warn(
      { userId: existing.userId, familyId: existing.familyId, revoked },
      'auth.refresh.reuse_detected',
    );
  }

  /**
   * Signs a payload and reports the `iat`/`exp` the signature actually carries.
   *
   * Reading them back rather than computing them keeps every downstream duration
   * — the response's `expiresIn`, the stored `expires_at`, the cookie's
   * `maxAge` — derived from the one authoritative value.
   */
  private async sign(
    payload: AccessTokenPayload | RefreshTokenPayload,
    secret: string,
    expiresIn: string,
  ): Promise<{ token: string; issuedAt: number; expiresAt: number }> {
    const token = await this.jwt.signAsync(payload, {
      secret,
      // `@types/jsonwebtoken` narrows `expiresIn` to `ms`'s template-literal
      // union, which a value read from the environment can never satisfy at the
      // type level. The cast is where that mismatch is acknowledged rather than
      // hidden: an unparseable duration throws here at startup, and the missing
      // `exp` check below catches anything that somehow does not.
      expiresIn: expiresIn as JwtSignOptions['expiresIn'],
    });
    const claims = this.jwt.decode<SignedClaims | null>(token);

    if (claims?.iat === undefined || claims.exp === undefined) {
      throw new Error(
        'Signed token carries no iat/exp claim — check JWT_ACCESS_TTL and ' +
          'JWT_REFRESH_TTL are valid duration strings.',
      );
    }

    return { token, issuedAt: claims.iat, expiresAt: claims.exp };
  }
}
