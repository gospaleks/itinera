import type { ToolAction } from '@mastra/core/tools';

/**
 * The tools one or more MCP servers contributed, keyed exactly as
 * `MCPClient.listTools()` keyed them: `${serverName}_${toolName}`.
 *
 * Typed against `ToolAction` rather than the concrete `Tool` class because that
 * is what `ToolsInput` — the type `Agent({ tools })` accepts — is built from,
 * and because a spec's fake needs to satisfy this without constructing a real
 * MCP client.
 */
export type McpToolSet = Record<string, ToolAction<any, any, any>>;

/**
 * How the agent asks for MCP tools.
 *
 * **A function, and asynchronous, because both properties are load-bearing.**
 * Asynchronous: discovering MCP tools means connecting to a server, and for
 * Mapbox that means `npx` spawning a subprocess — which must not happen at boot
 * (it would put a registry download in front of `nest start`, `npm run
 * openapi:export` and every other command that constructs the Nest container).
 * A function: it is resolved inside the agent's dynamic `tools` field, once per
 * turn, so the first chat turn pays the cost and the rest are free.
 *
 * It returns the servers' tools **raw**. Wrapping them — the per-turn budget,
 * the per-call deadline, the never-throw envelope — is
 * `src/agent/tools/mcp-tools.ts`'s job, deliberately: that keeps the wrapper on
 * the real path in every test that substitutes this loader, so a fake loader
 * still exercises everything except the transport.
 *
 * It must not reject. A server that cannot be reached yields fewer tools, never
 * a failed turn.
 */
export type McpToolLoader = () => Promise<McpToolSet>;

/**
 * Injection token for the loader.
 *
 * A token of its own rather than exposing `McpService` directly, so the e2e
 * suite can substitute a loader without constructing an `MCPClient` at all —
 * which matters more than it sounds, because `MCPClient`'s constructor throws
 * when two instances share a configuration and `createTestApp` builds a dozen
 * applications.
 */
export const MCP_TOOL_LOADER = Symbol('MCP_TOOL_LOADER');

/** A loader that contributes nothing. The suite's default, and the no-token path. */
export const emptyMcpToolLoader: McpToolLoader = () => Promise.resolve({});
