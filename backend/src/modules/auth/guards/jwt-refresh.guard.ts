import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

import type { RequestUser } from '../../../common';
import { InvalidRefreshTokenException } from '../exceptions';

/**
 * Guards `POST /auth/refresh` on the refresh cookie.
 *
 * Overrides `handleRequest` so a missing, forged or malformed cookie answers
 * `INVALID_REFRESH_TOKEN` rather than passport's generic `UNAUTHENTICATED`. The
 * route's failure has one code whether it is the guard or
 * `TokenService.rotateRefreshToken` that rejects the token
 * (docs/04-api-contract.md §3.4), so a client branches on one value.
 */
@Injectable()
export class JwtRefreshGuard extends AuthGuard('jwt-refresh') {
  handleRequest<TUser = RequestUser>(err: unknown, user: unknown): TUser {
    if (err || !user) {
      throw new InvalidRefreshTokenException();
    }

    return user as TUser;
  }
}
