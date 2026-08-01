import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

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
    // Typed at the call site rather than by augmenting Express globally;
    // passport's own request augmentation arrives with the strategies in
    // stage 5, and two competing declarations are worse than one cast.
    const request = ctx.switchToHttp().getRequest<{ user?: RequestUser }>();
    const user = request.user;

    if (!user) {
      return undefined;
    }

    return field ? user[field] : user;
  },
);
