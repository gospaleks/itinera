import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

import { MailModule } from '../mail';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard, JwtRefreshGuard } from './guards';
import { PasswordService } from './password.service';
import { RefreshTokenRepository } from './refresh-token.repository';
import { JwtRefreshStrategy, JwtStrategy } from './strategies';
import { TokenService } from './token.service';
import { VerificationTokenRepository } from './verification-token.repository';
import { VerificationTokenService } from './verification-token.service';

/**
 * Owns `refresh_tokens` and `verification_tokens`, and the logic that operates
 * on them (docs/01-architecture.md §3.2). The `users` table belongs to
 * `UsersModule`, which this module reaches through `UsersService`.
 *
 * `JwtModule` is registered with **no** secret. Access and refresh tokens are
 * signed with different secrets on purpose — compromising one must not yield
 * the other — so every call passes its own, and a module-level default would be
 * a silent way for the wrong one to be used.
 */
@Module({
  imports: [JwtModule.register({}), PassportModule, UsersModule, MailModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    TokenService,
    VerificationTokenService,
    RefreshTokenRepository,
    VerificationTokenRepository,
    JwtStrategy,
    JwtRefreshStrategy,
    JwtRefreshGuard,
    JwtAuthGuard,
  ],
  // JwtAuthGuard is exported because AppModule registers it globally, which
  // needs its provider — and its Reflector dependency — to be resolvable there.
  exports: [
    AuthService,
    PasswordService,
    TokenService,
    VerificationTokenService,
    JwtAuthGuard,
  ],
})
export class AuthModule {}
