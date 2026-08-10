import { TripWire } from '@mastra/core/agent';

import {
  SCOPE_EVAL_SET,
  type ScopeBand,
  type ScopeEvalCase,
} from '../agent/guardrails/eval/scope-eval-set';
import { ScopeClassifierProcessor } from '../agent/guardrails';
import { loadConfiguration } from '../config';

/**
 * Measures the scope classifier against the labelled set.
 *
 *   npm run eval:scope
 *
 * **This is not a test and must never become one.** It calls a real model 30
 * times, so it is non-deterministic, needs the network, and spends free-tier
 * quota that the chat endpoint is itself rate-limited to protect
 * (docs/plans/02-agent-core.md §7). `npm test` covers the guardrail's
 * mechanics; this covers its judgement, on demand, and produces the number the
 * thesis quotes for "guardrails as a measurable result" (plan §8).
 *
 * It drives the **real** `ScopeClassifierProcessor` rather than reimplementing
 * the prompt, so what is measured is what production runs — including the
 * conversation window, the parser and the fail-open path. A case the classifier
 * cannot parse counts as a pass, exactly as it would for a user.
 *
 * The two error kinds are reported separately on purpose. They are not equally
 * bad: a false refusal is a dead end for a real traveller, while a false pass
 * costs one off-topic answer. Plan §4.3 settles that asymmetry, and a single
 * accuracy figure would hide it.
 */

interface Outcome {
  testCase: ScopeEvalCase;
  actual: 'pass' | 'refuse';
  language: string | null;
  correct: boolean;
  /** The model never answered; the turn passed because the guardrail fails open. */
  errored: boolean;
}

const BANDS: ScopeBand[] = ['in_scope', 'out_of_scope', 'borderline'];

/**
 * Gap between requests.
 *
 * Not politeness — correctness. The free tier is 15 requests per minute for
 * Flash-Lite, and the first version of this script fired all 30 as fast as the
 * loop would go. Requests 17 onward came back `RESOURCE_EXHAUSTED`, the
 * guardrail failed open on every one of them exactly as designed, and the
 * report scored each as "passed the message through" — a clean-looking 70%
 * that was measuring the rate limiter. Errors are now reported separately as
 * well, so the same mistake cannot be silent twice.
 */
const REQUEST_INTERVAL_MS = 4_500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Builds the message shape Mastra hands a processor, from a fixture case. */
function messagesFor(testCase: ScopeEvalCase): unknown[] {
  const turns = [
    ...(testCase.context ?? []),
    { role: 'user' as const, text: testCase.query },
  ];

  return turns.map((turn, index) => ({
    id: `eval-${index}`,
    role: turn.role,
    content: { format: 2, parts: [{ type: 'text', text: turn.text }] },
  }));
}

async function classify(
  processor: ScopeClassifierProcessor,
  testCase: ScopeEvalCase,
): Promise<{ actual: 'pass' | 'refuse'; language: string | null }> {
  let language: string | null = null;

  const abort = (_reason?: string, options?: { metadata?: unknown }): never => {
    const metadata = options?.metadata as { language?: string } | undefined;
    language = metadata?.language ?? null;

    throw new TripWire('out_of_scope', options, 'scope-classifier');
  };

  try {
    await processor.processInput({
      messages: messagesFor(testCase),
      abort,
    } as never);
  } catch (error) {
    if (error instanceof TripWire) {
      return { actual: 'refuse', language };
    }

    throw error;
  }

  return { actual: 'pass', language: null };
}

function report(outcomes: Outcome[]): void {
  const write = (line: string) => process.stdout.write(`${line}\n`);

  write('');
  write('Scope classifier — evaluation');
  write('='.repeat(78));

  for (const outcome of outcomes) {
    const mark = outcome.errored ? 'ERR ' : outcome.correct ? 'ok  ' : 'FAIL';
    const query = outcome.testCase.query.replace(/\s+/g, ' ').slice(0, 46);

    write(
      `${mark} ${outcome.testCase.band.padEnd(13)} ` +
        `want ${outcome.testCase.expected.padEnd(7)} got ${outcome.actual.padEnd(7)} ` +
        `${query}`,
    );
  }

  // Errored cases are excluded from the denominator rather than scored. The
  // guardrail fails open, so a quota error looks exactly like "let it through"
  // — counting those as classifications produces a plausible number that
  // measures the provider's rate limiter.
  const scored = outcomes.filter((outcome) => !outcome.errored);
  const errored = outcomes.length - scored.length;
  const correct = scored.filter((outcome) => outcome.correct).length;
  const accuracy = scored.length
    ? ((correct / scored.length) * 100).toFixed(1)
    : '—';

  write('');
  write(`Overall: ${correct}/${scored.length} (${accuracy}%)`);

  if (errored > 0) {
    write(
      `WARNING: ${errored} case(s) never reached the model and are excluded. ` +
        'The figure above is not a full run.',
    );
  }

  write('');
  write('By band:');

  for (const band of BANDS) {
    const inBand = scored.filter((outcome) => outcome.testCase.band === band);
    const hit = inBand.filter((outcome) => outcome.correct).length;

    write(`  ${band.padEnd(13)} ${hit}/${inBand.length}`);
  }

  // The asymmetry, stated rather than averaged away.
  const falseRefusals = scored.filter(
    (outcome) => outcome.testCase.expected === 'pass' && !outcome.correct,
  );
  const falsePasses = scored.filter(
    (outcome) => outcome.testCase.expected === 'refuse' && !outcome.correct,
  );

  write('');
  write(
    `False refusals (a real traveller turned away): ${falseRefusals.length}`,
  );

  for (const outcome of falseRefusals) {
    write(`  - ${outcome.testCase.query}`);
  }

  write(`False passes (one off-topic answer):           ${falsePasses.length}`);

  for (const outcome of falsePasses) {
    write(`  - ${outcome.testCase.query}`);
  }

  // Whether the language token survived. It picks the refusal, so a classifier
  // that judges perfectly and reports the wrong language answers a Serbian
  // traveller in English.
  const refused = scored.filter((outcome) => outcome.actual === 'refuse');
  const rightLanguage = refused.filter(
    (outcome) => outcome.language === outcome.testCase.language,
  ).length;

  write('');
  write(`Language correct on refusals: ${rightLanguage}/${refused.length}`);
  write('');
}

async function evaluate(): Promise<void> {
  const config = loadConfiguration();
  const total = SCOPE_EVAL_SET.length;
  const minutes = ((total * REQUEST_INTERVAL_MS) / 60_000).toFixed(1);

  process.stdout.write(
    `Classifying ${total} cases with ${config.agent.modelLite}, ` +
      `one every ${REQUEST_INTERVAL_MS / 1000}s (~${minutes} min)…\n`,
  );

  // Reset before each case, so a model failure is attributed to the case it
  // happened on rather than counted as a classification.
  let failure: unknown;

  const processor = new ScopeClassifierProcessor({
    model: config.agent.modelLite,
    onFailOpen: (error) => {
      failure = error;
    },
  });

  const outcomes: Outcome[] = [];

  // Serial and paced: see REQUEST_INTERVAL_MS. `Promise.all` here measures the
  // provider's rate limiter and reports it as classifier accuracy.
  for (const [index, testCase] of SCOPE_EVAL_SET.entries()) {
    if (index > 0) {
      await sleep(REQUEST_INTERVAL_MS);
    }

    failure = undefined;

    const { actual, language } = await classify(processor, testCase);
    const errored = failure !== undefined;

    if (errored) {
      process.stderr.write(
        `  [${index + 1}/${total}] fail-open: ${String(failure)}\n`,
      );
    }

    outcomes.push({
      testCase,
      actual,
      language,
      // An errored case is not a correct one, whatever it happened to do.
      correct: !errored && actual === testCase.expected,
      errored,
    });
  }

  report(outcomes);
}

evaluate().catch((error: unknown) => {
  process.stderr.write(`Evaluation failed: ${String(error)}\n`);
  process.exitCode = 1;
});
