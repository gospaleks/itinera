import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { PasswordSchema } from './password.schema';
import { SingleUseTokenSchema } from './token.schema';

/**
 * Completing recovery: the token out of the emailed link, and what to replace
 * the password with.
 *
 * No response schema, deliberately. The route answers 204 and hands back
 * nothing — no user, no session, no token — so that a reset link cannot be
 * converted directly into a signed-in session (docs/plans/01, stage 5).
 */
export const ResetPasswordRequestSchema = z.object({
  token: SingleUseTokenSchema,
  newPassword: PasswordSchema,
});

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export class ResetPasswordRequestDto extends createZodDto(
  ResetPasswordRequestSchema,
) {}
