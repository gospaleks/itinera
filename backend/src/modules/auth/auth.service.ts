import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { RequestUser } from '../../common';
import { loadConfiguration } from '../../config';
import { DRIZZLE, type DrizzleDatabase } from '../../database';
import {
  MailService,
  passwordChangedTemplate,
  passwordResetTemplate,
  verifyEmailTemplate,
} from '../mail';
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

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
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
    // The transaction handle, not a way into another module's tables. Email
    // verification and — in stage 7 — password reset have to redeem a token and
    // perform the action it authorises atomically, and the transaction has to be
    // opened by whoever spans both modules. Every statement inside it still runs
    // through the service that owns the table.
    @Inject(DRIZZLE) private readonly db: DrizzleDatabase,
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
   * Spends a verification token and confirms the address.
   *
   * Both statements run in one transaction: a single-use token must be marked
   * used in the same transaction as the action it authorises
   * (docs/03-backend-conventions.md §5.8). Split, a failure between them would
   * burn the token and leave the account unverified, and the emailed link the
   * user is holding would already be dead.
   *
   * Returns the updated user rather than nothing, so the response reports what
   * was persisted instead of asserting it. No session is issued and no cookie is
   * touched — a verification link is not a credential.
   *
   * @throws InvalidTokenException if the token is unknown, of the wrong type,
   * expired, or already spent — the four are deliberately indistinguishable.
   * @throws UserNotFoundException
   */
  async verifyEmail(rawToken: string): Promise<User> {
    const user = await this.db.transaction(async (tx) => {
      const userId = await this.verificationTokens.redeem(
        rawToken,
        'email_verification',
        tx,
      );

      return this.users.markEmailVerified(userId, tx);
    });

    this.logger.info({ userId: user.id }, 'auth.email_verification.succeeded');

    return user;
  }

  /**
   * Issues a fresh verification link, retiring any outstanding one.
   *
   * A verified account is a no-op that still succeeds: the caller is
   * authenticated and already knows its own status from `GET /users/me`, so
   * there is nothing to disclose, and answering an error would only invite the
   * client to treat a settled state as a failure. Skipping the send is what
   * stops a verified account being used as a mail generator, and avoids minting
   * a token that could never usefully be spent.
   *
   * @throws UserNotFoundException when the access token outlived its subject.
   */
  async resendVerification(userId: string): Promise<void> {
    const user = await this.users.getById(userId);

    if (user.emailVerified) {
      this.logger.info(
        { userId },
        'auth.verification_email.skipped_already_verified',
      );
      return;
    }

    await this.dispatchVerificationEmail(user);
  }

  /**
   * Starts password recovery, and tells the caller nothing about the outcome.
   *
   * Resolves the same way for an address that has an account and one that does
   * not, and the two paths are deliberately the same shape: exactly one indexed
   * lookup, with everything expensive — issuing the token, reaching the SMTP
   * server — behind an unawaited call that neither branch waits for. Awaiting
   * the dispatch would make a hit measurably slower than a miss and hand back
   * the answer that the unconditional 204 exists to withhold
   * (docs/04-api-contract.md §3.9).
   *
   * The rate limit for this route is keyed on the submitted address rather than
   * the caller's IP, for the same reason and by the same rule — see
   * `trackByEmail` in `src/config/throttle.constants.ts`.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.users.findByEmail(email);

    if (!user) {
      // No address in the log line. This route is reachable by anyone, so its
      // log is a list of addresses someone was curious about, and writing the
      // ones without accounts would turn the log into the enumeration answer
      // the response refuses to give.
      this.logger.info('auth.password_reset.requested_unknown_email');
      return;
    }

    void this.dispatchPasswordResetEmail(user);
  }

  /**
   * Spends a reset token, replaces the password, and ends every session.
   *
   * Four writes, one transaction, for the reason in
   * docs/03-backend-conventions.md §5.8: a single-use token must be marked used
   * in the same transaction as everything it authorises. Split, a failure part
   * way through would burn the token and leave the old password in place, and
   * the link the user is holding would already be dead.
   *
   * Confirming the address is part of it. Redeeming this token proves control of
   * the mailbox exactly as a verification token does, so leaving `emailVerified`
   * false afterwards would be asking the user to prove something they have just
   * proved. It is two `UPDATE`s against one row rather than one; each service
   * method stays a single intention and neither grows a flag for the other's
   * benefit.
   *
   * Revoking every refresh token is on the assumption that a reset may be a
   * response to compromise (docs/01-architecture.md §4.3). Access tokens already
   * issued survive until they expire — ADR-0001 — so the window is bounded by
   * `JWT_ACCESS_TTL` and not by this call.
   *
   * Returns nothing and issues no session: a reset link is not a credential.
   *
   * @throws InvalidTokenException if the token is unknown, of the wrong type,
   * expired, or already spent — the four are deliberately indistinguishable.
   * @throws UserNotFoundException
   */
  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    // Hashed before the transaction opens rather than inside it. argon2 is
    // deliberately slow — ~57 ms at the configured parameters — and none of that
    // time needs to be spent holding row locks.
    const passwordHash = await this.passwords.hash(newPassword);

    const user = await this.db.transaction(async (tx) => {
      const userId = await this.verificationTokens.redeem(
        rawToken,
        'password_reset',
        tx,
      );

      await this.users.setPassword(userId, passwordHash, tx);
      const confirmed = await this.users.markEmailVerified(userId, tx);
      await this.tokens.revokeAllForUser(userId, tx);

      return confirmed;
    });

    this.logger.info({ userId: user.id }, 'auth.password_reset.succeeded');

    await this.dispatchPasswordChangedEmail(user);
  }

  /**
   * Changes the password of a signed-in user, keeping them signed in here.
   *
   * The current password is checked through `validateCredentials` rather than
   * `PasswordService` directly, so this route inherits the same exception and
   * the same timing equalisation as login for free, and there is one place that
   * decides what a wrong password means.
   *
   * Every other session ends; this one survives. That is the whole difference
   * from a reset — the caller has proved they hold the current password, so
   * there is no reason to believe their own session is the compromised one.
   * Without a refresh cookie there is no session to spare, and every token goes:
   * a bearer-only client that meant to keep something has no way to say which,
   * and revoking too much is the recoverable mistake.
   *
   * @throws InvalidCredentialsException when the current password is wrong.
   * @throws UserNotFoundException
   */
  async changePassword(
    user: RequestUser,
    input: ChangePasswordInput,
    currentRefreshToken?: string,
  ): Promise<void> {
    await this.validateCredentials(user.email, input.currentPassword);

    const passwordHash = await this.passwords.hash(input.newPassword);

    const [updated, revoked] = await this.db.transaction(async (tx) => {
      const written = await this.users.setPassword(user.id, passwordHash, tx);

      const ended = currentRefreshToken
        ? await this.tokens.revokeAllForUserExcept(
            user.id,
            currentRefreshToken,
            tx,
          )
        : await this.tokens.revokeAllForUser(user.id, tx);

      return [written, ended] as const;
    });

    this.logger.info(
      { userId: user.id, revoked },
      'auth.password_change.succeeded',
    );

    await this.dispatchPasswordChangedEmail(updated);
  }

  /**
   * Sends the verification email, swallowing every failure.
   *
   * `MailService.send` never throws, but `VerificationTokenService.issue` writes
   * to the database and can. `register` runs this unawaited, so an escaping
   * rejection would be an unhandled promise rejection rather than a failed
   * request — the catch is what makes "dispatch without awaiting" safe.
   *
   * `resendVerification` awaits it instead, because there its 204 is the answer
   * to "send me another one" and should mean the attempt finished. Awaiting is
   * safe for the same reason: this method resolves whether or not the mail went
   * out, so a mail outage cannot become a failed request either way.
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

  /**
   * Sends the reset email, swallowing every failure.
   *
   * The same shape as `dispatchVerificationEmail` and for the same reason:
   * `forgotPassword` runs this unawaited, `VerificationTokenService.issue`
   * writes to the database and can throw, and an escaping rejection from an
   * unawaited call is an unhandled rejection rather than a failed request.
   *
   * Unlike verification, there is no awaiting caller. Recovery has exactly one
   * entry point, and it must not wait: the time this takes is the difference
   * between an address that has an account and one that does not.
   */
  private async dispatchPasswordResetEmail(user: User): Promise<void> {
    try {
      const config = loadConfiguration();
      const token = await this.verificationTokens.issue(
        user.id,
        'password_reset',
      );

      // Targets a frontend route, which then calls the API — the same shape as
      // the verification link, for the same reason (docs/plans/01, stage 6).
      const resetUrl = `${config.app.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;

      await this.mail.send(
        user.email,
        passwordResetTemplate({
          displayName: user.displayName,
          resetUrl,
          expiresInMinutes: config.tokens.passwordResetTtlMinutes,
        }),
      );
    } catch (error) {
      this.logger.error(
        { err: error, userId: user.id },
        'auth.password_reset_email.dispatch_failed',
      );
    }
  }

  /**
   * Sends the "your password was changed" confirmation, after a reset and after
   * a change alike.
   *
   * No `try/catch`, unlike the two dispatchers above, and the difference is not
   * an oversight: this one issues no token and writes nothing, so the only thing
   * in it that could fail is `MailService.send`, which never throws. Both
   * callers await it, and both have already committed — the notification is the
   * last step, and a mail outage must not undo a password the user has been told
   * is set.
   */
  private async dispatchPasswordChangedEmail(user: User): Promise<void> {
    await this.mail.send(
      user.email,
      passwordChangedTemplate({
        displayName: user.displayName,
        changedAt: new Date(),
      }),
    );
  }
}
