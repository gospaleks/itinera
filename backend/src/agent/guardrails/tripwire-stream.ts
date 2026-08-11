import type { toAISdkStream } from '@mastra/ai-sdk';
import { randomUUID } from 'node:crypto';

import { FALLBACK_REFUSAL } from './refusals';

/**
 * Turns an aborted turn into a readable answer.
 *
 * **Why this exists at all.** When an input processor calls `abort()`, Mastra
 * emits exactly one `{ type: 'tripwire' }` chunk and closes the stream;
 * `toAISdkStream` maps that to a `data-tripwire` UI part and appends a
 * synthetic `finish` (verified in `@mastra/ai-sdk/dist/index.js:9113` and
 * `:9587`). There are **no text parts anywhere in that stream** — a client
 * piping it into `useChat` renders an empty assistant message. The fixed
 * refusal has to be written by us, and this is the only place in the chain
 * where it can be.
 *
 * **Why not from inside the processor.** That was the obvious first answer and
 * it does not work: `ProcessorContext` declares an optional `writer`, but the
 * input path never supplies one — `runInputProcessors` passes `messages`,
 * `systemMessages`, `state`, `abort`, `agent`, `messageList`, `requestContext`,
 * `retryCount` and `sendSignal`, and nothing else
 * (`@mastra/core/dist/trip-wire-csEv7lz7.js:1078`). `processInputStep` *does*
 * get a writer, which is what makes the type optimistic and the omission easy
 * to miss.
 *
 * The chunk shapes written below are the ones Mastra itself writes when it
 * short-circuits a blocked model call (`createBlockedStream`, same bundle at
 * `:11691`) — a different code path from ours, but the same problem solved the
 * same way, which is worth more than inventing a shape.
 */

/** The UI message stream `toAISdkStream(output, { version: 'v6' })` returns. */
export type UiMessageStream = ReturnType<typeof toAISdkStream>;

/** One chunk of that stream. Exported so `../model-failure` can buffer them. */
export type UiMessageChunk =
  UiMessageStream extends ReadableStream<infer TChunk> ? TChunk : never;

/** What `@mastra/ai-sdk` renames the Mastra `tripwire` chunk to. */
export const TRIPWIRE_CHUNK_TYPE = 'data-tripwire';

/**
 * Reads the refusal out of a chunk, or `null` if this is not a tripwire.
 *
 * Deliberately structural and defensive rather than a cast to
 * `ScopeTripwireMetadata`. Two reasons: the value has travelled through two
 * libraries since our processor set it, and a tripwire raised by some *other*
 * processor — a built-in one added later, say — reaches here with metadata of a
 * shape this file has never heard of. Falling back to a generic sentence is the
 * right answer to both, and it is strictly better than the alternative failure,
 * which is streaming nothing at all.
 */
function refusalIn(chunk: unknown): string | null {
  if (
    typeof chunk !== 'object' ||
    chunk === null ||
    (chunk as { type?: unknown }).type !== TRIPWIRE_CHUNK_TYPE
  ) {
    return null;
  }

  const data: unknown = (chunk as { data?: unknown }).data;
  const metadata: unknown =
    typeof data === 'object' && data !== null
      ? (data as { metadata?: unknown }).metadata
      : undefined;
  const refusal: unknown =
    typeof metadata === 'object' && metadata !== null
      ? (metadata as { refusal?: unknown }).refusal
      : undefined;

  return typeof refusal === 'string' && refusal.trim() !== ''
    ? refusal
    : FALLBACK_REFUSAL;
}

/**
 * Wraps the agent's UI stream so a tripwire arrives as ordinary assistant text.
 *
 * Everything else passes through untouched, so an in-scope turn — which is
 * almost every turn — pays one `type` comparison per chunk and nothing else.
 *
 * The tripwire part itself is forwarded **after** the text rather than dropped.
 * The user has their answer either way; keeping the part is what lets the
 * phase-4 client tell "the agent declined" apart from "the agent replied", for
 * analytics or a different rendering, without re-parsing the prose. It costs
 * one chunk and closes no doors.
 *
 * `newId` is a parameter for the same reason the refusal picker is one: a spec
 * asserting on the emitted chunks should not have to match a UUID.
 */
export function withFixedRefusal(
  stream: UiMessageStream,
  newId: () => string = randomUUID,
): UiMessageStream {
  const substitute = new TransformStream<UiMessageChunk, UiMessageChunk>({
    transform(chunk, controller) {
      const refusal = refusalIn(chunk);

      if (refusal === null) {
        controller.enqueue(chunk);
        return;
      }

      // One text part, written whole: the refusal is a fixed string that is
      // already in memory, so splitting it into deltas would only simulate a
      // latency the user is not experiencing.
      const id = newId();

      controller.enqueue({ type: 'text-start', id });
      controller.enqueue({
        type: 'text-delta',
        id,
        delta: refusal,
      });
      controller.enqueue({ type: 'text-end', id });
      controller.enqueue(chunk);
    },
  });

  return stream.pipeThrough(substitute);
}
