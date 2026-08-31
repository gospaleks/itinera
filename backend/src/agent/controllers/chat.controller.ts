import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { CurrentUser, type RequestUser } from '../../common';
import { THROTTLE_CHAT } from '../../config';
import { ACCESS_TOKEN_SECURITY } from '../../swagger';
import { ApprovalsService } from '../services/approvals.service';
import { ChatService } from '../services/chat.service';
import {
  ChatApprovalRequestDto,
  ChatRequestDto,
  ChatResumeRequestDto,
} from '../dto';
import { createAgentRequestContext } from '../request-context';
import { SelectionsService } from '../services/selections.service';
import { prepareAgentStream, sendAgentStream } from '../stream-response';
import { ThreadsService } from '../services/threads.service';
import { TitlesService } from '../services/titles.service';

export { THREAD_ID_HEADER } from '../stream-response';

@ApiTags('agent')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('agent')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly threads: ThreadsService,
    private readonly titles: TitlesService,
    private readonly approvals: ApprovalsService,
    private readonly selections: SelectionsService,
  ) {}

  @Post('chat')
  @Throttle({ default: THROTTLE_CHAT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a message to the travel agent and stream the reply',
    description:
      'Streams in the AI SDK UI message format (`text/event-stream`), so an ' +
      '`@ai-sdk/react` client consumes it directly. Omit `threadId` to start a ' +
      'conversation: the server creates the thread and returns its id in the ' +
      '`X-Thread-Id` header. Supplying a thread belonging to another user is ' +
      '403 — the identity comes from the access token and never from the body ' +
      '(CLAUDE.md hard rule 4). Disconnecting aborts generation.',
  })
  @ApiOkResponse({
    description:
      'An AI SDK UI message stream. `X-Thread-Id` names the conversation — ' +
      'absent on the one turn that both started a conversation and was refused ' +
      'as out of scope, because the thread created for it is withdrawn again. ' +
      'Treat the header as present when the turn produced a conversation, and ' +
      'send no `threadId` on the next message when it is missing. A turn may ' +
      'also end in a `tool-approval-request` part instead of a reply, when the ' +
      'agent wants to change the saved travel profile; answer it with ' +
      'POST /agent/chat/approval, which streams the continuation.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  @ApiServiceUnavailableResponse({
    description:
      'MODEL_UNAVAILABLE — the language-model provider refused or failed the ' +
      'turn, usually its own quota. Distinct from RATE_LIMITED, which is this ' +
      "server's own limit. Only reported when the failure happened before the " +
      'stream began; after that it arrives as an `error` part in the stream.',
  })
  async chatStream(
    @CurrentUser() user: RequestUser,
    @Body() dto: ChatRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // Client disconnect must stop generation, or an abandoned tab keeps
    // spending model quota. Mastra forwards this signal into the model call.
    const abort = new AbortController();
    request.on('close', () => {
      if (!response.writableFinished) {
        abort.abort();
      }
    });

    const context = createAgentRequestContext(user);

    const { threadId, created, output, cutShort } = await this.chat.run(
      context,
      dto.message,
      dto.threadId,
      abort.signal,
    );

    // Peeked here rather than inside the send, because the decision between the
    // two is this route's alone. It throws a 503 envelope if the provider failed
    // the turn before producing anything.
    const stream = await prepareAgentStream(output, cutShort);

    // The guardrail's verdict is knowable at this point, and that is what makes
    // the rest of this method possible. `output.tripwire` is set synchronously
    // as the tripwire chunk passes through Mastra's own stream transform, which
    // sits upstream of `toAISdkStream` and therefore upstream of the peek — and
    // the peek has just read the first chunk that decides the turn, which on a
    // refused one is derived from exactly that tripwire. Read it before the peek
    // and it is still `undefined`.
    const refused = output.tripwire !== undefined;

    // A conversation this request invented, for a turn that was then refused,
    // is a conversation that never happened: nothing was persisted, so it would
    // sit in the sidebar empty and untitled, indistinguishable from a real one
    // the user started (CLAUDE.md §4.5.53). It is withdrawn below.
    const withdrawn = refused && created;

    await sendAgentStream({
      stream,
      response,
      // Withheld for a withdrawn thread, and this is the reason the two
      // decisions are one variable rather than two conditions: announcing an id
      // that is about to be deleted would hand the client a thread whose next
      // message answers 404. A refusal inside an *existing* conversation still
      // reports it — that thread is the user's and is not going anywhere.
      threadId: withdrawn ? undefined : threadId,
    });

    // Both of the calls below are deliberately unawaited: the reply is already
    // delivered, and neither a title nor a cleanup may hold the request open.
    // Each catches everything internally, which is what keeps an unawaited call
    // from becoming an unhandled rejection (CLAUDE.md §4.2.3).
    if (withdrawn) {
      void this.threads.discardEmpty(context, threadId);
    } else if (!refused) {
      // Skipped for a refusal in an existing thread too: the guardrail aborted
      // before anything was persisted, so there is nothing to name — and naming
      // it would put the user's off-topic message in the sidebar.
      void this.titles.ensureTitle(context, threadId, dto.message);
    }
  }

  @Post('chat/approval')
  @Throttle({ default: THROTTLE_CHAT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve or decline a tool call the agent is waiting on',
    description:
      'Answers the approval a chat turn suspended on and streams the ' +
      'continuation in the same AI SDK UI message format, so a client appends ' +
      'it to the assistant message it was already rendering. The run is found ' +
      'from the thread and the caller — there is no `runId` field, and answering ' +
      "another user's approval is therefore not expressible rather than merely " +
      'rejected. Because the lookup reads stored run snapshots rather than ' +
      'process memory, an approval survives a restart and can be answered by a ' +
      'different instance. Declining tells the model the call was not approved ' +
      'and lets it continue; nothing is written either way until this is ' +
      'answered with `approved: true`.',
  })
  @ApiOkResponse({
    description:
      'An AI SDK UI message stream carrying the rest of the turn. ' +
      '`X-Thread-Id` names the conversation, always — the thread already ' +
      'existed and is never withdrawn here.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({
    description:
      'NOT_FOUND — the thread does not exist, or nothing in it is waiting for ' +
      'an approval (never raised, already answered, or the run has finished ' +
      'and its snapshot was deleted).',
  })
  @ApiServiceUnavailableResponse({
    description:
      'MODEL_UNAVAILABLE — the language-model provider refused or failed the ' +
      'resumed turn before producing anything.',
  })
  async chatApproval(
    @CurrentUser() user: RequestUser,
    @Body() dto: ChatApprovalRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // The same reason the chat route wires this: an abandoned tab must stop
    // spending model quota, and a resumed turn is a real model call.
    const abort = new AbortController();
    request.on('close', () => {
      if (!response.writableFinished) {
        abort.abort();
      }
    });

    const context = createAgentRequestContext(user);

    const { output, cutShort } = await this.approvals.resolve(
      context,
      dto.threadId,
      dto.approved,
      dto.toolCallId,
      abort.signal,
    );

    const stream = await prepareAgentStream(output, cutShort);

    // Unconditional, unlike the chat route's. This thread was proven to exist
    // and to belong to the caller before the run was even looked up, and a
    // resumed turn runs no input processors — `createPrepareMemoryStep` guards
    // them with `if (!isResume)` — so it cannot be refused and cannot be
    // withdrawn.
    await sendAgentStream({ stream, response, threadId: dto.threadId });

    // No `ensureTitle` here, and its absence is deliberate rather than an
    // oversight: the turn that suspended already fired it with the user's
    // message, which is the text a title should come from. Firing it again
    // would be a second lite-model call for a thread that is already named.
  }

  @Post('chat/resume')
  @Throttle({ default: THROTTLE_CHAT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Answer a tool that is waiting for the traveller to choose',
    description:
      'Continues a turn that paused to offer a set of options — a stay search ' +
      'shows what it found and waits — and streams the rest of it in the same ' +
      'AI SDK UI message format, so a client appends it to the assistant ' +
      'message it was already rendering. **This is not the approval route.** An ' +
      'approval asks whether a change may be committed and is answered with a ' +
      'boolean at POST /agent/chat/approval; a selection asks which of several ' +
      'options the traveller wants, and is answered here with the tool’s own ' +
      '`resumeData`. Sending one to the other is 400. Like the approval route, ' +
      'the run is found from the thread and the caller, so there is no `runId` ' +
      "field and answering another user's selection is not expressible. The " +
      'chosen option is checked against the options the run actually offered, ' +
      'read from its stored snapshot rather than from the request.',
  })
  @ApiOkResponse({
    description:
      'An AI SDK UI message stream carrying the rest of the turn. ' +
      '`X-Thread-Id` names the conversation, always — the thread already ' +
      'existed and is never withdrawn here.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiBadRequestResponse({
    description:
      'VALIDATION_FAILED — the body is malformed, the pending call wants an ' +
      'approval rather than a selection, `resumeData` does not fit the paused ' +
      'tool, or the chosen option was never among the ones offered.',
  })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiNotFoundResponse({
    description:
      'NOT_FOUND — the thread does not exist, or nothing in it is waiting for ' +
      'a selection (never raised, already answered, or the run has finished ' +
      'and its snapshot was deleted).',
  })
  @ApiServiceUnavailableResponse({
    description:
      'MODEL_UNAVAILABLE — the language-model provider refused or failed the ' +
      'resumed turn before producing anything.',
  })
  async chatResume(
    @CurrentUser() user: RequestUser,
    @Body() dto: ChatResumeRequestDto,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    // The same reason both routes above wire this: an abandoned tab must stop
    // spending model quota, and a resumed turn is a real model call.
    const abort = new AbortController();
    request.on('close', () => {
      if (!response.writableFinished) {
        abort.abort();
      }
    });

    const context = createAgentRequestContext(user);

    const { output, cutShort } = await this.selections.resume(
      context,
      dto.threadId,
      dto.toolCallId,
      dto.resumeData,
      abort.signal,
    );

    const stream = await prepareAgentStream(output, cutShort);

    // Unconditional, for the reason the approval route's is: this thread was
    // proven to exist and to belong to the caller before the run was looked up,
    // and a resumed turn runs no input processors — `createPrepareMemoryStep`
    // guards them with `if (!isResume)` — so it cannot be refused and cannot be
    // withdrawn.
    await sendAgentStream({ stream, response, threadId: dto.threadId });

    // No `ensureTitle`, for the reason given on the approval route: the turn
    // that suspended already named this thread from the user's own message.
  }
}
