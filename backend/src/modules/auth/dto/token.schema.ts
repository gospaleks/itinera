import { z } from 'zod';

/**
 * A single-use token as it arrives back from an emailed link — email
 * verification and password reset alike.
 *
 * The value is 32 random bytes as base64url — 43 characters — but the schema
 * only bounds the length rather than pinning it. A malformed value has to be
 * `INVALID_TOKEN` and not `VALIDATION_FAILED`: telling a caller that their token
 * is the wrong *shape* distinguishes a corrupted link from a spent one, and
 * docs/04-api-contract.md §3.7 and §3.10 deliberately collapse every failure
 * into one code. The upper bound exists only so an enormous body cannot be
 * hashed.
 */
export const SingleUseTokenSchema = z.string().trim().min(1).max(256);
