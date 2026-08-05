import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { EmailSchema } from './email.schema';
import { PasswordSchema } from './password.schema';

export const RegisterRequestSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  displayName: z.string().trim().min(2).max(64),
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}
