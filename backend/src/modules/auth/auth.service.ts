import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { RequestUser } from '../../common';
import { loadConfiguration } from '../../config';
import { MailService, verifyEmailTemplate } from '../mail';
import type { User } from '../users/users.repository';
import { UsersService } from '../users/users.service';
import {
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from './exceptions';
import { PasswordService } from './password.service';
import {
  TokenService,
  type IssuedTokens,
  type TokenContext,
  type TokenSubject,
} from './token.service';
import { VerificationTokenService } from './verification-token.service';

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
}

/** A freshly minted session together with the account it belongs to. */
export interface AuthSessionResult extends IssuedTokens {
  user: User;
}

/**
 * The account lifecycle, as business logic.
 *
 * Nothing here knows about `Request`, `Response`, cookies or headers: phase 2
 * calls these methods from agent tools, where there is no HTTP request
 * (docs/03-backend-conventions.md §2). The controller adapts.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly verificationTokens: VerificationTokenService,
    private readonly mail: MailService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AuthService.name);
  }

  /**
   * Creates an account and signs the new user in immediately.
   *
   * The verification email is dispatched without being awaited: verification is
   * optional, and a mail outage must not turn into a failed registration
   * (docs/plans/01, stage 3).
   *
   * @throws EmailAlreadyRegisteredException
   */
  async register(
    input: RegisterInput,
    context: TokenContext = {},
  ): Promise<AuthSessionResult> {
    const passwordHash = await this.passwords.hash(input.password);

    const user = await this.users.createWithProfile({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
    });

    const tokens = await this.tokens.issueSession(user, context);

    void this.dispatchVerificationEmail(user);

    this.logger.info({ userId: user.id }, 'user.registered');

    return { ...tokens, user };
  }

  /**
   * Checks an email and password pair.
   *
   * @throws InvalidCredentialsException for an unknown email, a wrong password,
   * and an account with no password set alike.
   */
  async validateCredentials(
    email: string,
    password: string,
  ): Promise<RequestUser> {
    const credentials = await this.users.findCredentials(email);

    if (!credentials) {
      // Equalise the response time. Without this an unknown address answers in
      // microseconds while a known one spends ~57 ms in argon2, and that
      // difference is a working account-enumeration oracle
      // (docs/03-backend-conventions.md §5.5).
      await this.passwords.dummyVerify();
      throw new InvalidCredentialsException();
    }

    // `verify` burns a dummy verification of its own when the stored hash is
    // null, so an account without a password is indistinguishable by timing from
    // one with the wrong password.
    const matches = await this.passwords.verify(
      credentials.passwordHash,
      password,
    );

    if (!matches) {
      this.logger.warn({ userId: credentials.id }, 'auth.login.failed');
      throw new InvalidCredentialsException();
    }

    return { id: credentials.id, email: credentials.email };
  }

  /** Issues a session for an already-authenticated subject and records the sign-in. */
  async login(
    subject: TokenSubject,
    context: TokenContext = {},
  ): Promise<AuthSessionResult> {
    const [tokens, user] = await Promise.all([
      this.tokens.issueSession(subject, context),
      this.users.markLoggedIn(subject.id),
    ]);

    this.logger.info({ userId: user.id }, 'auth.login.succeeded');

    return { ...tokens, user };
  }

  /** @throws InvalidRefreshTokenException */
  async refresh(
    raw: string | undefined,
    context: TokenContext = {},
  ): Promise<IssuedTokens> {
    if (raw === undefined) {
      // Same exception the guard raises, so an absent cookie and a rejected one
      // are one code to a client. Checked here too because the guard is an HTTP
      // concern and this method must hold on its own.
      throw new InvalidRefreshTokenException();
    }

    return this.tokens.rotateRefreshToken(raw, context);
  }

  /** Idempotent: an absent, unknown or already-revoked token is still a success. */
  async logout(raw: string | undefined): Promise<void> {
    if (raw === undefined) {
      return;
    }

    await this.tokens.revokeToken(raw);
  }

  async logoutAll(userId: string): Promise<void> {
    await this.tokens.revokeAllForUser(userId);
  }

  /**
   * Sends the verification email, swallowing every failure.
   *
   * `MailService.send` never throws, but `VerificationTokenService.issue` writes
   * to the database and can. This runs unawaited, so an escaping rejection would
   * be an unhandled promise rejection rather than a failed request — the catch is
   * what makes "dispatch without awaiting" safe.
   */
  private async dispatchVerificationEmail(user: User): Promise<void> {
    try {
      const config = loadConfiguration();
      const token = await this.verificationTokens.issue(
        user.id,
        'email_verification',
      );

      // The link targets a frontend route, which then calls the API. The
      // frontend does not exist yet; building the link this way now means
      // nothing changes when it does (docs/plans/01, stage 6).
      const verifyUrl = `${config.app.frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;

      await this.mail.send(
        user.email,
        verifyEmailTemplate({
          displayName: user.displayName,
          verifyUrl,
          expiresInHours: config.tokens.emailVerificationTtlHours,
        }),
      );
    } catch (error) {
      this.logger.error(
        { err: error, userId: user.id },
        'auth.verification_email.dispatch_failed',
      );
    }
  }
}
