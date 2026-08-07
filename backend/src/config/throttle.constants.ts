import {
  hours,
  minutes,
  type ThrottlerGetTrackerFunction,
  type ThrottlerOptions,
} from '@nestjs/throttler';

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

/**
 * Keys `forgot-password` by the address it was asked about rather than by the
 * caller's IP — the one limit in §3.1 that is not per client.
 *
 * Three things this function has to get right, none of them obvious:
 *
 * 1. **The key comes from the submitted address alone, never from the database.**
 *    The counter has to advance identically whether or not an account exists; a
 *    limiter that looked the address up first would be exactly the enumeration
 *    oracle that the endpoint's unconditional 204 exists to close.
 * 2. **Guards run before pipes**, so this sees the *raw* body — `EmailSchema`
 *    has not run yet. Normalising here is what stops `User@X.com`,
 *    `user@x.com` and `" user@x.com "` from getting three separate buckets and
 *    turning a 3/hour limit into 3 per spelling. It is the same ordering hazard
 *    that cost `LocalStrategy` its place in stage 5.
 * 3. A body with no usable `email` falls back to the caller's address, matching
 *    what `ThrottlerGuard.getTracker` would have returned. Such a request is
 *    rejected by the validation pipe moments later; it must still cost the
 *    sender something, and it must not share a bucket with everyone else's
 *    malformed requests.
 */
const trackByEmail: ThrottlerGetTrackerFunction = (req) => {
  const { body, ips, ip } = req as {
    body?: unknown;
    ips?: string[];
    ip?: string;
  };

  const email =
    typeof body === 'object' && body !== null
      ? (body as { email?: unknown }).email
      : undefined;

  if (typeof email === 'string' && email.trim() !== '') {
    return `email:${email.trim().toLowerCase()}`;
  }

  return ips?.[0] ?? ip ?? 'unknown';
};

export const THROTTLE_FORGOT_PASSWORD = {
  limit: 3,
  ttl: hours(1),
  getTracker: trackByEmail,
};
export const THROTTLE_RESET_PASSWORD = { limit: 5, ttl: hours(1) };
export const THROTTLE_CHANGE_PASSWORD = { limit: 5, ttl: hours(1) };

/**
 * Stricter than the catch-all, and sized against the *model provider* rather
 * than against this server.
 *
 * One chat turn is not one upstream request: from stage 3 it fans out into a
 * title generation, and from stage 6 a scope classification, before the main
 * model runs at all. Gemini's free tier has been reported as low as 10 requests
 * per minute for Flash (docs/plans/02-agent-core.md §5 records the conflicting
 * figures and the decision to size against the lower bound), so a limit above
 * this would only convert our 429 into the provider's — later, less clearly,
 * and after spending part of a daily quota.
 */
export const THROTTLE_CHAT = { limit: 10, ttl: minutes(1) };
