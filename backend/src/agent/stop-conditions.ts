/**
 * Ending a turn that Mastra would otherwise continue into a rejected request.
 *
 * **The problem this file exists for is a finish reason Mastra does not
 * recognise.** Its terminal set is fixed:
 *
 * ```js
 * // @mastra/core/dist/agent-Dj30gJa3.js:22686
 * const TERMINAL_FINISH_REASONS = ["stop", "error", "length", "content-filter"];
 *
 * // :24077
 * const shouldContinue = shouldRetry ||
 *   !tripwireTriggered && (hasPendingToolCalls ||
 *                          !TERMINAL_FINISH_REASONS.includes(finishReason));
 * ```
 *
 * Anything outside that list — `"other"`, in practice — is read as "the model
 * has more to say", so the loop runs another step. But there is nothing to add
 * to the conversation on that step: no tool was called, so no tool result is
 * appended, and there is no new user message. The provider is therefore sent a
 * history whose last entry is the model's own text, and Google answers:
 *
 *     400  Requests ending with a model turn are not supported.
 *
 * The turn dies at that point, past `writeHead`, where `AllExceptionsFilter`
 * returns early on `headersSent` (CLAUDE.md §4.5.17) — so the user sees the
 * reply stop mid-sentence with no error and nothing is persisted.
 *
 * Observed on 2026-08-20 across five recorded steps, three of them inside eight
 * minutes: heavy reasoning (avg 1305 tokens), then text cut after 18–177 tokens,
 * mid-word. Not an output-token cap — nothing sets `maxOutputTokens` and the
 * totals are far below the model ceiling — but a content-side halt upstream,
 * which the AI SDK maps to `other`. **We cannot stop Google truncating an
 * answer; we can stop asking it a question it must reject.**
 */

/**
 * Finish reasons after which another step is genuinely expected.
 *
 * `tool-calls` is the whole list: the model asked for a tool, the result is
 * appended, and the next step is what turns it into prose.
 */
const CONTINUATION_REASONS: readonly string[] = ['tool-calls'];

/**
 * Mastra's own terminal set, restated — `agent-Dj30gJa3.js:22686`.
 *
 * Restated rather than imported because it is a private constant in a bundled
 * file. If it ever gains a member, this copy going stale makes the predicate
 * *wider* than it should be, which shows up as noise in the log rather than as
 * a turn ending early — the safe direction for a copy to rot in.
 */
const TERMINAL_REASONS: readonly string[] = [
  'stop',
  'error',
  'length',
  'content-filter',
];

/**
 * The per-turn step cap, which **must** be passed alongside `stopWhen`.
 *
 * ```js
 * // agent-Dj30gJa3.js:26031-26034
 * if (maxSteps && typeof maxSteps === "number") {
 *   stopWhenToUse = [stepCountIs(maxSteps), ...userConditions];
 * } else stopWhenToUse = stopWhen ?? stepCountIs(5);
 * ```
 *
 * Passing `stopWhen` on its own therefore **replaces** Mastra's default
 * `stepCountIs(5)` rather than adding to it, and the agent silently loses its
 * step cap. Passing `maxSteps` too is what composes the two. The value matches
 * the default deliberately: this module is fixing a stuck turn, not changing how
 * many steps a healthy one may take.
 */
export const MAX_TURN_STEPS = 5;

/**
 * The shape `stopWhen` is handed — `agent-Dj30gJa3.js:25463-25494`.
 *
 * `finishReason` is optional because that is how `onStepFinish` types it, even
 * though the loop itself defaults the field to `"unknown"` before building the
 * step. An absent reason is treated exactly like an unrecognised one, which is
 * also what Mastra does with it: `"unknown"` is not in `TERMINAL_FINISH_REASONS`
 * either, so it continues the loop into the same rejected request.
 */
interface FinishedStep {
  finishReason?: string;
  toolCalls: unknown[];
}

/**
 * Ends the turn after a step that left nothing to act on.
 *
 * Deliberately narrow. It fires only when the step produced **no tool call at
 * all** *and* finished for a reason that does not imply more work — which is
 * exactly the state that produces the malformed follow-up request, and nothing
 * else. Measured against every step this project has recorded:
 *
 * | finishReason  | isContinued | steps | this condition        |
 * |---------------|-------------|-------|-----------------------|
 * | `stop`        | false       |    84 | never consulted       |
 * | `error`       | false       |    24 | never consulted       |
 * | `tool-calls`  | true        |    40 | `false` — loop runs on |
 * | `other`       | true        |     5 | **`true` — turn ends** |
 *
 * The two `false` rows are not a claim about this function: `stopWhen` is only
 * evaluated when Mastra has already decided to continue
 * (`agent-Dj30gJa3.js:25492`), so a terminal step never reaches it.
 *
 * It tests `toolCalls.length === 0` rather than mirroring Mastra's internal
 * `hasPendingToolCalls`, which also inspects `providerExecuted`. This project
 * ships no provider-executed tools, and the narrower test is the one that cannot
 * cut a live tool loop short by accident.
 */
export function stopOnUnactionableStep({
  steps,
}: {
  steps: FinishedStep[];
}): boolean {
  const last = steps.at(-1);

  return last ? isCutShort(last) : false;
}

/**
 * Whether a finished step is one the turn cannot build on.
 *
 * The rule itself, which the stop condition above applies to the last step and
 * `ChatService` applies to each one as it finishes, so the log and the decision
 * to stop can never disagree about what "cut short" means.
 *
 * It is a separate export rather than logging from inside the stop condition
 * because a stop condition must stay a pure predicate: Mastra evaluates it once
 * per continued step, and a side effect there would be tied to how often the
 * loop happens to ask rather than to how often a step is actually cut short.
 *
 * **The terminal check is what makes it usable for logging, and it was missing
 * in the first draft.** Excluding only the continuation reasons makes every
 * healthy final step "cut short" — `stop` is not `tool-calls` either — so the
 * warning fired on a completely normal turn the first time this ran against a
 * live model. It costs nothing on the `stopWhen` path, where a terminal reason
 * cannot arrive without pending tool calls and `toolCalls.length === 0` has
 * already answered.
 */
export function isCutShort(step: FinishedStep): boolean {
  const reason = step.finishReason ?? 'unknown';

  return (
    step.toolCalls.length === 0 &&
    !CONTINUATION_REASONS.includes(reason) &&
    !TERMINAL_REASONS.includes(reason)
  );
}
