import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import type { User } from '../../users/users.repository';

/**
 * The token is 32 random bytes as base64url — 43 characters — but the schema
 * only bounds the length rather than pinning it. A malformed value has to be
 * `INVALID_TOKEN` and not `VALIDATION_FAILED`: telling a caller that their token
 * is the wrong *shape* distinguishes a corrupted link from a spent one, and
 * docs/04-api-contract.md §3.7 deliberately collapses every failure into one
 * code. The upper bound exists only so an enormous body cannot be hashed.
 */
export const VerifyEmailRequestSchema = z.object({
  token: z.string().trim().min(1).max(256),
});

export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

export class VerifyEmailRequestDto extends createZodDto(
  VerifyEmailRequestSchema,
) {}

/**
 * Deliberately not the full user shape. The route is public — it is reached from
 * an emailed link, with no access token — so it must not answer with an email
 * address, a display name, or anything else that would turn a leaked link into a
 * disclosure about the account it belongs to.
 */
export const VerifyEmailResponseSchema = z.object({
  emailVerified: z.boolean(),
});

export type VerifyEmailResponse = z.infer<typeof VerifyEmailResponseSchema>;

export class VerifyEmailResponseDto extends createZodDto(
  VerifyEmailResponseSchema,
) {}

/**
 * Reads the flag back off the row rather than hard-coding `true`, so the
 * response reports what the transaction actually wrote.
 */
export function toVerifyEmailResponse(user: User): VerifyEmailResponse {
  return { emailVerified: user.emailVerified };
}
