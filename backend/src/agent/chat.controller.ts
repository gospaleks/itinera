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
      'An AI SDK UI message stream. `X-Thread-Id` names the conversation.',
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

    const { threadId, output } = await this.chat.run(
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

    // Must precede the pipe: pipeUIMessageStreamToResponse calls writeHead
    // itself, and a header set afterwards would throw.
    response.setHeader(THREAD_ID_HEADER, threadId);

    await pipeUIMessageStreamToResponse({ response, stream });

    // Deliberately unawaited: the reply is already delivered, and a title is a
    // nicety that must not hold the request open. `ensureTitle` catches
    // everything internally, which is what keeps an unawaited call from
    // becoming an unhandled rejection (CLAUDE.md §4.2.3).
    //
    // Skipped for a refused turn: the guardrail aborted before anything was
    // persisted, so there is no conversation to name — and naming it would put
    // the user's off-topic message in the sidebar.
    if (!output.tripwire) {
      void this.titles.ensureTitle(context, threadId, dto.message);
    }
  }
}
