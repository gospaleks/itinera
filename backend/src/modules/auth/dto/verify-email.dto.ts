import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import type { User } from '../../users/users.repository';
import { SingleUseTokenSchema } from './token.schema';

export const VerifyEmailRequestSchema = z.object({
  token: SingleUseTokenSchema,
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
