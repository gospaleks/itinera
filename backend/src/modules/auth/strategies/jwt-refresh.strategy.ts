import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy, type JwtFromRequestFunction } from 'passport-jwt';
import { z } from 'zod';

import type { RequestUser } from '../../../common';
import { loadConfiguration } from '../../../config';
import { readRefreshCookie } from '../refresh-cookie';

const RefreshTokenClaimsSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
  jti: z.string(),
});

/** Never a header or a query string — the cookie is the only transport (§5.4). */
const fromRefreshCookie: JwtFromRequestFunction = (request: Request) =>
  readRefreshCookie(request) ?? null;

/**
 * Verifies the refresh cookie's signature before `POST /auth/refresh` runs.
 *
 * `TokenService.rotateRefreshToken` verifies the signature again, which is not
 * redundancy for its own sake: having the strategy here makes the route's
 * authentication declarative like every other protected route, and stops a
 * forged cookie before it costs a database round trip.
 */
@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor() {
    const { jwt } = loadConfiguration();

    super({
      jwtFromRequest: fromRefreshCookie,
      secretOrKey: jwt.refreshSecret,
      algorithms: ['HS256'],
      passReqToCallback: true,

      // TRUE on purpose, matching TokenService.rotateRefreshToken. Expiry is
      // judged from the stored row instead, so a token replayed after its own
      // `exp` still reaches the reuse check and revokes its family. Rejecting it
      // here would make theft undetectable simply by waiting a week.
      ignoreExpiration: true,
    });
  }

  /**
   * The raw token deliberately does not travel on `req.user`. The controller
   * reads it from the cookie through `@RefreshToken()`, so there is exactly one
   * reader and `req.user` means the same thing on every route.
   */
  validate(_request: Request, payload: unknown): RequestUser {
    const claims = RefreshTokenClaimsSchema.safeParse(payload);

    if (!claims.success) {
      throw new UnauthorizedException();
    }

    return { id: claims.data.sub, email: claims.data.email };
  }
}
