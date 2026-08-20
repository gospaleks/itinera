import type { UiMessageChunk, UiMessageStream } from './guardrails';

/**
 * Telling the client that the model stopped before it was finished.
 *
 * **The gap this closes.** `stop-conditions.ts` stops a turn whose step ended
 * for a reason Mastra does not recognise, which is what keeps the request Google
 * rejects from ever being sent (CLAUDE.md §4.8.101). But from the wire the
 * result is indistinguishable from a normal ending: the same `finish-step` and
 * `finish` chunks, with the answer simply stopping mid-sentence. The user is
 * left deciding whether the assistant is done, stuck, or broken — and the honest
 * answer, that the provider cut it off, is the one thing the stream does not
 * say.
 *
 * **Why a `data-*` part rather than a field on `finish`.** `finish` is the AI
 * SDK's own chunk with its own schema, and `useChat` does not surface anything
 * carried on it declaratively. A data part is the route this project already
 * uses for exactly this kind of out-of-band fact — `data-tripwire` marks a
 * refusal the same way — and, carrying no `transient` flag, it lands in
 * `message.parts` where a client can render it without a callback
 * (CLAUDE.md §4.8.42).
 *
 * **What it deliberately does not do: survive a reload.** This chunk is injected
 * at the HTTP edge, downstream of everything Mastra persists, so it reaches the
 * browser and nothing else — exactly like the fixed refusal in
 * `guardrails/tripwire-stream.ts`. The truncated *text* is persisted, so a
 * reloaded conversation shows the answer stopping with no explanation beside it.
 * Making the marker durable means writing it into the message list from inside
 * the agent run, which is a larger change than the problem currently justifies.
 * It is a known limit, not an oversight.
 */

/** The UI part type a client renders. */
export const CUT_SHORT_CHUNK_TYPE = 'data-turn-cut-short';

/** What `finish` looks like, and the chunk the notice must precede. */
const FINISH_CHUNK_TYPE = 'finish';

export interface CutShortSignal {
  /** Records that a step ended with nothing to build on. */
  mark(finishReason: string | undefined): void;
  /** The reason, or `null` if the turn ended normally. */
  read(): string | null;
}

/**
 * A one-way latch shared between the service that detects the condition and the
 * transform that reports it.
 *
 * It exists because the two are separated in time and cannot see each other:
 * `onStepFinish` fires inside the agent run, while the transform wraps the
 * stream at the HTTP edge. `MastraModelOutput.finishReason` looks like the
 * answer and is not — it is a `Promise` that resolves when the whole stream is
 * done, which is *after* the last moment a chunk can still be inserted ahead of
 * `finish`. (`output.tripwire`, which this project does read from a transform,
 * is a plain getter; the two are not interchangeable.)
 */
export function createCutShortSignal(): CutShortSignal {
  let reason: string | null = null;

  return {
    mark(finishReason) {
      reason = finishReason ?? 'unknown';
    },
    read() {
      return reason;
    },
  };
}

/**
 * Wraps a UI stream so a cut-short turn carries a part saying so.
 *
 * The notice is enqueued **immediately before** `finish`, which is both the last
 * point at which the client is still assembling the message and the first at
 * which the outcome is known: the signal is marked by `onStepFinish` for the
 * step that ends the turn, and Mastra emits `finish` after that. A part appended
 * in `flush()` instead would arrive after the SDK had already closed the
 * message.
 *
 * A pass-through in every other case, at the cost of one `type` comparison per
 * chunk — the same shape, and the same budget, as `withFixedRefusal`.
 */
export function withCutShortNotice(
  stream: UiMessageStream,
  signal: CutShortSignal,
): UiMessageStream {
  const annotate = new TransformStream<UiMessageChunk, UiMessageChunk>({
    transform(chunk, controller) {
      const isFinish =
        typeof chunk === 'object' &&
        chunk !== null &&
        (chunk as { type?: unknown }).type === FINISH_CHUNK_TYPE;

      const reason = isFinish ? signal.read() : null;

      if (reason !== null) {
        controller.enqueue({
          type: CUT_SHORT_CHUNK_TYPE,
          data: { reason },
        });
      }

      controller.enqueue(chunk);
    },
  });

  return stream.pipeThrough(annotate);
}
