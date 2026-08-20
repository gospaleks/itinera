import {
  isCutShort,
  MAX_TURN_STEPS,
  stopOnUnactionableStep,
} from '../stop-conditions';

/**
 * The predicate that decides when a turn has nothing left to build on.
 *
 * Every case below is a finish reason this project has actually recorded, taken
 * from `mastra_ai_spans` on 2026-08-20: 84 steps finished `stop`, 40
 * `tool-calls`, 24 `error`, and 5 `other` — the last being the ones that made
 * Mastra send a request Google answers with
 * `400 Requests ending with a model turn are not supported`.
 *
 * **The `stop` case is here because the first draft got it wrong**, and only a
 * live turn showed it: excluding just the continuation reasons makes every
 * healthy final step look cut short, so the diagnostic warning fired on a
 * perfectly normal answer. A predicate that is true on the common path is not a
 * diagnostic, it is noise — and noise is what stops anyone reading the log on
 * the day it matters.
 */
describe('isCutShort', () => {
  const step = (finishReason: string, toolCalls: unknown[] = []) => ({
    finishReason,
    toolCalls,
  });

  it.each(['stop', 'error', 'length', 'content-filter'])(
    'is false for the terminal reason %s',
    (reason) => {
      expect(isCutShort(step(reason))).toBe(false);
    },
  );

  it('is false for a step that asked for a tool', () => {
    expect(isCutShort(step('tool-calls', [{ toolName: 'get_weather' }]))).toBe(
      false,
    );
  });

  it('is true for an unrecognised reason with nothing to act on', () => {
    expect(isCutShort(step('other'))).toBe(true);
  });

  it('is true for an absent reason, which Mastra also treats as non-terminal', () => {
    expect(isCutShort({ toolCalls: [] })).toBe(true);
  });

  it('is false when an unrecognised reason still produced a tool call', () => {
    // Narrow on purpose: the failure being prevented is a step with *nothing*
    // to append. A tool call is something to append, so the loop may continue.
    expect(isCutShort(step('other', [{ toolName: 'save_trip' }]))).toBe(false);
  });
});

describe('stopOnUnactionableStep', () => {
  it('reads the last step, not the first', () => {
    const steps = [
      { finishReason: 'tool-calls', toolCalls: [{ toolName: 'x' }] },
      { finishReason: 'other', toolCalls: [] },
    ];

    expect(stopOnUnactionableStep({ steps })).toBe(true);
  });

  it('lets a tool loop continue', () => {
    const steps = [
      { finishReason: 'other', toolCalls: [] },
      { finishReason: 'tool-calls', toolCalls: [{ toolName: 'x' }] },
    ];

    expect(stopOnUnactionableStep({ steps })).toBe(false);
  });

  it('does not stop a turn that has produced no step yet', () => {
    expect(stopOnUnactionableStep({ steps: [] })).toBe(false);
  });
});

describe('MAX_TURN_STEPS', () => {
  it('matches the default it has to restate', () => {
    /**
     * Passing `stopWhen` without `maxSteps` replaces Mastra's default
     * `stepCountIs(5)` rather than composing with it
     * (`agent-Dj30gJa3.js:26031-26034`), so both call sites pass this. It exists
     * to keep the cap the agent already had — a different number here would be
     * a behaviour change smuggled in by a bug fix.
     */
    expect(MAX_TURN_STEPS).toBe(5);
  });
});
