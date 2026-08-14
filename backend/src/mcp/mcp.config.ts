import type { MastraMCPServerDefinition } from '@mastra/mcp';

import type { AppConfiguration } from '../config';
import {
  FRANKFURTER_SERVER_NAME,
  FRANKFURTER_TOOLS,
  FRANKFURTER_URL,
  MAPBOX_PACKAGE,
  MAPBOX_SERVER_NAME,
  MAPBOX_TOOLS,
  MCP_CONNECT_TIMEOUT_MS,
} from './mcp.constants';
import type { McpToolSet } from './mcp.types';

/**
 * The MCP servers this application connects to, as `MCPClient` wants them.
 *
 * Kept apart from `McpService` so the definitions can be asserted without
 * constructing a client — which is the only way to test them, since `MCPClient`
 * refuses to be built twice with the same configuration.
 */

/**
 * The stdio arm of `MastraMCPServerDefinition`.
 *
 * Derived with `Extract` rather than imported, because `@mastra/mcp` re-exports
 * only the union from its entry point — `StdioServerDefinition` itself lives in
 * `dist/client/types.js`, which the package's `exports` map does not expose.
 * Deriving it keeps this file off a path that is not part of the public API.
 *
 * It also has to be the *arm*, not the union: the two are mutually exclusive by
 * construction (`url?: never` on one side, `command?: never` on the other), so a
 * function returning the union cannot be assigned a stdio object built by
 * spreading in overrides.
 */
type StdioServer = Extract<MastraMCPServerDefinition, { command: string }>;

/**
 * The HTTP arm of `MastraMCPServerDefinition`, derived for the same two reasons
 * the stdio arm is: `HttpServerDefinition` is not re-exported from the package
 * entry point, and the union's two arms are mutually exclusive by construction
 * (`command?: never` here, `url?: never` there), so a function returning the
 * union could not be assigned an HTTP object built by spreading in overrides.
 */
type HttpServer = Extract<MastraMCPServerDefinition, { url: URL }>;

/**
 * Per-server substitutions, for tests and for the stage 4 measurement.
 *
 * The `frankfurter` arm is the one that carries a real transport seam:
 * `fetch?: MastraFetchLike` exists on the HTTP arm alone
 * (`@mastra/mcp/dist/client/types.d.ts`, where the stdio arm declares
 * `fetch?: never`), which is what lets a **real `MCPClient`** run inside
 * `npm test` with no network. stdio has no equivalent, which is why stage 1's
 * Mapbox seam had to be one level up, at `McpToolLoader`.
 */
export interface McpServerOverrides {
  mapbox?: Partial<StdioServer>;
  frankfurter?: Partial<HttpServer>;
}

/**
 * The Mapbox server, over stdio.
 *
 * **On the token and the subprocess environment.** `@mastra/mcp` hands the
 * child `{ ...getDefaultEnvironment(), ...env }` unconditionally — there is no
 * way to opt out, and `inheritDefaultEnv` (which plan 03 §5 names) does not
 * exist in 1.15.0. What that default *is*, though, makes the omission
 * harmless: it is the MCP SDK's fixed OS whitelist — `PATH`, `TEMP`,
 * `USERPROFILE`, `APPDATA`, `SYSTEMROOT` and a handful more on Windows — and no
 * application secret is on it. Not the Google API key, not `DATABASE_URL`,
 * neither JWT secret, and not this token either. So the subprocess receives the
 * OS essentials plus exactly one variable we chose to give it.
 *
 * The token arrives as a parameter from validated configuration rather than
 * from `process.env`, which is what makes "passed explicitly" structural: this
 * file could not read the ambient environment even by accident
 * (`process-env-boundary.spec.ts` would fail).
 *
 * **`onToolError: 'return'`** because the default is `'throw'`, and a throw from
 * a tool inside a streaming turn truncates the user's reply — it can never
 * become an error envelope, since the response has already begun
 * (CLAUDE.md §4.5.17, §4.5.39). Note this setting is necessary but *not*
 * sufficient: it only intercepts a well-formed result carrying `isError`, while
 * transport failures, timeouts and aborts still reject out of `execute`. The
 * wrapper in `../agent/tools/mcp-tools` is what actually closes that hole.
 *
 * **`forwardInstructions: false`** is the library default, and is stated anyway
 * because it is a named security control rather than a preference: it keeps a
 * third-party server's `instructions` string out of our system prompt, which is
 * the cheapest possible tool-poisoning vector. Plan 03 stage 6 cites it.
 *
 * **No `capabilities`**, so elicitation is not advertised. Mapbox's own search
 * and directions tools call `elicitInput()` on an ambiguous query, and a
 * half-supported elicitation is worse than none: this project has no way to
 * surface a form during a live chat turn (plan 03 §4.5), so the honest posture
 * is to not claim the capability and let the server take its fallback path.
 *
 * **`stderr: 'ignore'`, and it must not be `'pipe'` here.** `'pipe'` was the
 * first choice, to keep the subprocess from scribbling across our pino output
 * and to let `verify:mapbox` read it. It hangs: a pipe nothing reads fills its
 * OS buffer and blocks the writer, and it keeps a readable stream open that
 * holds the event loop after `disconnect()`. Nothing in the application ever
 * drains this stream, so the only safe values are ones that need no reader.
 * `'ignore'` over the library default `'inherit'` because the child's stderr is
 * noise we do not consume, and interleaving it with structured pino output
 * would corrupt the log stream. Connect failures still surface: they come back
 * through `listToolsWithErrors()` with a message. `verify:mapbox` overrides
 * this to `'pipe'` and drains it immediately, which is the only context where
 * there is a reader.
 */
export function buildMapboxServer(
  token: string,
  overrides: Partial<StdioServer> = {},
): StdioServer {
  return {
    command: 'npx',
    args: ['-y', MAPBOX_PACKAGE],
    env: { MAPBOX_ACCESS_TOKEN: token },
    stderr: 'ignore',
    timeout: MCP_CONNECT_TIMEOUT_MS,
    onToolError: 'return',
    forwardInstructions: false,
    enableServerLogs: false,
    ...overrides,
  };
}

/**
 * The Frankfurter server, over Streamable HTTP.
 *
 * **Not registered by `buildMcpServers`, deliberately — this is a measurement
 * instrument, not a capability.** The agent already converts currency through
 * the native `convert_currency` tool, and the MCP twin is strictly worse at it:
 * `convert` answers `{ amount, currency }` pre-rounded to the target's minor
 * units, with no way to say that the rate it used is from an earlier date than
 * the one asked for. The native tool reports exactly that (§4.5.44), because
 * Frankfurter rolls back over weekends and holidays and a silently stale figure
 * is worse than a labelled one. Shipping both would put two tools for one job in
 * every prompt, cost every user the twin's description on every turn, and leave
 * the model to pick between them arbitrarily — which would also destroy the
 * experiment, since the point is to control which path a conversion takes.
 *
 * So the stage 4 harness builds this definition into its own `MCPClient` and
 * injects the resulting tool through the same `McpToolLoader` seam the agent
 * already takes. Production's server registry is untouched, and a checkout with
 * no Mapbox token still constructs no MCP client at all.
 *
 * **On the two timeouts.** `timeout` is `@mastra/mcp`'s single number for both
 * `connect()` and every `callTool`; `connectTimeout` is HTTP-only and defaults
 * to 3 000 ms — it is the window in which the client tries Streamable HTTP and
 * falls back to SSE. Both are stated rather than defaulted because the stage 4
 * measurement reports cold and warm calls separately, and the negotiation window
 * is inside the cold number. Note that `allowedHosts`, which plan 03 §5 lists
 * for this arm, **does not exist** in 1.15.0 — the same class of drift as
 * `inheritDefaultEnv` on the stdio arm.
 *
 * `onToolError`, `forwardInstructions`, `enableServerLogs` and the absent
 * `capabilities` carry the same reasoning as the Mapbox definition above.
 */
export function buildFrankfurterServer(
  overrides: Partial<HttpServer> = {},
): HttpServer {
  return {
    url: new URL(FRANKFURTER_URL),
    timeout: MCP_CONNECT_TIMEOUT_MS,
    onToolError: 'return',
    forwardInstructions: false,
    enableServerLogs: false,
    ...overrides,
  };
}

/**
 * Every configured MCP server, or none.
 *
 * Returns `{}` when no Mapbox token is configured, which is what makes the
 * degraded mode fall out of configuration rather than out of a branch: no
 * server is registered, `listTools()` finds nothing, and `withToolGuidance`
 * stops telling the model it can read maps.
 *
 * Takes `AppConfiguration` rather than reading the environment, so the whole
 * decision is testable from a constructed config object.
 */
export function buildMcpServers(
  config: AppConfiguration,
  overrides: McpServerOverrides = {},
): Record<string, MastraMCPServerDefinition> {
  const token = config.mcp.mapboxToken;

  if (!token) {
    return {};
  }

  return {
    [MAPBOX_SERVER_NAME]: buildMapboxServer(token, overrides.mapbox),
  };
}

/** What the allowlist matched, and what it expected but did not find. */
export interface ToolSelection {
  /** The allowlisted tools, still under their namespaced keys. */
  tools: McpToolSet;
  /**
   * Allowlisted names the server never advertised.
   *
   * Reported rather than ignored because the failure it catches is silent: a
   * mistyped or renamed tool name simply produces a smaller agent, and the only
   * symptom is the model declining to do something it used to do.
   */
  missing: string[];
}

/**
 * Narrows a server's advertised tools to an allowlist.
 *
 * Matches on the **namespaced** key `${serverName}_${toolName}`, because that is
 * how `MCPClient.listTools()` returns them and — more importantly — that is the
 * name Mastra will put on the wire and into the transcript (§4.5.40). Matching
 * on the bare name and re-keying would silently rename the tools.
 *
 * Pure, so an allowlist can be asserted against a fixture without a client.
 */
export function selectAllowedTools(
  serverName: string,
  allowlist: readonly string[],
  advertised: McpToolSet,
): ToolSelection {
  const tools: McpToolSet = {};
  const missing: string[] = [];

  for (const name of allowlist) {
    const key = `${serverName}_${name}`;
    const tool = advertised[key];

    if (tool) {
      tools[key] = tool;
    } else {
      missing.push(key);
    }
  }

  return { tools, missing };
}

/** The production selection: the four allowlisted Mapbox tools. */
export function selectMapboxTools(advertised: McpToolSet): ToolSelection {
  return selectAllowedTools(MAPBOX_SERVER_NAME, MAPBOX_TOOLS, advertised);
}

/** The stage 4 selection: `frankfurter_convert` and nothing else. */
export function selectFrankfurterTools(advertised: McpToolSet): ToolSelection {
  return selectAllowedTools(
    FRANKFURTER_SERVER_NAME,
    FRANKFURTER_TOOLS,
    advertised,
  );
}
