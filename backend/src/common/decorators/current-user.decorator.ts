import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import type { RequestUser } from '../types';

/**
 * Injects the authenticated caller, or one of its fields:
 *
 * ```ts
 * findMe(@CurrentUser() user: RequestUser)
 * findMe(@CurrentUser('id') userId: string)
 * ```
 *
 * The value comes from the verified access token and from nowhere else.
 */
export const CurrentUser = createParamDecorator(
  <K extends keyof RequestUser>(
    field: K | undefined,
    ctx: ExecutionContext,
  ): RequestUser | RequestUser[K] | undefined => {
    // `req.user` is typed by the global augmentation in
    // common/types/express.d.ts, which widens the empty `Express.User` that
    // `@types/passport` declares.
    const request = ctx.switchToHttp().getRequest<Request>();
    const user = request.user;

    if (!user) {
      return undefined;
    }

    return field ? user[field] : user;
  },
);
