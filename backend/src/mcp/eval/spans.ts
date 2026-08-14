import { Pool } from 'pg';

/**
 * Reading `mastra_ai_spans` back out, for the native-vs-MCP measurement.
 *
 * **Nothing in `src/` has ever read this table before.** It is Mastra's, it is
 * created by `storage.init()` rather than by a Drizzle migration, and
 * `src/database/__tests__/mastra-boundary.spec.ts` forbids the schema from
 * declaring it. The two e2e specs that inspect it do so with raw SQL through
 * the test harness's Drizzle handle, which `test/support/test-app.ts` records as
 * "the intended way, not a loophole". This module is the same move for a script:
 * raw SQL, its own pool, and deliberately placed under `src/mcp/` rather than
 * `src/database/` so the boundary spec's scan is unaffected and stays meaningful.
 *
 * **Two facts about the table shape drive everything here.**
 *
 * There is no duration column. Latency is `endedAt - startedAt`, at the
 * millisecond resolution a `Date` gives — which is why the harness *also* times
 * calls with `performance.now()` and treats the span figure as the corroborating
 * number rather than the headline one.
 *
 * And tool spans carry no token usage. `AIBaseAttributes` has only
 * `internalUsage`, a roll-up for filtered descendants; the real figures live on
 * `model_generation` spans, in `attributes.usage`. So the token half of the
 * measurement is a *different query against a different span type*, not another
 * column on the same row — which is the whole reason the measurement is
 * two-layered rather than one loop.
 *
 * Column identifiers are quoted camelCase (`"spanType"`, `"startedAt"`), except
 * `name` and `attributes`, which are lower-case. Getting that wrong produces a
 * SQL syntax error rather than an empty result, so it fails loudly.
 */

/**
 * The two span types a tool call can produce.
 *
 * **`mcp_tool_call` is the discriminator the whole experiment rests on.**
 * `@mastra/core` chooses between these purely on whether the tool carries
 * `mcpMetadata` (`dist/utils-CCbB2dG1.js:444`), which `@mastra/mcp` stamps on
 * every tool it builds. So the native arm and the MCP arm separate themselves,
 * with no name matching and no bookkeeping on our side — and
 * `attributes.mcpServer` says which server, which matters once there is more
 * than one.
 *
 * Note that a spec substituting a plain `createTool` fake for an MCP tool
 * produces `tool_call`, not `mcp_tool_call`; only a tool that really came
 * through `MCPClient` carries the metadata. That is why any query here accepts
 * both and reports which it found.
 */
export const TOOL_SPAN_TYPES = ['tool_call', 'mcp_tool_call'] as const;

export interface ToolCallSpan {
  spanType: (typeof TOOL_SPAN_TYPES)[number];
  /** The tool's record key — `convert_currency` or `frankfurter_convert`. */
  name: string;
  entityId: string | null;
  threadId: string | null;
  /** `endedAt - startedAt`, in milliseconds. Null while a span is unfinished. */
  durationMs: number | null;
  /** `mcpServer` for an MCP span; `toolType` for a native one. */
  attributes: Record<string, unknown> | null;
  input: unknown;
  output: unknown;
  error: unknown;
}

export interface ModelGenerationSpan {
  threadId: string | null;
  durationMs: number | null;
  /** `{ inputTokens, outputTokens, … }` — the measured half of D3. */
  usage: {
    inputTokens?: number;
    outputTokens?: number;
  } | null;
  /**
   * The tool definitions handed to the model for this generation.
   *
   * Mastra's own description: "Definitions of the tools made available to the
   * model for this generation." This is the *static* half of the token
   * measurement, and it is better than counting characters off our own source,
   * because it is what actually went over the wire after schema conversion.
   */
  tools: unknown;
}

/** A pool for reading spans, separate from Mastra's own. */
export function createSpanPool(connectionString: string): Pool {
  // Small on purpose: this is a script issuing a handful of reads, not a
  // service. A large pool here would only add connections for the database to
  // hold open while the harness sits in its pacing sleep.
  return new Pool({ connectionString, max: 2 });
}

/**
 * Every tool-call span belonging to a set of threads.
 *
 * Thread ids are the only handle into this table from outside Mastra, and the
 * harness knows them because it created the threads.
 */
export async function readToolSpans(
  pool: Pool,
  threadIds: readonly string[],
): Promise<ToolCallSpan[]> {
  if (threadIds.length === 0) {
    return [];
  }

  const { rows } = await pool.query<ToolCallSpan>(
    `select "spanType",
            name,
            "entityId",
            "threadId",
            extract(epoch from ("endedAt" - "startedAt")) * 1000 as "durationMs",
            attributes,
            input,
            output,
            error
       from mastra_ai_spans
      where "threadId" = any($1::text[])
        and "spanType" = any($2::text[])
      order by "startedAt" asc`,
    [threadIds, [...TOOL_SPAN_TYPES]],
  );

  // `extract(epoch …)` comes back as a numeric, which node-postgres hands over
  // as a string to avoid losing precision. Coerced once here so no caller has
  // to remember, and so a null stays a null rather than becoming NaN.
  return rows.map((row) => ({
    ...row,
    durationMs: row.durationMs === null ? null : Number(row.durationMs),
  }));
}

/** Every model-generation span belonging to a set of threads. */
export async function readModelSpans(
  pool: Pool,
  threadIds: readonly string[],
): Promise<ModelGenerationSpan[]> {
  if (threadIds.length === 0) {
    return [];
  }

  const { rows } = await pool.query<{
    threadId: string | null;
    durationMs: string | null;
    usage: ModelGenerationSpan['usage'];
    tools: unknown;
  }>(
    `select "threadId",
            extract(epoch from ("endedAt" - "startedAt")) * 1000 as "durationMs",
            attributes -> 'usage' as usage,
            attributes -> 'tools' as tools
       from mastra_ai_spans
      where "threadId" = any($1::text[])
        and "spanType" = 'model_generation'
      order by "startedAt" asc`,
    [threadIds],
  );

  return rows.map((row) => ({
    threadId: row.threadId,
    durationMs: row.durationMs === null ? null : Number(row.durationMs),
    usage: row.usage,
    tools: row.tools,
  }));
}

/**
 * Whether a tool span reports a *logical* failure.
 *
 * **A failed call does not produce a failed span, and this is the trap the
 * wrapper's own comment warns about.** Both tool families here are built under
 * the rule that a tool never throws — a throw inside a reply that has already
 * begun streaming truncates it and can never become an error envelope — so an
 * upstream failure comes back as an ordinary return value, `{ ok: false,
 * reason }`, and the span records `success: true` because nothing went wrong as
 * far as Mastra is concerned. Reading `attributes.success` alone would score a
 * run of refusals as a clean sweep.
 *
 * So the payload is what is inspected, with the span's own error kept as a
 * second signal for the case where something really did throw.
 */
export function spanFailed(span: ToolCallSpan): boolean {
  if (span.error != null) {
    return true;
  }

  const output = span.output;

  return (
    typeof output === 'object' &&
    output !== null &&
    (output as { ok?: unknown }).ok === false
  );
}

/** Median of a sample, or null when it is empty. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
    : (sorted[middle] as number);
}

/**
 * The p-th percentile of a sample, by nearest rank.
 *
 * Nearest rank rather than linear interpolation, deliberately: the samples here
 * are small (tens of calls), and interpolating between two measured latencies
 * invents a number that was never observed. Nearest rank always reports a real
 * measurement, which is the honest choice when N is this size — and it is what
 * "p95" means in the source most readers will assume.
 */
export function percentile(
  values: readonly number[],
  p: number,
): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);

  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] as number;
}
