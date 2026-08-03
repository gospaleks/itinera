import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { EmailSchema } from './email.schema';

/**
 * A 12-character minimum and no composition rules — no required symbol, no
 * required digit. Length is what resists guessing; composition rules mostly
 * produce `Password1!` and are the OWASP guidance's explicit non-recommendation.
 * The upper bound exists so an enormous input cannot turn one request into
 * seconds of argon2 work.
 */
export const RegisterRequestSchema = z.object({
  email: EmailSchema,
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(2).max(64),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}
