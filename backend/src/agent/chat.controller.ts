import { toAISdkStream } from '@mastra/ai-sdk';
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
import { pipeUIMessageStreamToResponse } from 'ai';
import type { Request, Response } from 'express';

import { CurrentUser, type RequestUser } from '../common';
import { THROTTLE_CHAT } from '../config';
import { ACCESS_TOKEN_SECURITY } from '../swagger';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto';
import { ModelUnavailableException } from './exceptions';
import { withFixedRefusal } from './guardrails';
import { peekUpstreamFailure, upstreamStatusOf } from './model-failure';
import { createAgentRequestContext } from './request-context';
import { ThreadsService } from './threads.service';
import { TitlesService } from './titles.service';

/** Carries the thread of a newly started conversation back to the client. */
export const THREAD_ID_HEADER = 'X-Thread-Id';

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
      'send no `threadId` on the next message when it is missing.',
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

    const { threadId, created, output } = await this.chat.run(
      context,
      dto.message,
      dto.threadId,
      abort.signal,
    );

    // `version: 'v6'` is not optional. toAISdkStream defaults to the v5 chunk
    // shape while this project pins `ai@6`, and the mismatch does not throw —
    // parts just go missing in the client (docs/02-tech-stack.md §5).
    //
    // `withFixedRefusal` is what makes a turn the scope guardrail aborted
    // readable. An abort produces a stream carrying a `data-tripwire` part and
    // no text at all, so without this the client renders an empty assistant
    // message; the wrapper writes the pre-written redirect the processor chose.
    // It is a pass-through for every other turn.
    const { failed, stream } = await peekUpstreamFailure(
      withFixedRefusal(toAISdkStream(output, { from: 'agent', version: 'v6' })),
    );

    // Deliberately before `setHeader` and before the pipe, because that is the
    // last moment an error envelope is still possible: once
    // pipeUIMessageStreamToResponse writes the status line, AllExceptionsFilter
    // returns early on `headersSent` and the client gets a truncated stream
    // with no explanation. A provider rejection arrives before any content, so
    // this is where it belongs.
    if (failed) {
      throw new ModelUnavailableException(upstreamStatusOf(output.error));
    }

    // The guardrail's verdict is already known here, and that is what makes the
    // rest of this method possible. `output.tripwire` is set synchronously as
    // the tripwire chunk passes through Mastra's own stream transform, which
    // sits upstream of `toAISdkStream` and therefore upstream of the peek — and
    // the peek has just read the first chunk that decides the turn, which on a
    // refused one is derived from exactly that tripwire.
    const refused = output.tripwire !== undefined;

    // A conversation this request invented, for a turn that was then refused,
    // is a conversation that never happened: nothing was persisted, so it would
    // sit in the sidebar empty and untitled, indistinguishable from a real one
    // the user started (CLAUDE.md §4.5.53). It is withdrawn below.
    const withdrawn = refused && created;

    // Must precede the pipe: pipeUIMessageStreamToResponse calls writeHead
    // itself, and a header set afterwards would throw.
    //
    // Withheld for a withdrawn thread, and this is the reason the two decisions
    // are one variable rather than two conditions: announcing an id that is
    // about to be deleted would hand the client a thread whose next message
    // answers 404. A refusal inside an *existing* conversation still reports it
    // — that thread is the user's and is not going anywhere.
    if (!withdrawn) {
      response.setHeader(THREAD_ID_HEADER, threadId);
    }

    await pipeUIMessageStreamToResponse({ response, stream });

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
}
