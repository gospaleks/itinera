import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { z } from 'zod';

import type { RequestUser } from '../../../common';
import { loadConfiguration } from '../../../config';

/**
 * The claims an access token must carry to name a caller.
 *
 * Parsed rather than asserted: `req.user` is the single source of the `userId`
 * that phase 2 copies into the Mastra request context, and CLAUDE.md hard rule 4
 * makes that a trust boundary. A token whose payload is not this shape names
 * nobody.
 */
const AccessTokenClaimsSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
});

/** Verifies the bearer access token on every non-`@Public()` route. */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor() {
    const { jwt } = loadConfiguration();

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: jwt.accessSecret,
      ignoreExpiration: false,
      // Pinned. Accepting whatever algorithm the token claims is the
      // algorithm-confusion foot-gun: a token with `"alg":"none"`, or one signed
      // with a public key treated as an HMAC secret, would otherwise verify.
      algorithms: ['HS256'],
    });
  }

  /**
   * Turns a verified payload into the request identity.
   *
   * Deliberately does not read the database. The signature and expiry are the
   * whole check — see docs/adr/0001-no-database-lookup-when-verifying-an-access-token.md
   * for why, and for what bounds the revocation window.
   */
  validate(payload: unknown): RequestUser {
    const claims = AccessTokenClaimsSchema.safeParse(payload);

    if (!claims.success) {
      throw new UnauthorizedException();
    }

    return { id: claims.data.sub, email: claims.data.email };
  }
}
