import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import {
  UserResponseSchema,
  toUserResponse,
  type UserResponse,
} from '../../users/dto';
import type { User } from '../../users/users.repository';
import type { AccessToken } from '../token.service';

/**
 * What register and login answer with: the tokens plus who you now are.
 *
 * The nested user is the *same* `UserResponseSchema` that `GET /users/me`
 * returns, so the generated frontend client has one `User` type
 * (docs/03-backend-conventions.md §3.1).
 *
 * The refresh token appears in neither schema below. It exists only as a
 * `Set-Cookie` header, which is what makes it unreachable from JavaScript.
 */
export const AuthSessionSchema = z.object({
  accessToken: z.string(),
  // Seconds. Derived from the signed token's own claims, never a literal — see
  // `TokenService.sign`, which reads `iat`/`exp` back off the token it just
  // produced so the response, the stored expiry and the cookie cannot disagree.
  expiresIn: z.number().int(),
  user: UserResponseSchema,
});

/** Refresh answers with tokens only — the client already knows the user. */
export const AuthTokensSchema = AuthSessionSchema.omit({ user: true });

export type AuthSession = z.infer<typeof AuthSessionSchema>;
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export class AuthSessionDto extends createZodDto(AuthSessionSchema) {}
export class AuthTokensDto extends createZodDto(AuthTokensSchema) {}

export function toAuthTokens(tokens: AccessToken): AuthTokens {
  return { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn };
}

export function toAuthSession(
  tokens: AccessToken,
  user: User,
): AuthSession & { user: UserResponse } {
  return { ...toAuthTokens(tokens), user: toUserResponse(user) };
}
