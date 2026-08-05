import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { EmailSchema } from './email.schema';

/**
 * The only input to password recovery, and the only thing the endpoint may
 * react to.
 *
 * There is no response schema: the route answers 204 whether or not the address
 * belongs to an account (docs/04-api-contract.md §3.9). A body — any body —
 * would be somewhere for the difference to leak into.
 */
export const ForgotPasswordRequestSchema = z.object({
  email: EmailSchema,
});

export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export class ForgotPasswordRequestDto extends createZodDto(
  ForgotPasswordRequestSchema,
) {}
