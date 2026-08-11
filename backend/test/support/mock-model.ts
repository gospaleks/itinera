import { simulateReadableStream } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';

/**
 * The chunk type `doStream` must emit.
 *
 * Derived from the mock's own constructor type rather than imported from
 * `@ai-sdk/provider`, which is only a transitive dependency here — deriving it
 * keeps this file honest against whatever `ai` is pinned to, and adds no
 * package to reason about.
 */
type StreamResult = Awaited<
  ReturnType<NonNullable<MockLanguageModelV3['doStream']>>
>;
type StreamPart = StreamResult extends { stream: ReadableStream<infer P> }
  ? P
  : never;

/** Derived the same way, and for the same reason, as `StreamPart`. */
type GenerateResult = Awaited<
  ReturnType<NonNullable<MockLanguageModelV3['doGenerate']>>
>;

/**
 * A language model that answers from a script.
 *
 * `ai/test` rather than `@mastra/core/test-utils/llm-mock`: the latter's export
 * map promises a `llm-mock.d.ts` that the published package does not contain,
 * and its `createMockModel` emits the whole reply as one `text-delta`, which
 * cannot express the assertion that tokens arrive incrementally.
 *
 * `MockLanguageModelV3` is assignable to an Agent's `model` because
 * `MastraModelConfig` is a union of the Model Router's `provider/model` string
 * and a language-model object. That is the documented seam, not a workaround.
 *
 * The instance records every call on `doStreamCalls`, which is how a spec proves
 * the earlier turn of a conversation reached the model — deterministically, and
 * without depending on anything the model chose to say.
 */
export function createMockModel(
  chunks: string[],
  {
    chunkDelayInMs = 5,
    generateDelayMs = 0,
  }: {
    chunkDelayInMs?: number;
    /**
     * How long `doGenerate` takes to answer.
     *
     * Exists for one spec, and it is the spec that matters most: proving a
     * thread stays deleted when its title arrives afterwards needs the title to
     * *reliably* arrive afterwards. With an instant mock the two race, so the
     * test would pass sometimes even against the bug it exists to catch —
     * which is the one property a regression test may not have.
     */
    generateDelayMs?: number;
  } = {},
): MockLanguageModelV3 {
  // Annotated as a whole rather than with per-property `as const`: the array
  // contains a spread, which widens the element type before any contextual
  // check can narrow the literals back.
  const parts: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'text-1' },
    ...chunks.map((delta) => ({
      type: 'text-delta' as const,
      id: 'text-1',
      delta,
    })),
    { type: 'text-end', id: 'text-1' },
    {
      type: 'finish',
      // Both of these are objects in the v6 provider contract, where every
      // older example shows a bare string and three flat numbers. Copying a v5
      // snippet here produces a type error whose message names the property but
      // not the reason.
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 20, text: 20, reasoning: 0 },
      },
    },
  ];

  /**
   * The same reply, not streamed.
   *
   * Required, not a nicety. `MockLanguageModelV3` throws `Not implemented` for
   * any method left unset, and Mastra's **title generation** reaches for this
   * one: `generateTitleFromUserMessage` only takes the streaming path when
   * `isSupportedLanguageModel` recognises the model, and a bare mock is not
   * recognised, so it falls through to a non-streaming call. The failure is
   * quiet — Mastra catches it, logs `Error generating title`, and the thread
   * simply stays untitled — and test logging is `silent`, so nothing surfaces.
   */
  const generated: GenerateResult = {
    content: [{ type: 'text', text: chunks.join('') }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 20, text: 20, reasoning: 0 },
    },
    warnings: [],
  };

  return new MockLanguageModelV3({
    provider: 'mock',
    modelId: 'mock-travel-model',
    // A function rather than a fixed result object: a `ReadableStream` can only
    // be read once, and these specs run several turns against one model.
    doStream: () =>
      Promise.resolve({
        // A real delay rather than `null`: the point of several chunks is to
        // watch them arrive separately through the HTTP response, and a stream
        // that resolves in one tick can be flushed as a single write.
        stream: simulateReadableStream({ chunkDelayInMs, chunks: parts }),
      }),
    doGenerate: () =>
      generateDelayMs > 0
        ? new Promise((resolve) =>
            setTimeout(() => resolve(generated), generateDelayMs),
          )
        : Promise.resolve(generated),
  });
}

const FINISH_USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

/**
 * A model that calls a tool once, then answers.
 *
 * **What it is for.** Every other mock in this suite only produces text, so
 * nothing automated has ever exercised the tool path: no `tool_call` span is
 * created, and the progress events the tools emit have never been observed
 * arriving over HTTP. Both were verified by hand against real Gemini in stage 5
 * and recorded as owed work (CLAUDE.md §4.5.47). This is what pays that off.
 *
 * The mock answers differently on each call because a tool-calling turn is two
 * model round-trips, and Mastra drives them through the same model instance:
 * the first returns a tool call, the second sees the tool's result in its
 * prompt and writes the reply. A mock that returned the tool call both times
 * would loop until Mastra's step limit.
 *
 * `input` is a JSON string because that is the wire format — the provider
 * contract streams tool arguments as text deltas, not as an object.
 */
export function createToolCallingMockModel(
  toolName: string,
  input: string,
  reply: string[],
): MockLanguageModelV3 {
  let call = 0;

  const toolCall: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'tool-input-start', id: 'call-1', toolName },
    { type: 'tool-input-delta', id: 'call-1', delta: input },
    { type: 'tool-input-end', id: 'call-1' },
    {
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName,
      input,
    },
    {
      type: 'finish',
      finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
      usage: FINISH_USAGE,
    },
  ];

  const answer: StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'text-1' },
    ...reply.map((delta) => ({
      type: 'text-delta' as const,
      id: 'text-1',
      delta,
    })),
    { type: 'text-end', id: 'text-1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: FINISH_USAGE,
    },
  ];

  return new MockLanguageModelV3({
    provider: 'mock',
    modelId: 'mock-tool-calling-model',
    doStream: () => {
      call += 1;

      return Promise.resolve({
        stream: simulateReadableStream({
          chunkDelayInMs: 5,
          chunks: call === 1 ? toolCall : answer,
        }),
      });
    },
    doGenerate: () =>
      Promise.resolve({
        content: [{ type: 'text', text: reply.join('') }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: FINISH_USAGE,
        warnings: [],
      }),
  });
}

/** Flattens a recorded call's prompt so a spec can assert on what was sent. */
export function promptText(call: { prompt: unknown }): string {
  return JSON.stringify(call.prompt);
}
