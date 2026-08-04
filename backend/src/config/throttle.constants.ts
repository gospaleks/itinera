import { hours, minutes, type ThrottlerOptions } from '@nestjs/throttler';

/** One throttler, named `default`. See `RETRY_AFTER` note below. */
export const THROTTLERS: ThrottlerOptions[] = [
  {
    name: 'default',
    ttl: minutes(1),
    // The catch-all for everything without its own override. Generous, because
    // the routes that need a real limit declare one; this exists to stop a
    // pathological client, not to shape normal traffic.
    limit: 100,
  },
];

/**
 * Per-route overrides, mirroring docs/04-api-contract.md §3.1 one for one.
 *
 * Deliberately **not** environment variables. CLAUDE.md hard rule 8 makes these
 * part of the thesis contribution, and `env.schema.ts` enforces floors for the
 * argon2 and JWT settings precisely because a number lowered in a `.env` looks
 * like a settings change rather than a code change. There is no environment in
 * which these should differ, so the cheapest way to keep them honest is to give
 * them nowhere else to live (docs/03-backend-conventions.md §7.1).
 *
 * Every entry targets the throttler named `default` on purpose: `ThrottlerGuard`
 * emits a bare `Retry-After` only for that name and `Retry-After-<name>` for any
 * other, and docs/04-api-contract.md §2 promises the bare header.
 */
export const THROTTLE_REGISTER = { limit: 5, ttl: hours(1) };
export const THROTTLE_LOGIN = { limit: 5, ttl: minutes(1) };
export const THROTTLE_REFRESH = { limit: 30, ttl: minutes(1) };
export const THROTTLE_LOGOUT = { limit: 30, ttl: minutes(1) };
export const THROTTLE_LOGOUT_ALL = { limit: 10, ttl: hours(1) };
export const THROTTLE_VERIFY_EMAIL = { limit: 10, ttl: hours(1) };
export const THROTTLE_RESEND_VERIFICATION = { limit: 3, ttl: hours(1) };
