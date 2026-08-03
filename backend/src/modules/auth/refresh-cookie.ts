import type { CookieOptions, Response } from 'express';

import { DEFAULT_API_VERSION, GLOBAL_PREFIX } from '../../app.setup';
import { loadConfiguration } from '../../config';

export const REFRESH_COOKIE_NAME = 'refresh_token';

/**
 * Wide enough that `logout` can read and clear the cookie, narrow enough that it
 * is not sent with ordinary API calls (docs/01-architecture.md §4.1).
 *
 * Derived from the routing conventions rather than written out, so it cannot
 * silently stop covering `/auth` if the prefix or the default version ever
 * changes — "refresh cookie path too narrow, breaking logout" is a named risk in
 * docs/plans/01-bootstrap-and-auth.md.
 */
export const REFRESH_COOKIE_PATH = `/${GLOBAL_PREFIX}/v${DEFAULT_API_VERSION}/auth`;

/**
 * The attributes, in one place.
 *
 * `clearCookie` matches a cookie by name, path **and** domain; if the attributes
 * here and at clear time ever disagreed the browser would simply keep the old
 * cookie, and logout would appear to succeed while leaving a live session
 * behind. Both callers below read from this one function for that reason.
 */
function cookieOptions(): CookieOptions {
  return {
    // Unreachable from JavaScript, which is what makes storing a long-lived
    // credential in the browser acceptable at all.
    httpOnly: true,
    // Plain HTTP in development would drop a Secure cookie outright.
    secure: loadConfiguration().app.isProduction,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  };
}

/**
 * Sets the refresh cookie.
 *
 * `maxAge` comes from the token's own expiry rather than from parsing
 * `JWT_REFRESH_TTL`, so the cookie, the stored `expires_at` and the JWT's `exp`
 * are all the same instant read from one source (see `TokenService.sign`).
 */
export function setRefreshCookie(
  response: Response,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(REFRESH_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

export function clearRefreshCookie(response: Response): void {
  response.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
}

/** What `cookie-parser` leaves on the request. Narrow, so no `any` crosses here. */
interface RequestWithCookies {
  cookies?: Record<string, unknown>;
}

/**
 * Reads the raw refresh token, or `undefined` when there is none.
 *
 * The single reader: the refresh strategy's JWT extractor and the logout route
 * both go through it, so "where does the refresh token come from" has one
 * answer.
 */
export function readRefreshCookie(
  request: RequestWithCookies,
): string | undefined {
  const value = request.cookies?.[REFRESH_COOKIE_NAME];

  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
