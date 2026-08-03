import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * A partial patch of the two fields a user may change about themselves.
 *
 * The email is deliberately absent: changing it needs a verify-then-swap flow
 * and is out of scope for phase 1 (docs/04-api-contract.md §4). `emailVerified`
 * and `lastLoginAt` are the system's to write, not the user's.
 */
export const UpdateUserRequestSchema = z
  .object({
    displayName: z.string().trim().min(2).max(64).optional(),
    // Nullable so a user can remove their avatar; absent leaves it untouched.
    avatarUrl: z.url().max(2048).nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, {
    // An UPDATE with no columns is a database error, and a 500 for an empty
    // body would be the API's fault rather than the caller's.
    message: 'Provide at least one field to update',
  });

export class UpdateUserRequestDto extends createZodDto(
  UpdateUserRequestSchema,
) {}
