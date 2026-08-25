import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';

import { CurrentUser, type RequestUser } from '../../common';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import { toBookingResponse } from './booking.mapper';
import { BookingsService } from './bookings.service';
import {
  BookingIdParamDto,
  BookingListResponseDto,
  BookingResponseDto,
  type BookingListResponse,
  type BookingResponse,
} from './dto';

/**
 * The traveller's own record of what was reserved.
 *
 * **There is no `POST`, and its absence is the point.** A booking takes exactly
 * one path into existence: the agent proposes `create_booking`, the traveller
 * approves it, and only then is a row written. That is the same decision
 * `POST /trips` was given a UI-less existence for (CLAUDE.md §4.8.70) and it is
 * what makes the approval gate mean something — a second, ungated door would
 * make the first one decoration.
 *
 * `DELETE` is a **status change**, not a removal. A traveller's record of what
 * happened is not silently rewritten.
 */
@ApiTags('bookings')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
@ApiNotFoundResponse({ description: 'NOT_FOUND' })
// No `@Throttle` override, which is not the same as no limit: the catch-all
// still applies, so 429 is reachable and the document has to say so
// (docs/04-api-contract.md §3.1).
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @ZodSerializerDto(BookingListResponseDto)
  @ApiOperation({
    summary: "List the caller's bookings",
    description:
      'Newest first, scoped to the identity in the access token — there is no ' +
      'filter parameter and no way to ask for anyone else’s (CLAUDE.md hard ' +
      'rule 4). A row carries the option’s name, kind and neighbourhood but not ' +
      'the whole snapshot; read one booking for that. **A hold that has run out ' +
      'is reported as `expired` here rather than omitted**, and reading this ' +
      'list is itself what settles it: expiry is evaluated on read, never by a ' +
      'timer, so the status a row shows is the status it now has in the ' +
      'database.',
  })
  @ApiOkResponse({ type: BookingListResponseDto })
  async list(@CurrentUser() user: RequestUser): Promise<BookingListResponse> {
    return { bookings: await this.bookings.list(user.id, new Date()) };
  }

  @Get(':id')
  @ZodSerializerDto(BookingResponseDto)
  @ApiOperation({
    summary: 'Read one booking',
    description:
      'Carries `option` — the place exactly as it was when it was reserved, ' +
      'read from the snapshot stored on the row rather than looked up in the ' +
      'catalogue. That is deliberate: the catalogue is seeded and can be ' +
      're-rolled or replaced, and a booking must still say what was booked.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: BookingResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  async get(
    @CurrentUser() user: RequestUser,
    @Param() params: BookingIdParamDto,
  ): Promise<BookingResponse> {
    return toBookingResponse(
      await this.bookings.get(user.id, params.id, new Date()),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Cancel a booking',
    description:
      'Moves the booking to `cancelled`. **Not a deletion** — the row stays, so ' +
      'the traveller keeps a record of what happened rather than having it ' +
      'quietly rewritten. Idempotent: cancelling something already cancelled or ' +
      'already expired answers 204 and changes nothing, because the outcome the ' +
      'caller asked for already holds.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Cancelled' })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  async cancel(
    @CurrentUser() user: RequestUser,
    @Param() params: BookingIdParamDto,
  ): Promise<void> {
    await this.bookings.cancel(user.id, params.id, new Date());
  }
}
