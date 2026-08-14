import type { ToolAction, ToolExecutionContext } from '@mastra/core/tools';

// Deep imports rather than the `../../mcp` barrel, deliberately: the barrel
// exports `McpModule`, which pulls `MCPClient` and its transports into every
// module that touches a tool. These two files are plain constants and types,
// and keeping the dependency that narrow keeps the agent's unit specs from
// loading an MCP client they never use.
import {
  MAPBOX_CALLS_PER_TURN,
  MCP_TOOL_TIMEOUT_MS,
  callBudgetFor,
  serverNameOf,
  serviceLabelFor,
} from '../../mcp/mcp.constants';
import type { McpToolSet } from '../../mcp/mcp.types';
import { UpstreamError, describeUpstreamFailure } from './http';
import { emitProgress } from './progress';

/**
 * What it takes to let an MCP tool run inside a streaming chat turn.
 *
 * **The problem is not politeness, it is that an MCP tool throws.** Every native
 * tool in this project catches its own failures and returns `{ ok: false,
 * reason }`, because a throw inside a response that has already begun streaming
 * truncates the user's reply and can never produce the error envelope —
 * `AllExceptionsFilter` returns early once `headersSent` (CLAUDE.md §4.5.17,
 * §4.5.39). Tools that arrive over MCP were not written under that rule.
 *
 * `@mastra/mcp` offers `onToolError: 'return'`, and it is set on the server
 * definition, but reading the implementation shows it is not enough. At
 * `@mastra/mcp/dist/index.js:32307` the check is:
 *
 * ```js
 * const res = await this.client.callTool(…);        // ← can reject
 * if (res.isError && this.onToolError === "throw") { … }
 * ```
 *
 * The setting only intercepts a *well-formed result that already came back*.
 * The `await` above it rejects on transport failure, on the request timeout and
 * on abort, and that rejection propagates straight out of `execute`. So an MCP
 * tool can throw mid-stream no matter how the server is configured, and this
 * wrapper is the thing that closes it.
 *
 * Two smaller traps handled here for the same reason:
 *
 * - **`structuredContent` suppresses the error flag.** The `return
 *   res.structuredContent` branch sits *after* the `isError` check, so under
 *   `'return'` a failed call that carries structured output arrives looking
 *   like a success. Normalised below.
 * - **One timeout covers two jobs.** `@mastra/mcp` passes its single `timeout`
 *   to both `connect()` and every `callTool`. A value large enough for a cold
 *   `npx` download would let a hung call hold a reply open for a minute, so the
 *   per-call deadline is imposed here instead.
 */

/**
 * How many MCP calls remain in this turn.
 *
 * Deliberately not a class and not stateful beyond a counter.
 */
export interface McpCallBudget {
  /** Consumes one call. `false` once the budget is spent. */
  take(): boolean;
  readonly limit: number;
  readonly used: number;
}

export function createCallBudget(
  limit: number = MAPBOX_CALLS_PER_TURN,
): McpCallBudget {
  let used = 0;

  return {
    take() {
      if (used >= limit) {
        return false;
      }

      used += 1;
      return true;
    },
    get limit() {
      return limit;
    },
    get used() {
      return used;
    },
  };
}

/**
 * One budget per conversational turn **per server**, keyed by the turn's
 * `RequestContext`.
 *
 * **This is the third design, and the first two were each wrong in a way only a
 * run could show.** The budget began as a closure created inside the agent's
 * dynamic `tools` function, on the reading that Mastra resolves that field once
 * per `agent.stream()` — `prepare-tools-step` is a single step of the
 * prepare-stream workflow, which is what the bundle looks like. It is not what
 * happens: the field is resolved **per model step**, so a three-step turn built
 * three tool sets and handed each one a fresh budget of six. The cap bounded a
 * step and nothing else, which for a looping agent is no cap at all.
 * `test/agent-mcp-tool-turn.e2e-spec.ts` drives three calls against a budget of
 * two and is what caught it.
 *
 * The second design fixed that by keying on the `RequestContext` alone, which
 * was right while Mapbox was the only server and wrong the moment a second one
 * appeared: every MCP tool in the turn drew on one counter, so a currency
 * conversion would spend a map lookup. The two servers have unrelated cost
 * models — Mapbox bills per call with no hard cap, Frankfurter is free and
 * keyless — so one number could not be correct for both. Hence the inner map,
 * keyed by server name.
 *
 * `RequestContext` is the right outer key because it is exactly one turn's worth
 * of identity: `createAgentRequestContext(user)` builds one per HTTP request in
 * `ChatController` and hands it to `agent.stream()`, and Mastra threads that
 * same instance down to every tool execution in the run.
 *
 * A `WeakMap` so nothing accumulates — the entry dies with the context, which
 * dies with the request. And the counter stays *outside* the context rather
 * than inside it, because `RequestContext.serializeForSpan()` writes its values
 * into every `mastra_ai_spans` row (§4.5.31), and a call counter is not
 * something to persist with every trace.
 */
const turnBudgets = new WeakMap<object, Map<string, McpCallBudget>>();

/**
 * The budget for this turn and this server, created on first use.
 *
 * Falls back to `fallback` when there is no `RequestContext` at all — a tool
 * executed outside a turn, which in practice means a unit spec or the stage 4
 * measurement harness, both of which supply their own counter.
 */
function budgetForTurn(
  requestContext: object | undefined,
  serverName: string,
  limit: number,
  fallback: McpCallBudget,
): McpCallBudget {
  if (!requestContext) {
    return fallback;
  }

  let perServer = turnBudgets.get(requestContext);

  if (!perServer) {
    perServer = new Map<string, McpCallBudget>();
    turnBudgets.set(requestContext, perServer);
  }

  const existing = perServer.get(serverName);

  if (existing) {
    return existing;
  }

  const budget = createCallBudget(limit);
  perServer.set(serverName, budget);

  return budget;
}

/**
 * What a wrapped tool returns when it could not do its job.
 *
 * The same two fields the native tools use, so the model sees one convention
 * across every tool it has, and so an eval harness reading `mastra_ai_spans` can
 * tell a failed call from a successful one — which stage 4 needs, because a
 * wrapper that catches makes every call look successful to the span recorder
 * unless the payload says otherwise.
 */
export interface McpToolFailure {
  ok: false;
  reason: string;
}

const failure = (reason: string): McpToolFailure => ({ ok: false, reason });

/**
 * Turns whatever an MCP call threw into the vocabulary the native tools use.
 *
 * The point is that a user should not be able to tell from the wording whether
 * Open-Meteo or Mapbox was the thing that failed. So the error is classified
 * onto the existing `UpstreamFailureKind` union and handed to
 * `describeUpstreamFailure`, rather than growing a second family of sentences.
 *
 * **A caller-abort is rethrown**, exactly as `requestJson` rethrows it: the
 * client hung up, there is nobody left to read a polite explanation, and
 * converting it into a tool result would have the model narrate a failure to an
 * empty socket.
 *
 * The `http` branch is narrow on purpose. MCP carries an upstream failure as
 * *text content*, not as a status code, so a Mapbox 429 is not reliably
 * distinguishable from any other refusal by the time it reaches here. Claiming
 * more precision than the transport gives would produce confident wrong
 * sentences; `verify:mapbox` prints raw error shapes so this can be tightened
 * against evidence rather than against a guess.
 *
 * **`service` used to be the literal string `'map'`**, which was true while
 * Mapbox was the only MCP server and became a lie the moment a currency server
 * appeared: a failed conversion would have told the user the map service could
 * not answer. It is now resolved from the tool's server prefix, and for
 * Frankfurter it resolves to `'exchange rate'` — the same word the *native*
 * `convert_currency` tool already passes to `describeUpstreamFailure`. So the
 * two arms of the stage 4 comparison fail in identical words.
 */
export function classifyMcpError(
  error: unknown,
  callerSignal: AbortSignal | undefined,
  deadline: AbortSignal,
  service: string,
): UpstreamError {
  if (callerSignal?.aborted) {
    throw error;
  }

  if (error instanceof UpstreamError) {
    return error;
  }

  if (deadline.aborted) {
    return new UpstreamError(
      'timeout',
      `the ${service} service did not respond`,
    );
  }

  const status = statusOf(error);

  return status === undefined
    ? new UpstreamError(
        'network',
        `the ${service} service could not be reached`,
      )
    : new UpstreamError(
        'http',
        `the ${service} service responded ${status}`,
        status,
      );
}

/**
 * A per-call deadline: an abort signal, a promise that rejects on it, and a
 * `dispose` that releases the timer.
 *
 * **Why the deadline is raced rather than merely forwarded.** The signal is
 * passed into the underlying call too, and a well-behaved MCP tool honours it —
 * `@mastra/mcp` hands it to `client.callTool`, which aborts the JSON-RPC
 * request. But "well-behaved" is an assumption about somebody else's code, and
 * the thing being protected is how long a person sits watching a half-written
 * reply. Racing makes the bound ours: a tool that ignores its signal is
 * abandoned rather than waited for.
 *
 * `Promise.race` subscribes to both sides, so a rejection arriving after the
 * race has settled is still handled and never becomes an unhandled rejection.
 *
 * **`setTimeout` rather than `AbortSignal.timeout`, and that is not a
 * preference.** `AbortSignal.timeout` gives no handle on its timer, so the
 * timer survives until it fires however quickly the call finished. At six
 * allowed calls a turn that is up to six live eight-second timers per turn
 * holding the event loop — enough that Jest reported "did not exit one second
 * after the test run", which is the polite version of the same problem a
 * process shutting down would hit. An explicit timer can be cleared the moment
 * the call returns.
 */
function createDeadline(
  timeoutMs: number,
  service: string,
): {
  signal: AbortSignal;
  promise: Promise<never>;
  dispose: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const promise = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      'abort',
      () =>
        reject(
          new UpstreamError(
            'timeout',
            `the ${service} service did not respond`,
          ),
        ),
      { once: true },
    );
  });

  return {
    signal: controller.signal,
    promise,
    dispose: () => clearTimeout(timer),
  };
}

/** A status code, if the error happens to carry one. Usually it does not. */
function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const candidate: unknown =
    (error as { statusCode?: unknown }).statusCode ??
    (error as { status?: unknown }).status;

  return typeof candidate === 'number' ? candidate : undefined;
}

/**
 * True for a `CallToolResult` that reported an error.
 *
 * Needed because `onToolError: 'return'` hands the flagged result straight
 * through, and because `structuredContent` can hide the flag entirely — so this
 * looks for it wherever it might survive.
 */
function reportedError(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    (result as { isError?: unknown }).isError === true
  );
}

/** Pulls whatever text an errored MCP result carried, for the model to relay. */
function errorTextOf(result: unknown): string | undefined {
  const content: unknown = (result as { content?: unknown }).content;

  if (!Array.isArray(content)) {
    return undefined;
  }

  const text = content
    .map((part: unknown) =>
      typeof part === 'object' && part !== null
        ? (part as { text?: unknown }).text
        : undefined,
    )
    .filter(
      (value): value is string => typeof value === 'string' && value !== '',
    )
    .join(' ')
    .trim();

  return text === '' ? undefined : text;
}

/**
 * The user-visible wording for one server, built from its service label.
 *
 * Every string here was a Mapbox literal until stage 4, and each one still
 * renders **byte for byte** as it did for `'map'` — the point of the change is
 * that `'exchange rate'` now renders as sensible English too, rather than a
 * currency tool announcing that it is looking at a map.
 *
 * That byte-for-byte requirement is not fussiness: these labels stream to the
 * client as `data-agent-step` chunks, and `test/agent-mcp-tool-turn.e2e-spec.ts`
 * asserts them on the wire. A first draft of this function wrote "Looking *up*
 * the map…", which reads no worse and broke that spec — a reminder that a
 * refactor of a template is still a change to a user-visible string.
 */
function phrasesFor(service: string) {
  const Sentence = service.charAt(0).toUpperCase() + service.slice(1);

  return {
    fetching: `Looking at the ${service}…`,
    done: `${Sentence} data received`,
    failed: `The ${service} lookup failed`,
    refused: `The ${service} service could not answer`,
    capped: `${Sentence} lookup limit reached for this message`,
    overBudget: (limit: number) =>
      `The ${service} service was already consulted ${limit} times for ` +
      'this message, which is the limit. Answer with what is already ' +
      `known, and say that the ${service} lookups were capped.`,
  };
}

export interface WrapMcpToolsOptions {
  /**
   * Calls allowed per turn, overriding the per-server default.
   *
   * Left unset in production, where each server gets its own budget from
   * `callBudgetFor` — the two have unrelated cost models. Set by specs and by
   * the stage 4 harness, which needs a budget larger than any conversational
   * turn would use.
   */
  limit?: number;
  /** Per-call deadline. Defaults to `MCP_TOOL_TIMEOUT_MS`. */
  timeoutMs?: number;
  /**
   * A specific budget, instead of one resolved per turn.
   *
   * For unit specs, which execute a tool with no `RequestContext` and want the
   * counter to be something they can construct and inspect. Production passes
   * nothing and gets the per-turn behaviour.
   */
  budget?: McpCallBudget;
}

/**
 * Wraps every tool in a set so it obeys this project's rules inside a turn.
 *
 * Returns `{ ...tool, execute }`, which is a legitimate Mastra tool rather than
 * a lookalike: `Tool`'s constructor sets its marker as an own enumerable symbol
 * property, so an object spread copies it, and `isMastraTool` accepts the
 * marker as an alternative to `instanceof`. A spec asserts that rather than
 * trusting it, because if it were ever false the symptom would be Mastra
 * silently treating these as Vercel tools and re-validating their output.
 *
 * One budget is shared across every tool **from one server** in the set, and
 * across every model step of the turn. All three halves matter: a budget per
 * tool would not bound a model reaching for three *different* Mapbox tools, a
 * budget per step would not bound a loop — which is the case that actually runs
 * up a bill, and the one the first implementation got wrong — and a budget
 * shared across *servers* would let a free currency lookup spend a paid map
 * lookup, which is what the second implementation did.
 */
export function wrapMcpTools(
  tools: McpToolSet,
  options: WrapMcpToolsOptions = {},
): McpToolSet {
  const timeoutMs = options.timeoutMs ?? MCP_TOOL_TIMEOUT_MS;

  // Used only when a tool runs with no `RequestContext` to key a turn on, and
  // shared per server across this wrapping so the behaviour degrades to a
  // per-wrapping budget rather than to no budget at all.
  const fallbacks = new Map<string, McpCallBudget>();
  const wrapped: McpToolSet = {};

  for (const [key, tool] of Object.entries(tools)) {
    const serverName = serverNameOf(key);
    const limit = options.limit ?? callBudgetFor(serverName);

    let fallback = options.budget ?? fallbacks.get(serverName);

    if (!fallback) {
      fallback = createCallBudget(limit);
      fallbacks.set(serverName, fallback);
    }

    wrapped[key] = wrapMcpTool(key, tool, {
      serverName,
      service: serviceLabelFor(serverName),
      limit,
      timeoutMs,
      explicit: options.budget,
      fallback,
    });
  }

  return wrapped;
}

interface WrappedToolConfig {
  serverName: string;
  service: string;
  limit: number;
  timeoutMs: number;
  /** Overrides the per-turn resolution entirely. */
  explicit?: McpCallBudget;
  fallback: McpCallBudget;
}

function wrapMcpTool(
  key: string,
  tool: ToolAction<any, any, any>,
  config: WrappedToolConfig,
): ToolAction<any, any, any> {
  const { timeoutMs, service } = config;
  const phrases = phrasesFor(service);
  const original = tool.execute?.bind(tool);

  if (!original) {
    return tool;
  }

  return {
    ...tool,
    execute: async (input: unknown, context: ToolExecutionContext) => {
      const writer = context?.writer;

      // Resolved per call, not per wrapping: the wrapping happens once per
      // model *step*, while the budget has to span the whole turn.
      const budget =
        config.explicit ??
        budgetForTurn(
          context?.requestContext,
          config.serverName,
          config.limit,
          config.fallback,
        );

      // Checked before anything else, so an exhausted budget costs no upstream
      // call at all — which is the entire point of having one.
      if (!budget.take()) {
        await emitProgress(writer, {
          tool: key,
          status: 'failed',
          label: phrases.capped,
        });

        return failure(phrases.overBudget(budget.limit));
      }

      await emitProgress(writer, {
        tool: key,
        status: 'fetching',
        label: phrases.fetching,
      });

      const callerSignal = context?.abortSignal;
      const timeout = createDeadline(timeoutMs, service);
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, timeout.signal])
        : timeout.signal;

      try {
        // Raced, not merely forwarded — see `createDeadline`. The signal
        // still goes down so a cooperative tool cancels its request rather
        // than being abandoned to finish into nothing.
        const result: unknown = await Promise.race([
          original(
            input as never,
            {
              ...context,
              abortSignal: signal,
            } as never,
          ),
          timeout.promise,
        ]);

        if (reportedError(result)) {
          await emitProgress(writer, {
            tool: key,
            status: 'failed',
            label: phrases.refused,
          });

          return failure(errorTextOf(result) ?? `${phrases.refused} that.`);
        }

        await emitProgress(writer, {
          tool: key,
          status: 'done',
          label: phrases.done,
        });

        return result;
      } catch (error) {
        // Rethrows a caller abort; everything else becomes a sentence.
        const upstream = classifyMcpError(
          error,
          callerSignal,
          timeout.signal,
          service,
        );

        await emitProgress(writer, {
          tool: key,
          status: 'failed',
          label: phrases.failed,
        });

        return failure(describeUpstreamFailure(upstream, service));
      } finally {
        timeout.dispose();
      }
    },
  } as ToolAction<any, any, any>;
}
