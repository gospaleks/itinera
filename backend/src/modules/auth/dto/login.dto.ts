import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { EmailSchema } from './email.schema';

/**
 * Note the password is `min(1)`, not the `min(12)` that registration enforces.
 *
 * Rejecting a short password at login with `VALIDATION_FAILED` while a wrong one
 * gets `INVALID_CREDENTIALS` is a weak oracle — it tells a caller that whatever
 * they tried was not even a candidate. It would also lock out any account
 * created before a future policy change.
 */
export const LoginRequestSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(128),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export class LoginRequestDto extends createZodDto(LoginRequestSchema) {}
