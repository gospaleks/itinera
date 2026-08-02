import { createHash, randomBytes } from 'node:crypto';

/**
 * Hex-encoded SHA-256.
 *
 * This is the one-way function applied to refresh tokens and to single-use
 * verification tokens before they are stored, so a database dump does not hand
 * over usable credentials. Plain SHA-256 rather than argon2 is correct here and
 * is not an oversight: these values are 256 bits of output from a CSPRNG or a
 * signed JWT, not a human-chosen password, so there is no dictionary to run and
 * the slow, memory-hard hash that passwords need would only add latency to every
 * token lookup (docs/01-architecture.md §4.3).
 *
 * The result is deterministic on purpose — it is what makes
 * `where token_hash = $1` an indexed lookup rather than a table scan.
 */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * A cryptographically random, URL-safe token.
 *
 * base64url because the value travels in an emailed link: base64 proper would
 * need percent-encoding for `+` and `/`, and mail clients are unreliable about
 * where they stop underlining a URL.
 *
 * The default of 32 bytes is the size specified for verification and reset
 * tokens; 256 bits of entropy is what allows them to be stored under a fast
 * hash and checked without rate limiting the redemption itself.
 */
export function randomTokenBase64Url(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
