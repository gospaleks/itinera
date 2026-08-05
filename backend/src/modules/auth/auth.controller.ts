import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ZodSerializerDto } from 'nestjs-zod';

import { CurrentUser, Public, type RequestUser } from '../../common';
import {
  THROTTLE_CHANGE_PASSWORD,
  THROTTLE_FORGOT_PASSWORD,
  THROTTLE_LOGIN,
  THROTTLE_LOGOUT,
  THROTTLE_LOGOUT_ALL,
  THROTTLE_REFRESH,
  THROTTLE_REGISTER,
  THROTTLE_RESEND_VERIFICATION,
  THROTTLE_RESET_PASSWORD,
  THROTTLE_VERIFY_EMAIL,
} from '../../config';
import { ACCESS_TOKEN_SECURITY, REFRESH_COOKIE_SECURITY } from '../../swagger';
import { AuthService } from './auth.service';
import { ClientContext, RefreshToken } from './decorators';
import {
  AuthSessionDto,
  AuthTokensDto,
  ChangePasswordRequestDto,
  ForgotPasswordRequestDto,
  LoginRequestDto,
  RegisterRequestDto,
  ResetPasswordRequestDto,
  VerifyEmailRequestDto,
  VerifyEmailResponseDto,
  toAuthSession,
  toAuthTokens,
  toVerifyEmailResponse,
  type AuthSession,
  type AuthTokens,
  type VerifyEmailResponse,
} from './dto';
import { JwtRefreshGuard } from './guards';
import { clearRefreshCookie, setRefreshCookie } from './refresh-cookie';
import type { TokenContext } from './token.service';

@ApiTags('auth')
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @Public()
  @Throttle({ default: THROTTLE_REGISTER })
  @HttpCode(HttpStatus.CREATED)
  @ZodSerializerDto(AuthSessionDto)
  @ApiOperation({
    summary: 'Create an account and sign in',
    description:
      'Creates the user and an empty travel profile in one transaction, then ' +
      'returns an access token and sets the rotating refresh token as an ' +
      'httpOnly cookie scoped to /api/v1/auth. A verification email is sent, ' +
      'but verification is optional and no endpoint is gated on it — a mail ' +
      'failure does not fail registration.',
  })
  @ApiCreatedResponse({ type: AuthSessionDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiConflictResponse({ description: 'EMAIL_ALREADY_REGISTERED' })
  async register(
    @Body() dto: RegisterRequestDto,
    @ClientContext() context: TokenContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSession> {
    const session = await this.auth.register(dto, context);
    setRefreshCookie(response, session.refreshToken, session.refreshExpiresAt);

    return toAuthSession(session, session.user);
  }

  @Post('login')
  @Public()
  @Throttle({ default: THROTTLE_LOGIN })
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(AuthSessionDto)
  @ApiOperation({
    summary: 'Authenticate with email and password',
    description:
      'Returns a short-lived access token in the body and sets a rotating ' +
      'refresh token as an httpOnly cookie scoped to /api/v1/auth. A wrong ' +
      'email and a wrong password are deliberately indistinguishable, in the ' +
      'response and in its timing. Updates lastLoginAt.',
  })
  @ApiOkResponse({ type: AuthSessionDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiUnauthorizedResponse({ description: 'INVALID_CREDENTIALS' })
  async login(
    @Body() dto: LoginRequestDto,
    @ClientContext() context: TokenContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSession> {
    const subject = await this.auth.validateCredentials(
      dto.email,
      dto.password,
    );
    const session = await this.auth.login(subject, context);

    setRefreshCookie(response, session.refreshToken, session.refreshExpiresAt);

    return toAuthSession(session, session.user);
  }

  @Post('refresh')
  @Public()
  @UseGuards(JwtRefreshGuard)
  @Throttle({ default: THROTTLE_REFRESH })
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(AuthTokensDto)
  @ApiCookieAuth(REFRESH_COOKIE_SECURITY)
  @ApiOperation({
    summary: 'Rotate the refresh token',
    description:
      'Takes no body. Reads the refresh cookie, invalidates it, and issues a ' +
      'replacement pair. Rotation is unconditional — the presented token is ' +
      'dead when this returns, whether or not the response reaches the client. ' +
      'Presenting an already-rotated token is read as theft and ends every ' +
      'session in that family.',
  })
  @ApiOkResponse({ type: AuthTokensDto })
  @ApiUnauthorizedResponse({ description: 'INVALID_REFRESH_TOKEN' })
  async refresh(
    @RefreshToken() token: string | undefined,
    @ClientContext() context: TokenContext,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthTokens> {
    const tokens = await this.auth.refresh(token, context);
    setRefreshCookie(response, tokens.refreshToken, tokens.refreshExpiresAt);

    return toAuthTokens(tokens);
  }

  @Post('logout')
  // Public on purpose: no guard may 401 here. Logout is idempotent, so a
  // missing, expired or forged cookie still answers 204
  // (docs/04-api-contract.md §3.5).
  @Public()
  @Throttle({ default: THROTTLE_LOGOUT })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth(REFRESH_COOKIE_SECURITY)
  @ApiOperation({
    summary: 'Revoke the current refresh token',
    description:
      'Takes no body. Revokes the presented refresh token and clears the ' +
      'cookie. Idempotent: a missing or invalid cookie also returns 204.',
  })
  @ApiNoContentResponse()
  async logout(
    @RefreshToken() token: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(token);
    clearRefreshCookie(response);
  }

  @Post('logout-all')
  @Throttle({ default: THROTTLE_LOGOUT_ALL })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth(ACCESS_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'Revoke every session',
    description:
      'Revokes every refresh token for the authenticated user and clears the ' +
      'cookie on this device. Access tokens already issued remain valid until ' +
      'they expire — see docs/adr/0001.',
  })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
  async logoutAll(
    @CurrentUser('id') userId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(userId);
    clearRefreshCookie(response);
  }

  @Post('verify-email')
  // Public because the caller arrives from an emailed link and may not be signed
  // in — possibly on a different device from the one that registered.
  @Public()
  @Throttle({ default: THROTTLE_VERIFY_EMAIL })
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VerifyEmailResponseDto)
  @ApiOperation({
    summary: 'Redeem an email verification token',
    description:
      'Marks the address confirmed. The token is single use and expires after ' +
      'EMAIL_VERIFICATION_TTL_HOURS; unknown, expired, wrong-type and already ' +
      'spent are one indistinguishable INVALID_TOKEN. Redemption and the flag ' +
      'write are one transaction. No session is issued and no cookie is set — ' +
      'a verification link cannot be turned into a sign-in.',
  })
  @ApiOkResponse({ type: VerifyEmailResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED, INVALID_TOKEN' })
  async verifyEmail(
    @Body() dto: VerifyEmailRequestDto,
  ): Promise<VerifyEmailResponse> {
    return toVerifyEmailResponse(await this.auth.verifyEmail(dto.token));
  }

  @Post('resend-verification')
  @Throttle({ default: THROTTLE_RESEND_VERIFICATION })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth(ACCESS_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'Send a fresh verification email',
    description:
      'Takes no body. Issues a new verification token, which retires any ' +
      'outstanding one, and sends the link to the signed-in user. Answers 204 ' +
      'when the address is already verified as well, in which case nothing is ' +
      'issued and nothing is sent.',
  })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
  async resendVerification(@CurrentUser('id') userId: string): Promise<void> {
    await this.auth.resendVerification(userId);
  }

  @Post('forgot-password')
  @Public()
  // The only limit in the contract keyed on the request body rather than the
  // caller — see `trackByEmail` in src/config/throttle.constants.ts.
  @Throttle({ default: THROTTLE_FORGOT_PASSWORD })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Start password recovery',
    description:
      'Emails a single-use reset link valid for PASSWORD_RESET_TTL_MINUTES, ' +
      'retiring any outstanding one. Answers 204 whether or not the address ' +
      'belongs to an account, and takes comparable time either way — the ' +
      'response is not a way to find out who has registered. Rate limited per ' +
      'submitted address rather than per client.',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  async forgotPassword(@Body() dto: ForgotPasswordRequestDto): Promise<void> {
    await this.auth.forgotPassword(dto.email);
  }

  @Post('reset-password')
  // Public because the caller arrives from an emailed link with no session —
  // that is the whole point of recovery.
  @Public()
  @Throttle({ default: THROTTLE_RESET_PASSWORD })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Complete password recovery',
    description:
      'Redeems the token, writes the new password, confirms the email address ' +
      'and revokes every refresh token, all in one transaction. The token is ' +
      'single use; unknown, expired, wrong-type and already spent are one ' +
      'indistinguishable INVALID_TOKEN. Returns no tokens and sets no cookie, ' +
      'so a reset link cannot be turned into a session — the user signs in ' +
      'again. Sends a confirmation email.',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED, INVALID_TOKEN' })
  async resetPassword(
    @Body() dto: ResetPasswordRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.resetPassword(dto.token, dto.newPassword);

    // Clears rather than sets. Every refresh token for this user was just
    // revoked, so a cookie left on this device is known dead — the same
    // situation logout-all leaves behind, handled the same way.
    clearRefreshCookie(response);
  }

  @Post('change-password')
  @Throttle({ default: THROTTLE_CHANGE_PASSWORD })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth(ACCESS_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'Change the password of the signed-in user',
    description:
      'Verifies the current password, writes the new one, and signs every ' +
      'other device out while this session continues — the refresh cookie ' +
      'presented here is the one spared, and it is left untouched. A wrong ' +
      'current password answers INVALID_CREDENTIALS, exactly as login does. ' +
      'Sends a confirmation email.',
  })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiUnauthorizedResponse({
    description: 'UNAUTHENTICATED, INVALID_CREDENTIALS',
  })
  async changePassword(
    @Body() dto: ChangePasswordRequestDto,
    @CurrentUser() user: RequestUser,
    @RefreshToken() token: string | undefined,
  ): Promise<void> {
    await this.auth.changePassword(user, dto, token);
  }
}
