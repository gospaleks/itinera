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
  UpdateUserRequestDto,
  UserResponseDto,
  toUserResponse,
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
}
