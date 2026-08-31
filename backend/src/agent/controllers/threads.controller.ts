import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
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
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ZodSerializerDto } from 'nestjs-zod';

import { CurrentUser, type RequestUser } from '../../common';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import {
  CreateThreadRequestDto,
  PendingApprovalResponseDto,
  PendingSelectionResponseDto,
  RenameThreadRequestDto,
  ThreadIdParamDto,
  ThreadListResponseDto,
  ThreadMessagesQueryDto,
  ThreadMessagesResponseDto,
  ThreadResponseDto,
  toThreadListResponse,
  toThreadMessagesResponse,
  toThreadResponse,
  type PendingApprovalResponse,
  type PendingSelectionResponse,
  type ThreadListResponse,
  type ThreadMessagesResponse,
  type ThreadResponse,
} from '../dto';
import { ApprovalsService } from '../services/approvals.service';
import { createAgentRequestContext } from '../request-context';
import { SelectionsService } from '../services/selections.service';
import { ThreadsService } from '../services/threads.service';

@ApiTags('agent')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
// No `@Throttle` override: thread management is ordinary database work, unlike
// the chat route which fans out into model calls. "No override" is not "no
// limit" though — the catch-all still applies (docs/04-api-contract.md §3.1).
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('agent/threads')
export class ThreadsController {
  constructor(
    private readonly threads: ThreadsService,
    private readonly approvals: ApprovalsService,
    private readonly selections: SelectionsService,
  ) {}

  @Get()
  @ZodSerializerDto(ThreadListResponseDto)
  @ApiOperation({
    summary: "List the caller's conversations",
    description:
      'Most recently active first. Scoped to the identity in the access ' +
      'token, so there is no filter parameter and no way to ask for anyone ' +
      "else's (CLAUDE.md hard rule 4). Unpaginated: a user's conversations do " +
      "not grow the way one conversation's messages do. A `title` of null " +
      'means the thread has not been titled yet.',
  })
  @ApiOkResponse({ type: ThreadListResponseDto })
  async list(@CurrentUser() user: RequestUser): Promise<ThreadListResponse> {
    return toThreadListResponse(
      await this.threads.list(createAgentRequestContext(user)),
    );
  }

  @Post()
  @ZodSerializerDto(ThreadResponseDto)
  @ApiOperation({
    summary: 'Start a conversation',
    description:
      'Creates an empty thread owned by the caller. `title` is optional and ' +
      'normally omitted — an untitled thread is titled automatically after ' +
      'its first turn, and supplying one here opts out of that. Sending a ' +
      'message with no `threadId` to `POST /agent/chat` creates a thread too, ' +
      'so this endpoint is only needed to open an empty conversation up front.',
  })
  @ApiCreatedResponse({ type: ThreadResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  async create(
    @CurrentUser() user: RequestUser,
    @Body() dto: CreateThreadRequestDto,
  ): Promise<ThreadResponse> {
    return toThreadResponse(
      await this.threads.create(createAgentRequestContext(user), dto.title),
    );
  }

  @Patch(':id')
  @ZodSerializerDto(ThreadResponseDto)
  @ApiOperation({
    summary: 'Rename a conversation',
    description:
      'A renamed thread is never auto-titled afterwards: generation runs only ' +
      'while the title is empty, so the name the user chose stands.',
  })
  @ApiOkResponse({ type: ThreadResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async rename(
    @CurrentUser() user: RequestUser,
    @Param() params: ThreadIdParamDto,
    @Body() dto: RenameThreadRequestDto,
  ): Promise<ThreadResponse> {
    return toThreadResponse(
      await this.threads.rename(
        createAgentRequestContext(user),
        params.id,
        dto.title,
      ),
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a conversation',
    description:
      'Removes the thread and every message in it, in one transaction. ' +
      'Irreversible: the transcript is not archived anywhere else.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async remove(
    @CurrentUser() user: RequestUser,
    @Param() params: ThreadIdParamDto,
  ): Promise<void> {
    await this.threads.remove(createAgentRequestContext(user), params.id);
  }

  @Get(':id/messages')
  @ZodSerializerDto(ThreadMessagesResponseDto)
  @ApiOperation({
    summary: 'Read a conversation',
    description:
      'Returns one page of messages in the AI SDK UI format — the same shape ' +
      '`POST /agent/chat` streams, so a client renders history and live ' +
      'replies through one type. **Page 0 is the newest page** and higher ' +
      'pages go further back, while messages within a page read ' +
      'chronologically: open a conversation on page 0, then fetch page 1 when ' +
      'the user scrolls up.',
  })
  @ApiOkResponse({ type: ThreadMessagesResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async messages(
    @CurrentUser() user: RequestUser,
    @Param() params: ThreadIdParamDto,
    @Query() query: ThreadMessagesQueryDto,
  ): Promise<ThreadMessagesResponse> {
    return toThreadMessagesResponse(
      await this.threads.history(
        createAgentRequestContext(user),
        params.id,
        query.page,
        query.perPage,
      ),
    );
  }

  @Get(':id/pending-approval')
  @ZodSerializerDto(PendingApprovalResponseDto)
  @ApiOperation({
    summary: 'Read the tool call this conversation is waiting on',
    description:
      'Answers 200 either way: `pending` is null when nothing is waiting, and ' +
      'otherwise carries the tool name and the exact arguments that will run ' +
      'if the call is approved. Those arguments come from the run’s stored ' +
      'snapshot rather than from the client, so a browser that was reloaded — ' +
      'or that reconnected to a different instance after a restart — can ' +
      're-render the confirmation dialog showing the real change at stake. ' +
      'Answer it with POST /agent/chat/approval.',
  })
  @ApiOkResponse({ type: PendingApprovalResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async pendingApproval(
    @CurrentUser() user: RequestUser,
    @Param() params: ThreadIdParamDto,
  ): Promise<PendingApprovalResponse> {
    const pending = await this.approvals.findPending(
      createAgentRequestContext(user),
      params.id,
    );

    return {
      pending: pending && {
        toolCallId: pending.toolCallId,
        toolName: pending.toolName,
        args: pending.args,
        suspendedAt: pending.suspendedAt.toISOString(),
      },
    };
  }

  @Get(':id/pending-selection')
  @ZodSerializerDto(PendingSelectionResponseDto)
  @ApiOperation({
    summary: 'Read the options this conversation is waiting for a choice on',
    description:
      'The twin of pending-approval, and answers 200 either way for the same ' +
      'reason: `pending` is null when nothing is waiting. Otherwise it carries ' +
      'the paused tool’s own `suspendPayload` — the options, what was searched ' +
      'for, and a sentence to show above them — out of the run’s stored ' +
      'snapshot. **A reloaded page has no other source.** The options are ' +
      'streamed live as a `data-tool-call-suspended` part, and no `data-*` part ' +
      'survives a history read, while the tool call itself stays frozen at ' +
      '`input-available` because nothing mutates it. So a browser that was ' +
      'refreshed mid-choice would otherwise show a call that never finishes. ' +
      'Answer it with POST /agent/chat/resume.',
  })
  @ApiOkResponse({ type: PendingSelectionResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async pendingSelection(
    @CurrentUser() user: RequestUser,
    @Param() params: ThreadIdParamDto,
  ): Promise<PendingSelectionResponse> {
    const pending = await this.selections.findPending(
      createAgentRequestContext(user),
      params.id,
    );

    return {
      pending: pending && {
        toolCallId: pending.toolCallId,
        toolName: pending.toolName,
        suspendPayload: pending.suspendPayload,
        suspendedAt: pending.suspendedAt.toISOString(),
      },
    };
  }
}
