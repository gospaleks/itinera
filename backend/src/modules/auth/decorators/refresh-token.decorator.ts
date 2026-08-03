import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { readRefreshCookie } from '../refresh-cookie';

/**
 * Injects the raw refresh token from the cookie, or `undefined`.
 *
 * `undefined` is a legitimate value rather than an error: `POST /auth/logout` is
 * idempotent and answers 204 whether or not a cookie arrived
 * (docs/04-api-contract.md §3.5).
 */
export const RefreshToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined =>
    readRefreshCookie(ctx.switchToHttp().getRequest<Request>()),
);
