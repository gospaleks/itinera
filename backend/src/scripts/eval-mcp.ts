import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { MCPClient } from '@mastra/mcp';
import type { Pool } from 'pg';

import { createAgentRequestContext } from '../agent/request-context';
import { createMastra } from '../agent/mastra.provider';
import { createConvertCurrencyTool } from '../agent/tools/convert-currency.tool';
import { createCallBudget, wrapMcpTools } from '../agent/tools/mcp-tools';
import { loadConfiguration } from '../config';
import { parseStoredPreferences } from '../modules/users';
import {
  buildFrankfurterServer,
  selectFrankfurterTools,
} from '../mcp/mcp.config';
import {
  FRANKFURTER_SERVER_NAME,
  FRANKFURTER_TOOLS,
  FRANKFURTER_URL,
} from '../mcp/mcp.constants';
import {
  CURRENCY_EVAL_SET,
  resolveCaseDate,
  type CurrencyEvalCase,
} from '../mcp/eval/currency-eval-set';
import {
  createSpanPool,
  median,
  percentile,
  readModelSpans,
  readToolSpans,
  spanFailed,
} from '../mcp/eval/spans';
import { resolveMastraStorageUrl } from '../agent/config/storage.config';
import {
  createDemoProfileSource,
  createDemoTripSource,
} from '../mcp/travel-profile/travel-profile.demo';
import { emptyMcpToolLoader, type McpToolSet } from '../mcp/mcp.types';

/**
 * `npm run eval:mcp` — the native-vs-MCP measurement (plan 03 stage 4).
 *
 * **The experiment in one sentence:** the same upstream service, Frankfurter
 * v2, is reached two ways — as a REST call from this project's native
 * `convert_currency` tool, and as an MCP `tools/call` to the official twin at
 * `https://mcp.frankfurter.dev/` — so that transport is the only variable.
 * Nowhere else in the system is a service reachable both ways, which is why
 * this pair and not Mapbox carries the thesis's empirical claim.
 *
 * **Why it is three layers rather than one loop**, which is the methodological
 * decision ADR-0004 records:
 *
 * - **Layer 1** calls the two tools' `execute` directly, with no model in the
 *   picture. That is the only place transport can actually be isolated: an
 *   agent turn's duration is dominated by the model, and the model is
 *   non-deterministic about which tool it reaches for and how many steps it
 *   takes. Timed with `performance.now()`, which is finer than the millisecond
 *   resolution `mastra_ai_spans` timestamps give.
 * - **Layer 2** runs real agent turns through two Mastra instances that differ
 *   *only* in their MCP tool loader, and reads `mastra_ai_spans`. This is what
 *   prices the MCP twin in tokens: the difference in `usage.inputTokens`
 *   between the two arms is the cost of putting one more tool description and
 *   schema in front of the model, measured by the provider's own tokeniser
 *   rather than estimated from string lengths.
 * - **Layer 3** is not timing at all. It compares the two answers, and reports
 *   where a thin proxy over one service still loses information.
 *
 * **Pacing is correctness, not politeness.** `eval-scope-classifier.ts` records
 * what happened when its first version fired every case in parallel: the free
 * model tier rate-limited from request 17, the guardrail failed open on each
 * one as designed, and the report scored a clean 70% that was measuring the
 * rate limiter. Layer 2 is serial and paced for the same reason. Layer 1 has no
 * model in it but still interleaves the two arms rather than running one after
 * the other, so that a change in network conditions halfway through hits both
 * arms equally instead of one.
 *
 * Outside `npm test`, deliberately: it is network-bound, quota-metered, and its
 * results change daily with the published reference rate.
 */

/**
 * How long to wait between agent turns in layer 2.
 *
 * **Not the 4 500 ms `eval:scope` uses, and the difference is measured.** That
 * script paces the *lite* model, whose free tier allows 15 requests a minute.
 * This one drives the chat model, and a run at 4 500 ms came back with
 * `GenerateRequestsPerMinutePerProjectPerModel-FreeTier`, `quotaValue: "5"`,
 * `retryDelay: 59s` for `gemini-3.6-flash` — so the chat quota is **five** a
 * minute, three times tighter. 15 s leaves headroom for the extra generations a
 * multi-step turn makes.
 *
 * A turn also spends one *lite* call on the scope classifier, which runs ahead
 * of the chat model on every turn. That draws on a different quota and is
 * constant across both arms, so it costs latency here but confounds nothing.
 */
const REQUEST_INTERVAL_MS = 15_000;
const DEFAULT_REPS = 10;

/** Chars-per-token, the same heuristic `verify:mapbox` and `verify:mcp-server` use. */
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const write = (line = '') => process.stdout.write(`${line}\n`);

let failed = false;

function report(label: string, detail: string, ok = true): void {
  if (!ok) {
    failed = true;
  }
  write(`  ${ok ? '✓' : '✗'} ${label.padEnd(46)} ${detail}`);
}

function section(title: string): void {
  write();
  write(title);
  write('─'.repeat(78));
}

// ── the two arms ────────────────────────────────────────────────────────────

interface ArmResult {
  ok: boolean;
  /** The converted amount, for the parity comparison. */
  result: number | null;
  /** The date the rate is actually for — `null` when the arm cannot say. */
  date: string | null;
  reason: string | null;
  /** Wall-clock duration of the `execute` call, in milliseconds. */
  elapsedMs: number;
  /** The untouched payload, for the raw-shape dump in probe mode. */
  raw: unknown;
}

type Arm = (testCase: CurrencyEvalCase) => Promise<ArmResult>;

/** Runs a tool's `execute` and times it, never throwing. */
async function timed(
  run: () => Promise<unknown>,
  read: (payload: unknown) => Omit<ArmResult, 'elapsedMs' | 'raw'>,
): Promise<ArmResult> {
  const started = performance.now();

  try {
    const payload = await run();

    return {
      ...read(payload),
      elapsedMs: performance.now() - started,
      raw: payload,
    };
  } catch (error) {
    // Neither tool is supposed to be able to reach here — both are built under
    // the never-throw rule — so an exception is itself a finding rather than
    // something to swallow quietly.
    return {
      ok: false,
      result: null,
      date: null,
      reason: `threw: ${String(error)}`,
      elapsedMs: performance.now() - started,
      raw: error,
    };
  }
}

interface NativePayload {
  ok: boolean;
  result: number | null;
  date: string | null;
  reason: string | null;
}

function nativeArm(): Arm {
  const tool = createConvertCurrencyTool();

  return (testCase) =>
    timed(
      () =>
        tool.execute?.(
          {
            amount: testCase.amount,
            from: testCase.from,
            to: testCase.to,
            date: resolveCaseDate(testCase),
          },
          {} as never,
        ) as Promise<unknown>,
      (payload) => {
        const output = payload as NativePayload;

        return {
          ok: output.ok,
          result: output.result,
          date: output.date,
          reason: output.reason,
        };
      },
    );
}

/**
 * The MCP arm.
 *
 * `wrapped` is the tool as the *agent* would receive it — through
 * `wrapMcpTools`, with the never-throw envelope, the per-call deadline and the
 * budget. `raw` is the same tool straight off `MCPClient`. Both are measured,
 * because otherwise this project's own wrapper overhead would be reported as
 * the cost of MCP: it adds a `setTimeout`, a `Promise.race` and two awaited
 * progress writes inside the window being timed.
 */
function mcpArm(tool: McpToolSet[string]): Arm {
  return (testCase) =>
    timed(
      () =>
        tool.execute?.(
          {
            amount: testCase.amount,
            from: testCase.from,
            to: testCase.to,
            ...(resolveCaseDate(testCase)
              ? { date: resolveCaseDate(testCase) }
              : {}),
          },
          {} as never,
        ) as Promise<unknown>,
      readMcpPayload,
    );
}

/**
 * Turns whatever the MCP arm returned into the shape the comparison needs.
 *
 * **The twin sends its money object as *text*, not as `structuredContent`** —
 * measured against the live server on 2026-08-14, not assumed. So
 * `@mastra/mcp`'s `if (res.structuredContent !== undefined) return
 * res.structuredContent` branch never fires for this server, and what arrives is
 * the whole `CallToolResult` with a JSON document inside `content[0].text`.
 * Both possibilities are handled anyway, because which one a server uses is its
 * choice and it can change without notice.
 *
 * The wrapped arm adds one more shape on failure: `{ ok: false, reason }`, the
 * project's own never-throw envelope.
 */
function readMcpPayload(
  payload: unknown,
): Omit<ArmResult, 'elapsedMs' | 'raw'> {
  const result = payload as {
    amount?: number;
    ok?: boolean;
    reason?: string;
    isError?: boolean;
    content?: { text?: string }[];
  };

  const text = result.content
    ?.map((part) => part.text)
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .trim();

  if (result.ok === false || result.isError === true) {
    return {
      ok: false,
      result: null,
      date: null,
      reason: result.reason ?? text ?? 'unknown failure',
    };
  }

  // `structuredContent`, if this server ever starts sending it.
  if (typeof result.amount === 'number') {
    return { ok: true, result: result.amount, date: null, reason: null };
  }

  try {
    const money = JSON.parse(text ?? '') as { amount?: unknown };

    return typeof money.amount === 'number'
      ? {
          ok: true,
          result: money.amount,
          // The twin has nowhere to report which date the rate is for. That
          // absence is a result, not a gap in this reader — see layer 3.
          date: null,
          reason: null,
        }
      : { ok: false, result: null, date: null, reason: text ?? 'no amount' };
  } catch {
    return {
      ok: false,
      result: null,
      date: null,
      reason: text ?? 'unparseable payload',
    };
  }
}

// ── layer 1: transport isolation ────────────────────────────────────────────

interface Sample {
  caseId: string;
  arm: 'native' | 'mcp' | 'mcp-raw';
  phase: 'cold' | 'warm';
  elapsedMs: number;
  ok: boolean;
}

/**
 * How long to wait between case iterations.
 *
 * **This is the second design, and the first one was corrected by evidence
 * rather than by review.** The first run drove all eight cases, including the
 * deliberately invalid one, ten times each with no pause. Frankfurter answers
 * the first few invalid-currency requests in ~130 ms and then progressively
 * stalls them: the unwrapped MCP arm's last four `eur-XYZ` calls took 13.0 s,
 * 13.5 s, 18.0 s and **25.3 s**, and the native arm's last four hit its own 8 s
 * ceiling exactly. The stalling then bled into three neighbouring *valid* calls.
 * So the run was measuring a fair-use policy and reporting it as transport
 * latency — the same mistake `eval:scope` records having made against the model
 * provider's rate limiter, in a different service.
 *
 * The fix is two-part: error cases are measured **once** rather than N times
 * (below), and every iteration pauses. 250 ms is enough to stay inside the
 * policy at this volume without turning a ten-rep run into a coffee break.
 */
const CASE_INTERVAL_MS = 250;

async function layerOne(
  arms: { native: Arm; mcp: Arm; mcpRaw: Arm },
  reps: number,
): Promise<{ samples: Sample[]; parity: Map<string, ArmResult[]> }> {
  const samples: Sample[] = [];
  const parity = new Map<string, ArmResult[]>();

  const runCase = async (
    testCase: CurrencyEvalCase,
    phase: Sample['phase'],
  ) => {
    // Interleaved, not batched: running every native call and then every MCP
    // call would let any drift in network conditions across the run land
    // entirely on one arm and be read as a property of its transport.
    const native = await arms.native(testCase);
    const mcp = await arms.mcp(testCase);
    const mcpRaw = await arms.mcpRaw(testCase);

    samples.push(
      {
        caseId: testCase.id,
        arm: 'native',
        phase,
        elapsedMs: native.elapsedMs,
        ok: native.ok,
      },
      {
        caseId: testCase.id,
        arm: 'mcp',
        phase,
        elapsedMs: mcp.elapsedMs,
        ok: mcp.ok,
      },
      {
        caseId: testCase.id,
        arm: 'mcp-raw',
        phase,
        elapsedMs: mcpRaw.elapsedMs,
        ok: mcpRaw.ok,
      },
    );

    if (!parity.has(testCase.id)) {
      parity.set(testCase.id, [native, mcp]);
    }

    await sleep(CASE_INTERVAL_MS);
  };

  // Every case once, for the parity comparison — including the ones expected to
  // fail, which belong in layer 3 and not in a latency sample.
  for (const testCase of CURRENCY_EVAL_SET) {
    await runCase(testCase, 'cold');
  }

  // Then the repetitions, over the cases that are supposed to succeed. A
  // refusal's latency is a property of how quickly a service says no, which is
  // not what the experiment is about, and repeating it is what provoked the
  // throttling above.
  const timed = CURRENCY_EVAL_SET.filter((entry) => entry.expected === 'ok');

  for (let rep = 1; rep < reps; rep += 1) {
    for (const testCase of timed) {
      await runCase(testCase, 'warm');
    }
  }

  return { samples, parity };
}

// ── layer 2: in-agent, span-sourced ─────────────────────────────────────────

/**
 * The prompts both arms answer, **identical between them**.
 *
 * That identity is what makes the token figure a measurement rather than a
 * comparison of two different questions: the arms differ only in whether
 * `frankfurter_convert` is in the resolved tool set, so the difference in
 * `usage.inputTokens` on the first generation of a turn is the cost of that one
 * tool's description and schema, as counted by the provider's own tokeniser.
 */
const AGENT_PROMPTS = [
  'Koliko je 200 evra u dinarima?',
  'Planiram put u Japan sa 800 evra. Koliko je to u jenima?',
];

/**
 * An extra turn run **only** in the MCP arm, and not part of the token
 * comparison.
 *
 * It exists because of what the first run of this layer discovered: given both
 * `convert_currency` and `frankfurter_convert`, the model chose the *native*
 * tool on every turn (2 of 2, confirmed by reading `mastra_ai_spans` directly).
 * That is a genuine result — it is the measured form of the argument for not
 * shipping the twin, since a duplicated capability is pure prompt cost with no
 * behavioural benefit — but it also meant the MCP path emitted no span at all,
 * so the end-to-end claim that an MCP tool records as `mcp_tool_call` had
 * nothing behind it.
 *
 * Naming the tool is legitimate here precisely because this turn is kept out of
 * the token comparison: its only job is to make the agent take the MCP path
 * once, so the span type can be observed rather than inferred from the
 * `mcpMetadata` flag.
 */
const DISCRIMINATOR_PROMPT =
  'Koliko je 200 evra u dinarima za put u Srbiju? ' +
  'Molim te koristi alat frankfurter_convert.';

interface AgentArmResult {
  arm: 'native' | 'mcp';
  /** Threads whose spans belong to the token comparison. */
  threadIds: string[];
  /** The discriminator turn's thread, kept apart from the comparison. */
  discriminatorThreadId?: string;
  errors: number;
}

async function runAgentArm(
  arm: 'native' | 'mcp',
  mcpTools: McpToolSet,
  reps: number,
): Promise<AgentArmResult> {
  const config = loadConfiguration();
  const threadIds: string[] = [];
  let errors = 0;

  const mastra = createMastra(config, {
    // The empty document, not a stored profile. `renderTravelProfile` returns
    // `null` for it (CLAUDE.md §4.5.35), so nothing is injected — which matters
    // here beyond tidiness: a profile would add tokens to the very prompt whose
    // token count is the measurement, and its length would vary between runs.
    loadPreferences: () => Promise.resolve(parseStoredPreferences({})),
    loadMcpTools:
      arm === 'mcp' ? () => Promise.resolve(mcpTools) : emptyMcpToolLoader,
    // The demo sources, which open no database pool and reach no application
    // table. The trip source matters to the measurement as well as to the
    // plumbing: `save_trip`'s definition is the largest in the set and is sent
    // on every turn, so both arms must carry it or the token comparison would be
    // measuring this script's wiring instead of the transport.
    profileSource: createDemoProfileSource(),
    tripSource: createDemoTripSource(),
  });

  const agent = mastra.getAgent('travel');
  const user = { id: `eval-mcp-${arm}-${randomUUID()}`, email: 'eval@itinera' };
  const requestContext = createAgentRequestContext(user);

  /** One turn, drained to completion. Returns its thread id, or null. */
  const turn = async (prompt: string): Promise<string | null> => {
    const threadId = randomUUID();

    try {
      const output = await agent.stream(prompt, {
        memory: { thread: threadId, resource: user.id },
        requestContext,
      });

      // Drained rather than read: the assertions are on the spans, but a
      // stream that is never consumed never finishes, so its spans never
      // close and `endedAt` stays null.
      for await (const _chunk of output.fullStream) {
        void _chunk;
      }

      return threadId;
    } catch (error) {
      errors += 1;
      process.stderr.write(`  [${arm}] turn failed: ${String(error)}\n`);
      return null;
    } finally {
      await sleep(REQUEST_INTERVAL_MS);
    }
  };

  let discriminatorThreadId: string | undefined;

  try {
    for (let rep = 0; rep < reps; rep += 1) {
      for (const prompt of AGENT_PROMPTS) {
        const threadId = await turn(prompt);

        if (threadId) {
          threadIds.push(threadId);
        }
      }
    }

    if (arm === 'mcp') {
      discriminatorThreadId = (await turn(DISCRIMINATOR_PROMPT)) ?? undefined;
    }
  } finally {
    // Observability first, then shutdown. `Mastra.shutdown()` closes storage
    // before flushing the exporter, so the final batch would be written into an
    // ended pool, re-buffered, and then dropped when the retry timer is cleared
    // (CLAUDE.md §4.5.56). The spans destroyed that way are always the newest —
    // which here would be exactly the ones this script exists to read.
    await mastra.observability.flush();
    await mastra.shutdown();
  }

  return { arm, threadIds, discriminatorThreadId, errors };
}

// ── reporting ───────────────────────────────────────────────────────────────

interface LatencyRow {
  arm: string;
  n: number;
  median: number | null;
  p95: number | null;
  min: number | null;
  failures: number;
}

function summarise(samples: Sample[], phase: Sample['phase']): LatencyRow[] {
  const arms: Sample['arm'][] = ['native', 'mcp', 'mcp-raw'];

  return arms.map((arm) => {
    const relevant = samples.filter(
      (sample) => sample.arm === arm && sample.phase === phase,
    );
    // Failed calls are excluded from the latency figures: a 422 that comes back
    // fast would otherwise flatter whichever arm handles errors more cheaply,
    // which is not what is being measured. They are counted separately.
    const durations = relevant
      .filter((sample) => sample.ok)
      .map((sample) => sample.elapsedMs);

    return {
      arm,
      n: durations.length,
      median: median(durations),
      p95: percentile(durations, 95),
      min: durations.length > 0 ? Math.min(...durations) : null,
      failures: relevant.length - durations.length,
    };
  });
}

const ms = (value: number | null) =>
  value === null ? '—' : `${value.toFixed(1)} ms`;

function printLatency(rows: LatencyRow[], title: string): void {
  write(`  ${title}`);
  write(
    `    ${'arm'.padEnd(10)}${'n'.padStart(4)}${'median'.padStart(13)}` +
      `${'p95'.padStart(13)}${'min'.padStart(13)}${'failed'.padStart(9)}`,
  );

  for (const row of rows) {
    write(
      `    ${row.arm.padEnd(10)}${String(row.n).padStart(4)}` +
        `${ms(row.median).padStart(13)}${ms(row.p95).padStart(13)}` +
        `${ms(row.min).padStart(13)}${String(row.failures).padStart(9)}`,
    );
  }
}

// ── probe ───────────────────────────────────────────────────────────────────

/**
 * Reconnaissance against the live server, without running the experiment.
 *
 * This is the equivalent of `verify:mapbox` for the Frankfurter side, folded
 * into the same script rather than given one of its own: what it checks — that
 * the advertised tools still match `FRANKFURTER_TOOLS`, and what a failure
 * actually looks like on the wire — is exactly what the measurement's validity
 * depends on, and separating them would let one rot while the other passed.
 */
async function probe(client: MCPClient): Promise<void> {
  section('Advertised tools');

  const { tools, errors } = await client.listToolsWithErrors();

  for (const [server, message] of Object.entries(errors)) {
    report(server, message, false);
  }

  let total = 0;

  for (const [key, tool] of Object.entries(tools)) {
    const cost = estimateTokens(tool.description ?? '');
    total += cost;
    write(`  ${key.padEnd(34)} ~${String(cost).padStart(4)} tokens`);
  }

  write();
  write(`  ${Object.keys(tools).length} advertised, ~${total} tokens in total`);

  const { tools: selected, missing } = selectFrankfurterTools(tools);

  report(
    'allowlist reconciled',
    missing.length === 0
      ? `${Object.keys(selected).join(', ')} — no drift`
      : `MISSING: ${missing.join(', ')}`,
    missing.length === 0,
  );

  section('Raw shapes');

  const convert = selected[`${FRANKFURTER_SERVER_NAME}_convert`];

  if (!convert) {
    report('convert', 'not advertised — cannot probe', false);
    return;
  }

  const call = async (label: string, input: Record<string, unknown>) => {
    const started = performance.now();

    try {
      const result: unknown = await convert.execute?.(input, {} as never);
      write(`  ${label} (${(performance.now() - started).toFixed(0)} ms)`);
      console.dir(result, { depth: 5 });
    } catch (error) {
      // Printed rather than rethrown: the shape of a failure is the thing
      // being collected, and `classifyMcpError` was written against evidence
      // like this rather than against a guess.
      write(
        `  ${label} THREW (${(performance.now() - started).toFixed(0)} ms)`,
      );
      console.dir(error, { depth: 5 });
    }
    write();
  };

  await call('convert 200 EUR → RSD', { amount: 200, from: 'EUR', to: 'RSD' });
  await call('convert 100 EUR → XYZ (unknown code)', {
    amount: 100,
    from: 'EUR',
    to: 'XYZ',
  });
  await call('convert 200 EUR → RSD on a Saturday', {
    amount: 200,
    from: 'EUR',
    to: 'RSD',
    date: resolveCaseDate({
      ...CURRENCY_EVAL_SET[0],
      date: 'weekend',
    } as never),
  });
}

// ── entry point ─────────────────────────────────────────────────────────────

interface Options {
  probeOnly: boolean;
  reps: number;
  agentReps: number;
  skipAgent: boolean;
}

function parseArgs(argv: string[]): Options {
  const value = (flag: string, fallback: number) => {
    const found = argv.find((arg) => arg.startsWith(`${flag}=`));
    return found ? Number(found.slice(flag.length + 1)) : fallback;
  };

  return {
    probeOnly: argv.includes('--probe'),
    reps: value('--reps', DEFAULT_REPS),
    agentReps: value('--agent-reps', 1),
    skipAgent: argv.includes('--skip-agent'),
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const config = loadConfiguration();

  write('Native REST vs MCP — Frankfurter v2, one upstream, two transports');
  write('='.repeat(78));
  write(`  MCP server   ${FRANKFURTER_URL}  (Streamable HTTP)`);
  write(`  Native tool  https://api.frankfurter.dev/v2/rates  (REST)`);
  write(`  Allowlist    ${FRANKFURTER_TOOLS.join(', ')}`);
  write(`  Started      ${new Date().toISOString()}`);

  const client = new MCPClient({
    // An id of its own: `MCPClient` throws when two instances share a
    // configuration, and this script may run beside a live application.
    id: 'itinera-eval-mcp',
    servers: { [FRANKFURTER_SERVER_NAME]: buildFrankfurterServer() },
  });

  let pool: Pool | undefined;

  try {
    if (options.probeOnly) {
      await probe(client);
      return;
    }

    section('Connecting');

    const connectStarted = performance.now();
    const { tools: advertised, errors } = await client.listToolsWithErrors();
    const connectMs = performance.now() - connectStarted;

    for (const [server, message] of Object.entries(errors)) {
      report(server, message, false);
    }

    const { tools: selected, missing } = selectFrankfurterTools(advertised);

    report(
      'connect + tools/list',
      `${connectMs.toFixed(0)} ms (includes the 3 s Streamable-HTTP/SSE negotiation window)`,
    );
    report(
      'allowlist',
      missing.length === 0 ? 'no drift' : `MISSING: ${missing.join(', ')}`,
      missing.length === 0,
    );

    const rawTool = selected[`${FRANKFURTER_SERVER_NAME}_convert`];

    if (!rawTool) {
      report('convert', 'not advertised — cannot measure', false);
      return;
    }

    report(
      'span discriminator',
      // The whole measurement rests on this: `@mastra/core` chooses
      // `spanType: 'mcp_tool_call'` over `'tool_call'` on this property alone.
      'mcpMetadata' in rawTool
        ? 'mcpMetadata present'
        : 'MISSING — spans will not separate',
      'mcpMetadata' in rawTool,
    );

    // A budget far larger than any turn would use: the per-turn cap exists to
    // stop a looping agent, and applying it here would truncate the run.
    const wrappedTool = wrapMcpTools(selected, {
      budget: createCallBudget(Number.MAX_SAFE_INTEGER),
    })[`${FRANKFURTER_SERVER_NAME}_convert`];

    if (!wrappedTool) {
      report('wrapped convert', 'wrapper dropped the tool', false);
      return;
    }

    // ── layer 1 ────────────────────────────────────────────────────────────
    section(`Layer 1 — transport, at the tool boundary (${options.reps} reps)`);

    const { samples, parity } = await layerOne(
      {
        native: nativeArm(),
        mcp: mcpArm(wrappedTool),
        mcpRaw: mcpArm(rawTool),
      },
      options.reps,
    );

    printLatency(
      summarise(samples, 'cold'),
      'Cold (first rep — connections still being established)',
    );
    write();
    printLatency(summarise(samples, 'warm'), 'Warm (subsequent reps)');

    // ── layer 3 ────────────────────────────────────────────────────────────
    section('Layer 3 — parity: same service, two answers');

    write(
      `  ${'case'.padEnd(20)}${'native'.padStart(14)}${'mcp'.padStart(14)}` +
        `${'Δ'.padStart(12)}  note`,
    );

    for (const testCase of CURRENCY_EVAL_SET) {
      const pair = parity.get(testCase.id);

      if (!pair) {
        continue;
      }

      const [native, mcp] = pair as [ArmResult, ArmResult];
      const delta =
        native.result !== null && mcp.result !== null
          ? mcp.result - native.result
          : null;

      const note =
        native.ok !== mcp.ok
          ? 'DISAGREE on success'
          : testCase.band === 'rollback' && native.date
            ? `native reports rate date ${native.date}; MCP cannot`
            : testCase.band === 'error'
              ? `native: ${native.reason ?? '—'} | mcp: ${mcp.reason ?? '—'}`
              : '';

      write(
        `  ${testCase.id.padEnd(20)}` +
          `${(native.result?.toFixed(2) ?? '—').padStart(14)}` +
          `${(mcp.result?.toFixed(2) ?? '—').padStart(14)}` +
          `${(delta === null ? '—' : delta.toFixed(4)).padStart(12)}  ${note}`,
      );
    }

    // ── layer 2 ────────────────────────────────────────────────────────────
    let tokenLines: string[] = [];

    if (options.skipAgent) {
      section('Layer 2 — skipped (--skip-agent)');
    } else {
      section(
        `Layer 2 — in-agent, from mastra_ai_spans (${options.agentReps} rep(s), paced ${REQUEST_INTERVAL_MS} ms)`,
      );
      write(
        '  Real model calls. Serial and paced: a parallel run measures the',
      );
      write('  provider’s rate limiter and reports it as a result.');
      write();

      const nativeRun = await runAgentArm('native', {}, options.agentReps);
      const mcpRun = await runAgentArm('mcp', selected, options.agentReps);

      pool = createSpanPool(resolveMastraStorageUrl(config));
      tokenLines = await reportSpans(
        pool,
        nativeRun,
        mcpRun,
        AGENT_PROMPTS.length * options.agentReps,
      );
    }

    // ── artifacts ──────────────────────────────────────────────────────────
    await writeArtifacts(samples, parity, tokenLines, options);
  } finally {
    await client.disconnect();
    await pool?.end();
  }
}

/** Reads both arms' spans and prints the token comparison. */
async function reportSpans(
  pool: Pool,
  nativeRun: AgentArmResult,
  mcpRun: AgentArmResult,
  expectedTurns: number,
): Promise<string[]> {
  const lines: string[] = [];
  let degraded = false;

  for (const run of [nativeRun, mcpRun]) {
    const toolSpans = await readToolSpans(pool, run.threadIds);
    const modelSpans = await readModelSpans(pool, run.threadIds);

    const durations = toolSpans
      .filter((span) => !spanFailed(span) && span.durationMs !== null)
      .map((span) => span.durationMs as number);

    // The first generation of each turn is the one whose prompt carries the
    // tool definitions and nothing else; later steps also carry the tool's
    // result, which is not what is being priced.
    const firstPerThread = new Map<string, number>();

    for (const span of modelSpans) {
      const tokens = span.usage?.inputTokens;

      if (
        span.threadId &&
        tokens !== undefined &&
        !firstPerThread.has(span.threadId)
      ) {
        firstPerThread.set(span.threadId, tokens);
      }
    }

    const inputTokens = [...firstPerThread.values()];

    // The static half of the token measurement: the tool definitions the span
    // records as having been handed to the model, serialised. Compared against
    // the measured `inputTokens` this yields the chars-per-token ratio the
    // repository's own `estimateTokens` heuristic assumes — see the report.
    const definitions = modelSpans.find((span) => span.tools !== null)?.tools;
    const toolCount = Array.isArray(definitions) ? definitions.length : 0;
    const toolChars = definitions ? JSON.stringify(definitions).length : 0;
    // Which tool the model chose, not just how many it called. In the MCP arm
    // both `convert_currency` and `frankfurter_convert` are in the set, and
    // which one wins is the measured form of the decision not to ship the twin.
    const chosen = [...new Set(toolSpans.map((span) => span.entityId ?? '?'))];
    const spanTypes = [...new Set(toolSpans.map((span) => span.spanType))];

    // **A turn can fail without failing.** `agent.stream()` returns before the
    // provider is called, so a 429 surfaces *inside* the stream — the drain
    // loop swallows it, `errors` stays 0, and the thread simply records no
    // usable generation. Counting threads would therefore report a clean run
    // that measured a quota. The sample that matters is how many turns produced
    // a token figure, so that is what is checked.
    if (inputTokens.length < expectedTurns) {
      degraded = true;
    }

    report(
      `${run.arm}: turns`,
      `${inputTokens.length}/${expectedTurns} usable, ${run.errors} threw`,
      inputTokens.length === expectedTurns,
    );
    report(
      `${run.arm}: tool spans`,
      toolSpans.length === 0
        ? 'none — the model answered without calling a tool'
        : `${toolSpans.length} × ${chosen.join(', ')} ` +
            `(${spanTypes.join(', ')}), median ${ms(median(durations))}`,
    );
    report(
      `${run.arm}: tool definitions in prompt`,
      `${toolCount} tools, ${toolChars} chars serialised`,
    );
    report(
      `${run.arm}: prompt tokens`,
      inputTokens.length === 0
        ? 'no usage recorded'
        : `median ${median(inputTokens)} over ${inputTokens.length} turn(s)`,
    );

    if (run.discriminatorThreadId) {
      const spans = await readToolSpans(pool, [run.discriminatorThreadId]);

      // Kept out of the token comparison; its only job is to show that an MCP
      // tool really does record as `mcp_tool_call` end to end, rather than that
      // being inferred from the `mcpMetadata` flag on the tool object.
      report(
        'discriminator turn',
        spans.length === 0
          ? 'no tool span — the model declined to call it'
          : spans
              .map((span) => `${span.entityId ?? '?'} → ${span.spanType}`)
              .join(', '),
        spans.some((span) => span.spanType === 'mcp_tool_call'),
      );
    }

    lines.push(
      `${run.arm},${run.threadIds.length},${toolSpans.length},` +
        `${chosen.join('|')},${spanTypes.join('|')},` +
        `${median(durations) ?? ''},${toolCount},${toolChars},` +
        `${median(inputTokens) ?? ''}`,
    );
  }

  // The comparison the two rows exist for, stated rather than left to the
  // reader: both arms answered identical prompts with identical native tools,
  // so every difference belongs to the one extra tool.
  //
  // **Suppressed outright when the run was degraded**, rather than published
  // with a caveat. A median over one turn against a median over two is not a
  // smaller sample of the same quantity, it is a different quantity — the first
  // version of this reporter printed "0.66 chars per token" from exactly that
  // mismatch, marked it with a tick, and looked entirely plausible. `eval:scope`
  // records the same class of mistake against the same provider's rate limiter.
  if (degraded) {
    write();
    write(
      `  WARNING: at least one arm produced fewer than ${expectedTurns} usable`,
    );
    write(
      '  turns, so the token comparison is withheld. The cause is almost always',
    );
    write(
      '  the free tier: gemini-3.6-flash allows 5 requests a minute and 20 a day.',
    );
    write('  Re-run when the daily quota resets.');
    failed = true;

    return lines;
  }

  const [nativeLine, mcpLine] = lines;

  if (nativeLine && mcpLine) {
    const field = (line: string, index: number) =>
      Number(line.split(',')[index] ?? '0');
    const charsDelta = field(mcpLine, 7) - field(nativeLine, 7);
    const tokensDelta = field(mcpLine, 8) - field(nativeLine, 8);

    report(
      'cost of the one MCP tool',
      `+${charsDelta} chars → +${tokensDelta} prompt tokens per turn`,
    );

    if (charsDelta > 0 && tokensDelta > 0) {
      // Worth surfacing loudly: `estimateTokens` in `verify:mapbox` and
      // `verify:mcp-server` assumes 4 chars per token, and every token figure
      // this project has published so far rests on it. A serialised tool
      // definition is JSON — braces, quotes and colons, each its own token —
      // so it is far denser than prose, and those figures are underestimates.
      report(
        'chars per token, measured',
        `${(charsDelta / tokensDelta).toFixed(2)} ` +
          `(the estimateTokens heuristic assumes 4.00 — see the report)`,
      );
    }
  }

  return lines;
}

/**
 * Writes the results into `docs/eval/`, which is where the thesis reads them.
 *
 * Both a markdown table and a CSV: the table is what goes into the results
 * chapter, the CSV is what makes the numbers re-analysable without re-running a
 * network-bound experiment whose inputs change daily.
 */
async function writeArtifacts(
  samples: Sample[],
  parity: Map<string, ArmResult[]>,
  tokenLines: string[],
  options: Options,
): Promise<void> {
  // `dist/scripts/` at run time, so three levels up is the repository root.
  const root = join(dirname(process.argv[1] ?? '.'), '..', '..', '..');
  const dir = join(root, 'docs', 'eval');
  const stamp = new Date().toISOString();

  await mkdir(dir, { recursive: true });

  const csv = [
    'layer,case,arm,phase,elapsed_ms,ok',
    ...samples.map(
      (s) =>
        `1,${s.caseId},${s.arm},${s.phase},${s.elapsedMs.toFixed(3)},${s.ok}`,
    ),
    '',
    'layer,arm,turns,tool_spans,tools_chosen,span_types,tool_median_ms,' +
      'tool_defs,tool_def_chars,prompt_tokens_median',
    ...tokenLines.map((line) => `2,${line}`),
    '',
    'layer,case,native_result,mcp_result,native_rate_date,native_ok,mcp_ok',
    ...[...parity.entries()].map(([id, [native, mcp]]) => {
      const n = native as ArmResult;
      const m = mcp as ArmResult;
      return `3,${id},${n.result ?? ''},${m.result ?? ''},${n.date ?? ''},${n.ok},${m.ok}`;
    }),
  ].join('\n');

  await writeFile(join(dir, 'native-vs-mcp.csv'), `${csv}\n`, 'utf8');

  const rows = (phase: Sample['phase']) =>
    summarise(samples, phase)
      .map(
        (row) =>
          `| ${row.arm} | ${row.n} | ${ms(row.median)} | ${ms(row.p95)} | ${ms(row.min)} | ${row.failures} |`,
      )
      .join('\n');

  const markdown = `<!-- Generated by \`npm run eval:mcp\`. Do not hand-edit. -->

# Native REST vs MCP — measured results

- **Run:** ${stamp}
- **Repetitions:** ${options.reps} per case per arm (layer 1), ${options.agentReps} per prompt per arm (layer 2)
- **Cases:** ${CURRENCY_EVAL_SET.length} (\`src/mcp/eval/currency-eval-set.ts\`)
- **Upstream:** Frankfurter v2, reached as REST (\`api.frankfurter.dev/v2/rates\`) and over MCP (\`${FRANKFURTER_URL}\`)

The methodology, and why latency is measured at the tool boundary rather than
across a whole agent turn, is [ADR-0004](../adr/0004-measure-mcp-overhead-at-the-tool-boundary.md).

## Layer 1 — transport, cold

| arm | n | median | p95 | min | failed |
|---|---|---|---|---|---|
${rows('cold')}

## Layer 1 — transport, warm

| arm | n | median | p95 | min | failed |
|---|---|---|---|---|---|
${rows('warm')}

\`mcp\` is the tool as the agent receives it, through \`wrapMcpTools\`;
\`mcp-raw\` is the same tool straight off \`MCPClient\`. The difference between
them is this project's wrapper, not MCP.

## Layer 2 — in-agent, from \`mastra_ai_spans\`

\`\`\`
arm,turns,tool_spans,tools_chosen,span_types,tool_median_ms,tool_defs,tool_def_chars,prompt_tokens_median
${tokenLines.join('\n') || '(skipped)'}
\`\`\`

Both arms answer the **same** prompts with the **same** native tools, and differ
only in whether \`frankfurter_convert\` is in the resolved set. So every
difference in the row above belongs to that one tool, and
\`prompt_tokens_median\` is counted by the provider's own tokeniser rather than
estimated from string lengths.

\`tool_def_chars\` is the serialised \`attributes.tools\` the span records — the
definitions actually handed to the model, after \`@mastra/mcp\` converted the
advertised JSON Schema. Dividing the two deltas gives the real chars-per-token
ratio for a tool definition, which is the number this repository's
\`estimateTokens\` helper approximates as 4.

## Layer 3 — parity

| case | native | mcp | Δ | native rate date |
|---|---|---|---|---|
${[...parity.entries()]
  .map(([id, [native, mcp]]) => {
    const n = native as ArmResult;
    const m = mcp as ArmResult;
    const delta =
      n.result !== null && m.result !== null
        ? (m.result - n.result).toFixed(4)
        : '—';
    return `| ${id} | ${n.result?.toFixed(2) ?? '—'} | ${m.result?.toFixed(2) ?? '—'} | ${delta} | ${n.date ?? '—'} |`;
  })
  .join('\n')}

Raw samples: [\`native-vs-mcp.csv\`](native-vs-mcp.csv).
`;

  await writeFile(join(dir, 'native-vs-mcp.md'), markdown, 'utf8');

  section('Artifacts');
  report('results table', join('docs', 'eval', 'native-vs-mcp.md'));
  report('raw samples', join('docs', 'eval', 'native-vs-mcp.csv'));
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`eval:mcp failed: ${String(error)}\n`);
    console.dir(error, { depth: 5 });
    failed = true;
  })
  .finally(() => {
    write();
    process.exitCode = failed ? 1 : 0;
  });
