import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { PasswordService } from './password.service';
import { RefreshTokenRepository } from './refresh-token.repository';
import { TokenService } from './token.service';
import { VerificationTokenRepository } from './verification-token.repository';
import { VerificationTokenService } from './verification-token.service';

/**
 * Owns `refresh_tokens` and `verification_tokens`, and the logic that operates
 * on them (docs/01-architecture.md §3.2).
 *
 * `JwtModule` is registered with **no** secret. Access and refresh tokens are
 * signed with different secrets on purpose — compromising one must not yield
 * the other — so every call passes its own, and a module-level default would be
 * a silent way for the wrong one to be used.
 */
@Module({
  imports: [JwtModule.register({})],
  providers: [
    PasswordService,
    TokenService,
    VerificationTokenService,
    RefreshTokenRepository,
    VerificationTokenRepository,
  ],
  exports: [PasswordService, TokenService, VerificationTokenService],
})
export class AuthModule {}
