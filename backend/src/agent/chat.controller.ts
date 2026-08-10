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
import { withFixedRefusal } from './guardrails';
import { createAgentRequestContext } from './request-context';

/** Carries the thread of a newly started conversation back to the client. */
export const THREAD_ID_HEADER = 'X-Thread-Id';

@ApiTags('agent')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED' })
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
@Controller('agent')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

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

    const { threadId, output } = await this.chat.run(
      createAgentRequestContext(user),
      dto.message,
      dto.threadId,
      abort.signal,
    );

    // Must precede the pipe: pipeUIMessageStreamToResponse calls writeHead
    // itself, and a header set afterwards would throw.
    response.setHeader(THREAD_ID_HEADER, threadId);

    // `version: 'v6'` is not optional. toAISdkStream defaults to the v5 chunk
    // shape while this project pins `ai@6`, and the mismatch does not throw —
    // parts just go missing in the client (docs/02-tech-stack.md §5).
    //
    // `withFixedRefusal` is what makes a turn the scope guardrail aborted
    // readable. An abort produces a stream carrying a `data-tripwire` part and
    // no text at all, so without this the client renders an empty assistant
    // message; the wrapper writes the pre-written redirect the processor chose.
    // It is a pass-through for every other turn.
    await pipeUIMessageStreamToResponse({
      response,
      stream: withFixedRefusal(
        toAISdkStream(output, { from: 'agent', version: 'v6' }),
      ),
    });
  }
}
