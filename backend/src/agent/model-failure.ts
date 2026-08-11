import { APICallError } from 'ai';

import type { UiMessageChunk, UiMessageStream } from './guardrails';

/**
 * Turning a model-provider failure into an answer a client can act on.
 *
 * **The problem this file exists for is a timing one.** `agent.stream()` returns
 * a `MastraModelOutput` immediately — it has not called the provider yet — so a
 * 429 does not surface from the `await` in `ChatService.run`. It surfaces later,
 * while the stream is being piped, by which point `pipeUIMessageStreamToResponse`
 * has written the status line and `AllExceptionsFilter` returns early on
 * `headersSent` (CLAUDE.md §4.5.17). Left alone, the two possible outcomes are a
 * 500 with a generic message or a stream that simply stops, and neither tells
 * the user that the assistant is out of quota rather than broken.
 *
 * The fix is to look at the stream *before* handing it to the pipe. A provider
 * rejection arrives before any content — the request never reached a model — so
 * reading up to the first decisive chunk catches essentially every real case,
 * and costs nothing on a healthy turn beyond waiting for a chunk the client was
 * waiting for anyway.
 *
 * A failure genuinely mid-generation stays inside the stream as an `error` part.
 * That is not a gap being tolerated quietly: after the first byte, HTTP has no
 * way left to say anything else.
 */

/** How far to follow `cause` before giving up. */
const MAX_CAUSE_DEPTH = 5;

/**
 * The upstream HTTP status behind an error, if there is one.
 *
 * **The `cause` walk is required, not defensive.** Mastra hands back the AI SDK's
 * `APICallError` unwrapped when a single model fails, and `APICallError` carries
 * `statusCode`. But when a *fallback chain* is exhausted it throws a plain
 * `Error("Exhausted all fallback models…", { cause: lastError })` with no status
 * of its own — the provider's answer survives only on `cause`. Reading just the
 * top-level error would report "no status" for the case most likely to be a
 * quota exhaustion.
 *
 * `APICallError.isInstance` matches on a global symbol
 * (`Symbol.for('vercel.ai.error.AI_APICallError')`), so the copy bundled inside
 * `@mastra/core` and the class exported by `ai` recognise each other. The plain
 * `statusCode`/`status` fallback below covers a provider SDK that throws its own
 * error shape.
 */
export function upstreamStatusOf(error: unknown): number | undefined {
  let current: unknown = error;

  for (let depth = 0; current && depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (APICallError.isInstance(current)) {
      return current.statusCode;
    }

    const candidate: unknown =
      (current as { statusCode?: unknown }).statusCode ??
      (current as { status?: unknown }).status;

    if (typeof candidate === 'number') {
      return candidate;
    }

    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

/**
 * Chunk types that say nothing about whether the turn will succeed.
 *
 * The stream opens with these regardless of what happens next, so peeking has to
 * read past them to learn anything. Everything else — a text part, a tool call,
 * a data part, a finish, an error — is decisive.
 */
const UNDECIDED_CHUNK_TYPES = new Set(['start', 'start-step']);

export interface PeekedStream {
  /** The provider failed before producing anything. */
  failed: boolean;
  /** The same stream, with the peeked chunks put back in front. */
  stream: UiMessageStream;
}

/**
 * Reads a UI message stream up to its first decisive chunk.
 *
 * Returns a stream that is indistinguishable from the original: the buffered
 * chunks are replayed first, then the remainder is forwarded. Nothing is
 * dropped, and a healthy turn is delayed by exactly as long as it takes the
 * model to produce its first output.
 *
 * The AI SDK's `error` chunk carries only `errorText`, which is why the caller
 * reads the status off `MastraModelOutput.error` instead — the transform sets
 * that field *before* enqueuing the chunk, so by the time one is seen here the
 * original `APICallError` is already available with its `statusCode` intact.
 */
export async function peekUpstreamFailure(
  stream: UiMessageStream,
): Promise<PeekedStream> {
  const reader = stream.getReader();
  const buffered: UiMessageChunk[] = [];
  let failed = false;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffered.push(value);

    const type: unknown = (value as { type?: unknown }).type;

    if (type === 'error') {
      failed = true;
      break;
    }

    if (typeof type !== 'string' || !UNDECIDED_CHUNK_TYPES.has(type)) {
      break;
    }
  }

  const replayed = new ReadableStream({
    async start(controller) {
      for (const chunk of buffered) {
        controller.enqueue(chunk);
      }

      // The reader stays the one this function opened: re-locking the original
      // stream is not possible, and releasing the lock mid-read would drop
      // whatever the source had already produced.
      for (;;) {
        const { done, value } = await reader.read();

        if (done) {
          controller.close();
          return;
        }

        controller.enqueue(value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  }) as UiMessageStream;

  return { failed, stream: replayed };
}
