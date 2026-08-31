import type { NextFunction, Request, Response } from 'express';

/**
 * Strips port numbers from `X-Forwarded-For` before Express parses it.
 *
 * Express derives `req.ip` from that header once `trust proxy` is set, and it
 * expects bare addresses. Some Azure front ends — Application Gateway
 * documents this explicitly, and App Service has been reported to do the same —
 * append the client's *source port*, producing `1.2.3.4:52134`. Express has no
 * reason to strip it, so `req.ip` becomes a value that is unique per TCP
 * connection.
 *
 * That failure is silent and total: `ThrottlerGuard` keys its buckets on
 * `req.ip`, so every request would land in a bucket of its own and **the rate
 * limits would stop existing** — with no error, no log, and a 200 on every
 * request that should have been a 429. The audit columns on `refresh_tokens`
 * would fill with addresses that never repeat.
 *
 * Written as a normalisation rather than as a check, deliberately. Whether a
 * given Azure front end adds the port is a property of infrastructure this
 * project does not control and cannot assert in a test; stripping is a no-op
 * when there is no port, so the middleware is correct either way and does not
 * depend on a claim about somebody else's proxy staying true.
 *
 * Installed only when `TRUST_PROXY > 0` — with the header untrusted there is
 * nothing to normalise, and rewriting an attacker-supplied header would suggest
 * otherwise.
 */

/**
 * One `X-Forwarded-For` entry without its port.
 *
 * The three shapes that must survive intact are the reason this is a set of
 * patterns rather than a `split(':')`: a bare IPv6 address is *all* colons, and
 * naively cutting at the first one would turn `2001:db8::1` into `2001`.
 *
 * | Input                | Output       |
 * |----------------------|--------------|
 * | `1.2.3.4:52134`      | `1.2.3.4`    |
 * | `1.2.3.4`            | `1.2.3.4`    |
 * | `[2001:db8::1]:443`  | `2001:db8::1`|
 * | `[2001:db8::1]`      | `2001:db8::1`|
 * | `2001:db8::1`        | `2001:db8::1`|
 */
export function stripForwardedPort(entry: string): string {
  const value = entry.trim();

  // Bracketed IPv6, with or without a trailing port. The brackets exist to
  // disambiguate the port separator from the address's own colons, so once they
  // are matched the port is unambiguous.
  // `?? value` on every capture rather than a non-null assertion: the group is
  // not optional in either pattern, so it cannot be undefined, but
  // `noUncheckedIndexedAccess` types it that way and returning the input
  // unchanged is the right answer for an entry this function cannot parse.
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);

  if (bracketed) {
    return bracketed[1] ?? value;
  }

  // Exactly one colon followed by digits: an IPv4 address or a hostname with a
  // port. An unbracketed IPv6 address has at least two colons and so cannot
  // match, which is what keeps it whole.
  const withPort = /^([^:]+):\d+$/.exec(value);

  return withPort ? (withPort[1] ?? value) : value;
}

/** Every entry in a comma-separated `X-Forwarded-For`, ports removed. */
export function normaliseForwardedFor(header: string): string {
  return header
    .split(',')
    .map((entry) => stripForwardedPort(entry))
    .filter((entry) => entry.length > 0)
    .join(', ');
}

/**
 * Express middleware form. Must run before anything reads `req.ip` — that is a
 * getter evaluated on each access, so rewriting the header first is enough and
 * nothing needs to be recomputed.
 */
export function forwardedForNormaliser() {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const header = request.headers['x-forwarded-for'];

    if (typeof header === 'string') {
      request.headers['x-forwarded-for'] = normaliseForwardedFor(header);
    } else if (Array.isArray(header)) {
      // Node exposes a repeated header as an array. Express reads the first
      // entry, but normalising all of them keeps the two from disagreeing.
      request.headers['x-forwarded-for'] = header.map((entry) =>
        normaliseForwardedFor(entry),
      );
    }

    next();
  };
}
