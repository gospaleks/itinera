import { TripWire } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { MockLanguageModelV3 } from 'ai/test';

import { createMockModel } from '../../../test/support/mock-model';
import {
  CLASSIFIER_CONTEXT_MESSAGES,
  OUT_OF_SCOPE_REASON,
  SCOPE_CLASSIFIER_ID,
  ScopeClassifierProcessor,
  buildTranscript,
  parseScopeDecision,
  type ScopeTripwireMetadata,
} from '../guardrails';

/**
 * What these specs can and cannot prove.
 *
 * They drive the processor's **mechanics** with a scripted model: given a
 * verdict, does it abort, with what metadata, and what happens when the model
 * misbehaves. They prove nothing about whether a real Flash-Lite classifies
 * "Napiši mi recept" correctly — that is a property of the model and the
 * prompt, and it is measured separately by `npm run eval:scope` over the
 * labelled set in `../guardrails/eval/scope-eval-set.ts`. Keeping the two apart
 * is deliberate: an accuracy test in this suite would need the network on every
 * run and would fail for reasons that have nothing to do with the code.
 *
 * `createMockModel` is borrowed from `test/support/` rather than duplicated.
 * It encodes the AI SDK v6 `finishReason`/`usage` shapes, which are the part of
 * a language-model mock that is easy to get wrong and produces a type error
 * naming the property but not the reason (CLAUDE.md §4.5.20).
 */

/** A `MastraDBMessage`, cut down to what the processor actually reads. */
const message = (role: 'user' | 'assistant', text: string) =>
  ({
    id: `m-${role}-${text.slice(0, 8)}`,
    role,
    content: { format: 2, parts: [{ type: 'text', text }] },
  }) as never;

interface RunResult {
  aborted: boolean;
  reason: string | undefined;
  metadata: unknown;
  failures: unknown[];
  /** What the classifier model was asked, so a spec can assert on context. */
  prompts: unknown[];
}

/**
 * Invokes `processInput` the way Mastra would.
 *
 * The cast is the reason this helper exists rather than being inlined.
 * `ProcessInputArgs` carries `messageList`, `agent`, `sendSignal`,
 * `retryCount`, `state` and the whole observability context, none of which this
 * processor touches; building a faithful one would be a fixture that asserts
 * nothing. Keeping the cast in one documented place beats repeating it in
 * fifteen tests — the same trade `runTool` in `stub-fetch.ts` makes.
 *
 * `abort` throws, exactly as Mastra's does, because the processor's own
 * `catch` has to be able to tell that exception apart from a model failure.
 */
async function run(
  model: MastraModelConfig,
  messages: unknown[],
  random?: () => number,
): Promise<RunResult> {
  const failures: unknown[] = [];
  const result: RunResult = {
    aborted: false,
    reason: undefined,
    metadata: undefined,
    failures,
    prompts: [],
  };

  const processor = new ScopeClassifierProcessor({
    model,
    random,
    onFailOpen: (error) => failures.push(error),
  });

  const abort = (reason?: string, options?: { metadata?: unknown }): never => {
    result.aborted = true;
    result.reason = reason;
    result.metadata = options?.metadata;

    throw new TripWire(reason ?? '', options, SCOPE_CLASSIFIER_ID);
  };

  try {
    await processor.processInput({ messages, abort } as never);
  } catch (error) {
    // Only a TripWire may escape; anything else is the defect this asserts on.
    if (!result.aborted) {
      throw error;
    }
  }

  if (model instanceof MockLanguageModelV3) {
    result.prompts = [
      ...model.doGenerateCalls.map((call) => call.prompt),
      ...model.doStreamCalls.map((call) => call.prompt),
    ];
  }

  return result;
}

const ASK = [message('user', 'Predloži mi tri dana u Rimu')];

describe('parseScopeDecision', () => {
  it('reads the two words the classifier is asked for', () => {
    expect(parseScopeDecision('out_of_scope sr')).toEqual({
      verdict: 'out_of_scope',
      language: 'sr',
    });
  });

  it('tolerates the shapes a model actually produces', () => {
    // None of these change what the model decided, and all of them are things
    // a model does occasionally. Being strict here would convert a correct
    // classification into a fail-open pass.
    for (const raw of [
      '  out_of_scope sr  ',
      'OUT_OF_SCOPE SR',
      'out_of_scope sr.',
      'out_of_scope\tsr',
      'out_of_scope sr and here is why',
    ]) {
      expect(parseScopeDecision(raw)).toEqual({
        verdict: 'out_of_scope',
        language: 'sr',
      });
    }
  });

  it('defaults the language rather than the verdict', () => {
    // A missing or unknown language is recoverable — there is a sensible
    // fallback. A missing verdict is not, and guessing one is how a model that
    // answered in prose would end up refusing a real traveller.
    expect(parseScopeDecision('in_scope')).toEqual({
      verdict: 'in_scope',
      language: 'en',
    });
    expect(parseScopeDecision('in_scope de')).toEqual({
      verdict: 'in_scope',
      language: 'en',
    });
  });

  it('gives up on anything it does not recognise', () => {
    for (const raw of ['', 'yes', 'scope: out', '{"verdict":"out_of_scope"}']) {
      expect(parseScopeDecision(raw)).toBeNull();
    }
  });
});

describe('buildTranscript', () => {
  it('keeps only the tail of the conversation', () => {
    const transcript = buildTranscript([
      message('user', 'prva'),
      message('assistant', 'druga'),
      message('user', 'treca'),
      message('assistant', 'cetvrta'),
      message('user', 'peta'),
    ]);

    // Every extra message is tokens spent on every turn of every conversation,
    // and the window is what makes a bare follow-up classifiable at all.
    expect(transcript).not.toContain('prva');
    expect(transcript).toContain('treca');
    expect(transcript).toContain('peta');
    expect(transcript.split('\n')).toHaveLength(CLASSIFIER_CONTEXT_MESSAGES);
  });

  it('labels who said what', () => {
    expect(buildTranscript(ASK)).toBe('user: Predloži mi tri dana u Rimu');
  });

  it('skips a message with no text rather than emitting a bare label', () => {
    // A tool call is a message with no text parts. Left in, it would reach the
    // classifier as the line "assistant: " and spend tokens saying nothing.
    const transcript = buildTranscript([
      {
        id: 'x',
        role: 'assistant',
        content: { parts: [{ type: 'step-start' }] },
      } as never,
      message('user', 'A šta drugog dana?'),
    ]);

    expect(transcript).toBe('user: A šta drugog dana?');
  });

  it('falls back to the flattened legacy content', () => {
    expect(
      buildTranscript([
        { id: 'y', role: 'user', content: { content: 'Idem u Rim' } } as never,
      ]),
    ).toBe('user: Idem u Rim');
  });
});

describe('ScopeClassifierProcessor', () => {
  it('aborts an out-of-scope turn before the main model runs', async () => {
    const result = await run(createMockModel(['out_of_scope sr']), [
      message('user', 'Napiši mi recept za sarmu'),
    ]);

    expect(result.aborted).toBe(true);
    expect(result.reason).toBe(OUT_OF_SCOPE_REASON);
  });

  it('carries the refusal on the tripwire, in the classified language', async () => {
    // The metadata is the contract `tripwire-stream.ts` reads several layers
    // later, having passed through Mastra and @mastra/ai-sdk untouched.
    const result = await run(
      createMockModel(['out_of_scope sr']),
      [message('user', 'Koliko je 2+2?')],
      () => 0,
    );

    const metadata = result.metadata as ScopeTripwireMetadata;

    expect(metadata.category).toBe('scope');
    expect(metadata.language).toBe('sr');
    expect(metadata.refusal).toMatch(/putovanj/i);
  });

  it('picks an English refusal for an English question', async () => {
    const result = await run(
      createMockModel(['out_of_scope en']),
      [message('user', 'Write me a sorting algorithm')],
      () => 0,
    );

    const metadata = result.metadata as ScopeTripwireMetadata;

    expect(metadata.language).toBe('en');
    expect(metadata.refusal).toMatch(/\btrips?\b|\btravel\b/i);
  });

  it('lets an in-scope turn through', async () => {
    const result = await run(createMockModel(['in_scope sr']), ASK);

    expect(result.aborted).toBe(false);
    expect(result.failures).toHaveLength(0);
  });

  it('lets an ambiguous turn through', async () => {
    // By decision, not by omission: plan §4.3 settles that a false rejection
    // costs more than an occasional off-topic answer, and the classifier is
    // told to prefer `ambiguous` when unsure.
    const result = await run(createMockModel(['ambiguous en']), ASK);

    expect(result.aborted).toBe(false);
  });

  it('fails open when the model answers something else entirely', async () => {
    const result = await run(createMockModel(['I think this is fine']), ASK);

    expect(result.aborted).toBe(false);
    // Reported rather than swallowed: silently degrading to "never refuses" is
    // the failure mode worth being able to find in a log.
    expect(result.failures).toHaveLength(1);
  });

  it('fails open when the model is unavailable', async () => {
    // A quota 429 is the realistic case, and it arrives on the turn the user is
    // waiting for. Failing closed would refuse a genuine travel question and
    // tell the user they asked about the wrong thing.
    const broken = new MockLanguageModelV3({
      provider: 'mock',
      modelId: 'broken',
      doGenerate: () => Promise.reject(new Error('RESOURCE_EXHAUSTED')),
      doStream: () => Promise.reject(new Error('RESOURCE_EXHAUSTED')),
    });

    const result = await run(broken, ASK);

    expect(result.aborted).toBe(false);
    expect(result.failures).toHaveLength(1);
  });

  it('does not swallow its own abort', async () => {
    // The regression this guards is the worst one available: a `catch` that
    // fails open on everything would catch the TripWire that `abort()` throws,
    // leaving a guardrail that is wired in, runs, decides — and then lets every
    // out-of-scope message straight through.
    const result = await run(createMockModel(['out_of_scope en']), ASK);

    expect(result.aborted).toBe(true);
    expect(result.failures).toHaveLength(0);
  });

  it('spends nothing on an empty turn', async () => {
    const model = createMockModel(['in_scope en']);
    const result = await run(model, []);

    expect(result.aborted).toBe(false);
    expect(result.prompts).toHaveLength(0);
  });

  it('shows the model the recent conversation, not just the last message', async () => {
    // The case a one-message classifier gets wrong: "A šta drugog dana?" is
    // meaningless alone and obviously in scope beside the two before it.
    const model = createMockModel(['in_scope sr']);
    await run(model, [
      message('user', 'Idem u Rim na tri dana'),
      message('assistant', 'Evo predloga po danima'),
      message('user', 'A šta drugog dana?'),
    ]);

    const sent = JSON.stringify(model.doGenerateCalls[0]?.prompt ?? '');

    expect(sent).toContain('Idem u Rim');
    expect(sent).toContain('A šta drugog dana');
  });
});
