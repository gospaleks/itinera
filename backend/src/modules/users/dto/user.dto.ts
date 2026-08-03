import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import type { User } from '../users.repository';

/**
 * One user shape for the whole API.
 *
 * `POST /auth/register`, `POST /auth/login`, `GET /users/me` and
 * `PATCH /users/me` all answer with exactly this, so the generated frontend
 * client has one `User` type rather than several that drift
 * (docs/03-backend-conventions.md §3.1).
 *
 * It is also the mechanism, not just the documentation, of the rule that
 * `password_hash` never reaches a response: the global `ZodSerializerInterceptor`
 * parses every response through the route's schema, and `z.object` strips
 * whatever the schema does not declare.
 */
export const UserResponseSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  emailVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
});

export type UserResponse = z.infer<typeof UserResponseSchema>;

export class UserResponseDto extends createZodDto(UserResponseSchema) {}

/**
 * Domain object to wire format.
 *
 * Explicit rather than a spread: `z.iso.datetime()` rejects a `Date` instance,
 * so a forgotten conversion fails loudly through the serialiser instead of
 * quietly emitting the wrong type.
 */
export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}
