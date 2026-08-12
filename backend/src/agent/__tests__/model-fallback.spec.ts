import { Agent } from '@mastra/core/agent';
import { APICallError } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';

import { createMockModel } from '../../../test/support/mock-model';
import { buildChatModel } from '../agents/travel.agent';

/**
 * `AGENT_MODEL_FALLBACK`, from configuration to an actual failover.
 *
 * **Why this is worth a spec rather than a glance at the code.** The variable
 * was validated by `env.schema.ts` and mapped by `configuration.ts` since stage
 * 0 of plan 02 and consumed by nothing at all — dead configuration that reads,
 * in both those files, exactly like a working feature (CLAUDE.md §4.5.64). The
 * failure mode of getting the wiring subtly wrong is identical: a chain that
 * type-checks, boots, and simply never fails over, discovered during the
 * defence demo when the free tier runs out.
 *
 * So the assertions come in two layers. `buildChatModel` is ours and is
 * asserted directly. The failover itself is Mastra's, and is asserted by
 * running a real `Agent` over the array *our* function produced — proving the
 * shape we emit is one the installed version acts on, which is the only part a
 * type could not tell us.
 *
 * No network: both models are `MockLanguageModelV3`, and the agent built here
 * is a bare one — no memory, no processors — because the subject is the model
 * chain and nothing else.
 */

/** The provider answer the chain exists for: Gemini free-tier quota. */
function quotaExceeded(): APICallError {
  return new APICallError({
    message: 'Quota exceeded for quota metric generate_requests_per_model',
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    requestBodyValues: {},
    statusCode: 429,
    // Without this the AI SDK treats the error as retryable in its own layer,
    // which is a different mechanism from the fallback chain and would muddy
    // what this spec is measuring.
    isRetryable: false,
  });
}

/** A model that fails every call the way an exhausted quota does. */
function createFailingModel(): MockLanguageModelV3 {
  return new MockLanguageModelV3({
    doStream: () => Promise.reject(quotaExceeded()),
    doGenerate: () => Promise.reject(quotaExceeded()),
  });
}

describe('buildChatModel', () => {
  it('returns the model unchanged when no fallback is configured', () => {
    // The no-op guarantee: every deployment today has no AGENT_MODEL_FALLBACK,
    // so this branch is the one that must not have changed behaviour.
    expect(buildChatModel('google/gemini-3.6-flash')).toBe(
      'google/gemini-3.6-flash',
    );
    expect(buildChatModel('google/gemini-3.6-flash', undefined)).toBe(
      'google/gemini-3.6-flash',
    );
  });

  it('builds a two-entry chain, primary first, when one is configured', () => {
    const chain = buildChatModel(
      'google/gemini-3.6-flash',
      'openrouter/deepseek/deepseek-chat',
    );

    // Order is the whole point: entry 0 is the model that normally answers.
    expect(chain).toEqual([
      { model: 'google/gemini-3.6-flash', maxRetries: 0 },
      { model: 'openrouter/deepseek/deepseek-chat', maxRetries: 1 },
    ]);
  });

  it('gives the primary no retries and the fallback one', () => {
    const chain = buildChatModel('primary/a', 'fallback/b');

    // Asserted apart from the shape above because these two numbers encode a
    // decision — fail over immediately on a quota window rather than spend the
    // AI SDK's backoff on a limit that has not reset — and a future edit that
    // "tidies" them to be equal should fail a test that says why.
    expect(chain).toMatchObject([{ maxRetries: 0 }, { maxRetries: 1 }]);
  });
});

describe('model fallback chain', () => {
  it('answers from the fallback when the primary returns 429', async () => {
    const primary = createFailingModel();
    const fallback = createMockModel(['Fallback ', 'answered.']);

    const agent = new Agent({
      id: 'fallback-probe',
      name: 'fallback probe',
      instructions: 'Answer briefly.',
      model: buildChatModel(primary, fallback),
    });

    const output = await agent.stream('Where should I go?');

    await expect(output.text).resolves.toBe('Fallback answered.');
    // Proves the primary was genuinely tried and genuinely failed, rather than
    // the chain having quietly resolved to entry 1 from the start.
    expect(primary.doStreamCalls).toHaveLength(1);
    expect(fallback.doStreamCalls).toHaveLength(1);
  });

  it('never reaches the fallback while the primary answers', async () => {
    const primary = createMockModel(['Primary ', 'answered.']);
    const fallback = createMockModel(['Fallback ', 'answered.']);

    const agent = new Agent({
      id: 'fallback-probe-healthy',
      name: 'fallback probe',
      instructions: 'Answer briefly.',
      model: buildChatModel(primary, fallback),
    });

    const output = await agent.stream('Where should I go?');

    await expect(output.text).resolves.toBe('Primary answered.');
    expect(fallback.doStreamCalls).toHaveLength(0);
  });
});
