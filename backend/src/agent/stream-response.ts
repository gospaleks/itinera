import { toAISdkStream } from '@mastra/ai-sdk';
import type { MastraModelOutput } from '@mastra/core/stream';
import { pipeUIMessageStreamToResponse } from 'ai';
import type { Response } from 'express';

import { withCutShortNotice, type CutShortSignal } from './cut-short-stream';
import { ModelUnavailableException } from './exceptions';
import { withFixedRefusal, type UiMessageStream } from './guardrails';
import { peekUpstreamFailure, upstreamStatusOf } from './model-failure';

/** Carries the thread of a newly started conversation back to the client. */
export const THREAD_ID_HEADER = 'X-Thread-Id';

/**
 * Sending a `MastraModelOutput` to the client as an AI SDK UI message stream.
 *
 * **Extracted because there are now two routes that do this**, and every step is
 * a trap that was paid for once already. `POST /agent/chat` starts a turn;
 * `POST /agent/chat/approval` resumes one that suspended on a tool approval. The
 * bytes on the wire must be indistinguishable — a client reading the second is
 * continuing the assistant message it began rendering from the first — so the
 * sequence lives here rather than in two copies that agree today.
 *
 * **Two functions rather than one, and the seam between them is load-bearing.**
 * The chat route has to read `output.tripwire` to decide whether to announce the
 * thread, and that field is only set once the stream has moved far enough for
 * the tripwire chunk to pass Mastra's own transform — which is what
 * `prepareAgentStream` does. So the peek has to be a separate, awaited step with
 * the decision in between; folding it into the send would make the chat route
 * read a field that is still `undefined`, silently announcing a thread it is
 * about to delete.
 */

/**
 * Reads the stream far enough to know whether the turn failed, and converts it.
 *
 * `version: 'v6'` is not optional. `toAISdkStream` defaults to the v5 chunk
 * shape while this project pins `ai@6`, and the mismatch does not throw — parts
 * just go missing in the client (docs/02-tech-stack.md §5).
 *
 * `withFixedRefusal` is what makes a turn the scope guardrail aborted readable.
 * An abort produces a stream carrying a `data-tripwire` part and no text at all,
 * so without it the client renders an empty assistant message; the wrapper
 * writes the pre-written redirect the processor chose. It is a pass-through for
 * every other turn — including every *resumed* one, because input processors do
 * not run on a resume (`createPrepareMemoryStep` guards the call with
 * `if (!isResume)`, `@mastra/core/dist/agent-Dj30gJa3.js:30008`), so a resumed
 * turn cannot produce a tripwire at all.
 *
 * `withCutShortNotice` is the counterpart for a turn the *provider* ended early
 * rather than one the guardrail refused. It is optional because it needs a
 * signal only the service running the turn can mark; omitting it is a
 * pass-through, which is what the specs that build a stream by hand rely on.
 *
 * @throws ModelUnavailableException when the provider failed the turn before
 * producing anything. Thrown here, before any byte is written, because that is
 * the last moment an error envelope is still possible: once
 * `pipeUIMessageStreamToResponse` has written the status line,
 * `AllExceptionsFilter` returns early on `headersSent` and the client gets a
 * truncated stream with no explanation (CLAUDE.md §4.5.17).
 */
export async function prepareAgentStream(
  output: MastraModelOutput<unknown>,
  cutShort?: CutShortSignal,
): Promise<UiMessageStream> {
  const converted = toAISdkStream(output, { from: 'agent', version: 'v6' });

  // Order matters, and only in one direction: `withCutShortNotice` keys on the
  // `finish` chunk, which `withFixedRefusal` never touches, so the two are
  // independent. It is outermost because its notice belongs last in the message
  // — after whatever text the turn managed to produce.
  const annotated = cutShort
    ? withCutShortNotice(withFixedRefusal(converted), cutShort)
    : withFixedRefusal(converted);

  const { failed, stream } = await peekUpstreamFailure(annotated);

  if (failed) {
    throw new ModelUnavailableException(upstreamStatusOf(output.error));
  }

  return stream;
}

export interface SendAgentStreamOptions {
  stream: UiMessageStream;
  response: Response;
  /**
   * The conversation to announce in `X-Thread-Id`, or `undefined` to announce
   * nothing.
   *
   * Omitted by the chat route on the one turn that both started a conversation
   * and was refused as out of scope: that thread is withdrawn immediately after
   * the reply, and announcing an id about to be deleted would hand the client a
   * thread whose next message answers 404.
   */
  threadId?: string;
}

/** Writes the prepared stream to the response. */
export async function sendAgentStream({
  stream,
  response,
  threadId,
}: SendAgentStreamOptions): Promise<void> {
  // Must precede the pipe: `pipeUIMessageStreamToResponse` calls `writeHead`
  // itself, and a header set afterwards would throw.
  if (threadId !== undefined) {
    response.setHeader(THREAD_ID_HEADER, threadId);
  }

  await pipeUIMessageStreamToResponse({ response, stream });
}
