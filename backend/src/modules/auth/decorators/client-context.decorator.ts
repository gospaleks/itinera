import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import type { TokenContext } from '../token.service';

/** A user agent long enough to be useful and short enough not to be a payload. */
const USER_AGENT_MAX_LENGTH = 512;

/**
 * Injects where a request came from, for the audit columns on `refresh_tokens`.
 *
 * The controller extracts it so `AuthService` never sees a `Request`: phase 2
 * calls the same service from agent tools, where there is no HTTP request to
 * read (docs/03-backend-conventions.md §2).
 *
 * `req.ip` is the socket address. `trust proxy` is deliberately unset, so a
 * client cannot dictate this value with an `X-Forwarded-For` header — which
 * would both poison this audit trail and let it reset its own rate-limit bucket.
 */
export const ClientContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TokenContext => {
    const request = ctx.switchToHttp().getRequest<Request>();
    const userAgent = request.headers['user-agent'];

    return {
      userAgent: userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
      ip: request.ip ?? null,
    };
  },
);
