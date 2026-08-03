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

import { CurrentUser, Public } from '../../common';
import {
  THROTTLE_LOGIN,
  THROTTLE_LOGOUT,
  THROTTLE_LOGOUT_ALL,
  THROTTLE_REFRESH,
  THROTTLE_REGISTER,
} from '../../config';
import { ACCESS_TOKEN_SECURITY, REFRESH_COOKIE_SECURITY } from '../../swagger';
import { AuthService } from './auth.service';
import { ClientContext, RefreshToken } from './decorators';
import {
  AuthSessionDto,
  AuthTokensDto,
  LoginRequestDto,
  RegisterRequestDto,
  toAuthSession,
  toAuthTokens,
  type AuthSession,
  type AuthTokens,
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
}
