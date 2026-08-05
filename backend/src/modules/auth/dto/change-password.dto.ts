import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { PasswordSchema } from './password.schema';

/**
 * Changing a password from inside a session.
 *
 * `currentPassword` is bounded but **not** held to `PasswordSchema`. It is a
 * value that was already accepted at some point in the past, and the rules may
 * since have been tightened; rejecting it at the boundary would lock the one
 * account that most needs to change its password out of doing so. The upper
 * bound is still there so an enormous input cannot buy seconds of argon2 work,
 * and the answer to a wrong value is `INVALID_CREDENTIALS` — never
 * `VALIDATION_FAILED`, which would disclose that the stored password no longer
 * satisfies the current policy.
 */
export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: PasswordSchema,
});

export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export class ChangePasswordRequestDto extends createZodDto(
  ChangePasswordRequestSchema,
) {}
