import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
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

import { CurrentUser } from '../../common';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import {
  CreateTripRequestDto,
  TripListResponseDto,
  TripResponseDto,
  UpdateTripRequestDto,
  toTripResponse,
  type TripListResponse,
  type TripResponse,
} from './dto';
import { TRIP_LIST_LIMIT_HTTP, TripsService } from './trips.service';

@ApiTags('trips')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
@ApiNotFoundResponse({ description: 'NOT_FOUND' })
// No `@Throttle` override on any route here, which is not the same as no limit:
// the catch-all throttler still applies, so 429 is reachable and the document
// has to say so (docs/04-api-contract.md §3.1).
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ZodSerializerDto(TripResponseDto)
  @ApiOperation({
    summary: 'Save a trip',
    description:
      'Stores an itinerary against the authenticated user. The document is ' +
      'validated against the closed itinerary schema, so an unknown field is ' +
      'rejected rather than stored. A new trip is always a draft — status is ' +
      'not accepted here, and moves through PATCH afterwards. This is the ' +
      'client-side twin of the agent’s save_trip tool: both accept exactly the ' +
      'same document, but only the tool passes through the approval gate.',
  })
  @ApiCreatedResponse({ type: TripResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  async create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateTripRequestDto,
  ): Promise<TripResponse> {
    const trip = await this.trips.create(userId, dto);

    return toTripResponse(trip, dto.itinerary);
  }

  @Get()
  @ZodSerializerDto(TripListResponseDto)
  @ApiOperation({
    summary: 'The authenticated user’s trips',
    description:
      'Newest first, and without the itinerary bodies — destination, dates and ' +
      'day count are derived from each stored document so a list of trips does ' +
      'not ship every plan in full. Unpaginated: the list is bounded at 100.',
  })
  @ApiOkResponse({ type: TripListResponseDto })
  async list(@CurrentUser('id') userId: string): Promise<TripListResponse> {
    return { trips: await this.trips.list(userId, TRIP_LIST_LIMIT_HTTP) };
  }

  @Get(':id')
  @ZodSerializerDto(TripResponseDto)
  @ApiOperation({
    summary: 'One trip, itinerary included',
    description:
      'Answers 403 when the trip belongs to another user and 404 when there is ' +
      'no such trip — the same distinction /agent/threads/{id} makes.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TripResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  async get(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TripResponse> {
    const { trip, itinerary } = await this.trips.get(userId, id);

    return toTripResponse(trip, itinerary);
  }

  @Patch(':id')
  @ZodSerializerDto(TripResponseDto)
  @ApiOperation({
    summary: 'Rename a trip, or move its status',
    description:
      'The itinerary itself is deliberately not patchable: the only way the ' +
      'plan inside a trip changes is the agent proposing a new one and the ' +
      'user approving it through POST /agent/chat/approval. A patch that could ' +
      'rewrite it would be a second door into the same document that skips the ' +
      'approval gate. At least one field must be supplied.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TripResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  async update(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTripRequestDto,
  ): Promise<TripResponse> {
    const { trip, itinerary } = await this.trips.update(userId, id, dto);

    return toTripResponse(trip, itinerary);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a trip',
    description:
      'Permanent. Deleting an unknown trip answers 404 rather than succeeding ' +
      'silently, because the caller asked about a specific plan and a silent ' +
      '204 would let a client believe it removed one that was never there.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  async remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.trips.remove(userId, id);
  }
}
