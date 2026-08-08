import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';

import { CurrentUser } from '../../common';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import {
  PreferencesResponseDto,
  UpdatePreferencesRequestDto,
  UpdateUserRequestDto,
  UserResponseDto,
  toUserResponse,
  type PreferencesResponse,
  type UserResponse,
} from './dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
@ApiNotFoundResponse({ description: 'NOT_FOUND' })
// These routes declare no `@Throttle` override, but "no override" is not "no
// limit": the catch-all throttler still applies, so 429 is reachable here and
// the document has to say so (docs/04-api-contract.md §3.1, §4).
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('me')
  @ZodSerializerDto(UserResponseDto)
  @ApiOperation({
    summary: 'The authenticated user',
    description:
      'Reads the identity from the verified access token. Answers 404 when the ' +
      'token outlived the account it names — an access token is stateless, so a ' +
      'subject deleted mid-window still presents a valid signature.',
  })
  @ApiOkResponse({ type: UserResponseDto })
  async me(@CurrentUser('id') userId: string): Promise<UserResponse> {
    return toUserResponse(await this.users.getById(userId));
  }

  @Patch('me')
  @ZodSerializerDto(UserResponseDto)
  @ApiOperation({
    summary: 'Update the authenticated user',
    description:
      'Patches the display name and avatar. The email cannot be changed in ' +
      'phase 1. At least one field must be supplied.',
  })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  async updateMe(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateUserRequestDto,
  ): Promise<UserResponse> {
    return toUserResponse(await this.users.updateProfile(userId, dto));
  }

  @Get('me/preferences')
  @ZodSerializerDto(PreferencesResponseDto)
  @ApiOperation({
    summary: 'The travel profile the agent plans against',
    description:
      'Every field is always present: a preference the user has not set reads ' +
      'as null, and an unset list as an empty array. A freshly registered ' +
      'account therefore answers the empty document rather than 404.',
  })
  @ApiOkResponse({ type: PreferencesResponseDto })
  async preferences(
    @CurrentUser('id') userId: string,
  ): Promise<PreferencesResponse> {
    return this.users.getPreferences(userId);
  }

  @Patch('me/preferences')
  @ZodSerializerDto(PreferencesResponseDto)
  @ApiOperation({
    summary: 'Update the travel profile',
    description:
      'Merges the patch into the stored profile: an omitted field keeps its ' +
      'stored answer, null clears a single-value field, and an empty array ' +
      'clears a list. The schema is closed, so an unknown field is rejected ' +
      'rather than ignored, and schemaVersion is written by the server and ' +
      'cannot be supplied. At least one field must be sent.',
  })
  @ApiOkResponse({ type: PreferencesResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  async updatePreferences(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdatePreferencesRequestDto,
  ): Promise<PreferencesResponse> {
    return this.users.updatePreferences(userId, dto);
  }
}
