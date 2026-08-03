import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import type { Observable } from 'rxjs';

import { IS_PUBLIC_KEY } from '../../../common';

/**
 * Deny by default.
 *
 * Registered globally in `AppModule`, so every route requires a valid access
 * token unless it carries `@Public()`. The reverse — remembering to protect each
 * new route — is the mistake that produces accidentally open endpoints
 * (docs/03-backend-conventions.md §5.1).
 *
 * The default `handleRequest` throws `UnauthorizedException`, which
 * `AllExceptionsFilter` already renders as 401 `UNAUTHENTICATED`.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(
    context: ExecutionContext,
  ): boolean | Promise<boolean> | Observable<boolean> {
    // getAllAndOverride, so a controller can be public wholesale and a single
    // route can still opt back in by carrying no decorator of its own.
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (isPublic) {
      return true;
    }

    return super.canActivate(context);
  }
}
