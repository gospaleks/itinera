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
 * The finish payload, derived rather than restated.
 *
 * `unified` is a literal union, so typing it as `string` widens the whole part
 * out of `LanguageModelV3StreamPart` and `tsc` rejects the array — which is the
 * error a hand-written `{ unified: string; raw: string }` produces, three files
 * away from the property that caused it.
 */
type FinishReason = Extract<StreamPart, { type: 'finish' }>['finishReason'];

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
    finishReason = { unified: 'stop', raw: 'stop' },
  }: {
    chunkDelayInMs?: number;
    /**
     * How the reply ends.
     *
     * Overridden by exactly one spec, and the reason is worth stating: a
     * `unified` value outside Mastra's `TERMINAL_FINISH_REASONS`
     * (`stop`, `error`, `length`, `content-filter`) makes the agent loop run a
     * further step, which is the defect `src/agent/stop-conditions.ts` exists
     * to stop. Scripting it here is what turns that into a deterministic test
     * instead of something only reproducible against a live provider that
     * chooses when to truncate.
     */
    finishReason?: FinishReason;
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
      finishReason,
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
    // Deliberately *not* the overridden reason: this path serves thread
    // titling, which has no agent loop to continue and no reason to inherit a
    // truncation being scripted for the streaming path.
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
 * **It decides from the prompt, not from a call counter**, and the difference
 * only shows up in a spec that drives more than one turn. A counter makes the
 * mock call the tool on the first turn and never again, so a second turn — a
 * second user, a follow-up question — silently gets a text-only answer and the
 * assertion fails somewhere that looks unrelated. Reading the prompt is also
 * what a real model does: it calls the tool when it has no result yet, and
 * answers when it has one.
 *
 * `input` is a JSON string because that is the wire format — the provider
 * contract streams tool arguments as text deltas, not as an object.
 */
export function createToolCallingMockModel(
  toolName: string,
  input: string,
  reply: string[],
): MockLanguageModelV3 {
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
    doStream: ({ prompt }) => {
      // The second round-trip of a turn carries the tool's result back in the
      // prompt, as a `tool-result` part. Its presence is what says "you already
      // called the tool", and it is scoped to the turn rather than to the
      // lifetime of the mock.
      const answered = JSON.stringify(prompt).includes('"tool-result"');

      return Promise.resolve({
        stream: simulateReadableStream({
          chunkDelayInMs: 5,
          chunks: answered ? answer : toolCall,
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

/**
 * A model that calls a tool repeatedly across several steps, then answers.
 *
 * **What only this can prove.** The MCP call budget has to bound a whole
 * conversational turn, and the first implementation bounded a model *step*
 * instead — a closure inside the agent's dynamic `tools` field, on the reading
 * that Mastra resolves that field once per `agent.stream()`. It does not; it
 * resolves it per step, so each step got a fresh budget. Nothing about that is
 * visible in types, in the stream, or in any single-tool-call test.
 *
 * `steps` is an array of steps, each an array of tool inputs, because both
 * dimensions matter and they fail differently:
 *
 * - *Across steps* is the bug above. A per-step budget lets a loop run forever.
 * - *Within a step* is parallel fan-out — Mastra allows several tool calls in
 *   one step, and a per-tool budget would not bound those at all.
 *
 * Several steps of several calls each is also the only way to exceed a budget
 * of six, because Mastra's own default `stopWhen` is `stepCountIs(5)`: a turn
 * gets five steps, so purely sequential calls can never reach six.
 */
export function createRepeatingToolCallingMockModel(
  toolName: string,
  steps: string[][],
  reply: string[],
): MockLanguageModelV3 {
  let call = 0;

  const toolCallStep = (index: number): StreamPart[] => {
    const inputs = steps[index] ?? [];

    return [
      { type: 'stream-start', warnings: [] },
      ...inputs.flatMap((input, position): StreamPart[] => {
        const id = `call-${index + 1}-${position + 1}`;

        return [
          { type: 'tool-input-start', id, toolName },
          { type: 'tool-input-delta', id, delta: input },
          { type: 'tool-input-end', id },
          { type: 'tool-call', toolCallId: id, toolName, input },
        ];
      }),
      {
        type: 'finish',
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage: FINISH_USAGE,
      },
    ];
  };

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
    modelId: 'mock-repeating-tool-calling-model',
    doStream: () => {
      const index = call;
      call += 1;

      return Promise.resolve({
        stream: simulateReadableStream({
          chunkDelayInMs: 5,
          chunks: index < steps.length ? toolCallStep(index) : answer,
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
