import { MCPClient } from '@mastra/mcp';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';

import { loadConfiguration } from '../config';
import { buildMcpServers, selectMapboxTools } from './mcp.config';
import { MCP_RETRY_COOLDOWN_MS, MCP_CONNECT_TIMEOUT_MS } from './mcp.constants';
import type { McpToolSet } from './mcp.types';

/**
 * The application's connection to the MCP servers it consumes.
 *
 * **Everything here is lazy, and that is the design rather than an
 * optimisation.** Reaching the Mapbox server means `npx` spawning a subprocess
 * and, on a cold machine, downloading a package from the registry first. Doing
 * that at boot would put a registry round-trip in front of `nest start`, in
 * front of `npm run openapi:export` (which constructs the whole container), and
 * in front of every command that happens to build the Nest application. So the
 * client is constructed on first use and the first *chat turn* pays the cost,
 * once, while everything else stays as fast as it was.
 *
 * `MCPClient` supports this directly: its constructor spawns nothing, and the
 * connection opens on the first `listTools()`.
 */
@Injectable()
export class McpService {
  private client?: MCPClient;

  /** The successful result, kept for the process's lifetime once obtained. */
  private cached?: McpToolSet;

  /**
   * The load currently in flight, shared by everyone who asks meanwhile.
   *
   * Without this the same turn connects several times over. The agent resolves
   * its dynamic `tools` field **once per model step**, and its `instructions`
   * ask the loader too, so a five-step turn would otherwise make six
   * `tools/list` round trips where one would do. `MCPClient` memoises the
   * *connection* internally, so those would not each spawn a subprocess — but
   * they would each pay a round trip, on the critical path of a reply.
   */
  private inFlight?: Promise<McpToolSet>;

  /** When a failed load may be retried. */
  private retryAfter = 0;

  constructor(
    // Injected for ordering only, exactly as `mastraProvider` does: this class
    // reads `loadConfiguration()`, which cannot run before ConfigModule has
    // merged `.env` into `process.env`.
    _config: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(McpService.name);
  }

  /**
   * The MCP tools the travel agent should be given, or none.
   *
   * Never rejects. A server that cannot be reached costs the agent a capability
   * and costs the user nothing — the turn proceeds with the native tools and a
   * prompt that has stopped claiming to read maps.
   *
   * **Only a successful, non-empty result is memoised.** `listTools()` swallows
   * per-server failures and answers `{}`, so caching that would silently
   * disable Mapbox for the lifetime of the process on the strength of one bad
   * minute. Instead a failure arms a cooldown, because the opposite mistake —
   * retrying on every turn — would put a failing connect and its timeout in
   * front of every message for as long as the outage lasted.
   */
  async listTravelTools(): Promise<McpToolSet> {
    if (this.cached) {
      return this.cached;
    }

    if (Date.now() < this.retryAfter) {
      return {};
    }

    this.inFlight ??= this.loadTools().finally(() => {
      this.inFlight = undefined;
    });

    return this.inFlight;
  }

  private async loadTools(): Promise<McpToolSet> {
    const client = this.getClient();

    if (!client) {
      return {};
    }

    try {
      // `listToolsWithErrors`, not `listTools`: the latter is literally
      // `(await listToolsWithErrors()).tools`, which means a dead server is
      // indistinguishable from a server with nothing to offer. That difference
      // is the whole basis of the caching decision below.
      const { tools, errors } = await client.listToolsWithErrors();

      for (const [server, message] of Object.entries(errors)) {
        this.logger.warn({ server, message }, 'mcp.server_unavailable');
      }

      const { tools: selected, missing } = selectMapboxTools(tools);

      if (missing.length > 0) {
        // Loud on purpose. A renamed or mistyped tool otherwise just produces a
        // smaller agent, and the only symptom is it declining to do something
        // it managed last week.
        this.logger.warn(
          { missing, advertised: Object.keys(tools) },
          'mcp.allowlisted_tool_not_advertised',
        );
      }

      if (Object.keys(selected).length === 0) {
        this.retryAfter = Date.now() + MCP_RETRY_COOLDOWN_MS;
        return {};
      }

      this.logger.info({ tools: Object.keys(selected) }, 'mcp.tools_loaded');

      this.cached = selected;
      return selected;
    } catch (error) {
      // Nothing in a chat turn may fail because a third-party server did.
      this.logger.warn({ err: error }, 'mcp.tool_discovery_failed');
      this.retryAfter = Date.now() + MCP_RETRY_COOLDOWN_MS;
      return {};
    }
  }

  /**
   * Every tool each configured server advertises, unfiltered.
   *
   * For `npm run verify:mapbox` only — it is how the allowlist gets reconciled
   * against what the server really offers, and how the token cost of the tools
   * we did *not* take gets measured for stage 4.
   */
  async advertisedTools(): Promise<{
    tools: McpToolSet;
    errors: Record<string, string>;
  }> {
    const client = this.getClient();

    if (!client) {
      return { tools: {}, errors: {} };
    }

    return client.listToolsWithErrors();
  }

  /** The raw client, for the verification script's stderr and disconnect. */
  getClient(): MCPClient | undefined {
    if (this.client) {
      return this.client;
    }

    const servers = buildMcpServers(loadConfiguration());

    if (Object.keys(servers).length === 0) {
      return undefined;
    }

    // An explicit `id` matters more than it looks. Without one, `MCPClient`
    // hashes the server configuration and **throws** if a second instance is
    // built with the same shape — which a script running alongside the
    // application, or two Nest containers in one process, would do. With an id,
    // the second construction returns the first instance instead.
    this.client = new MCPClient({
      id: 'itinera',
      servers,
      timeout: MCP_CONNECT_TIMEOUT_MS,
    });

    return this.client;
  }

  /**
   * Closes every MCP connection.
   *
   * Not merely tidiness. On its first connect `MCPClient` registers
   * `SIGTERM`/`SIGHUP` handlers that call `exit-hook`'s `gracefulExit()`, plus a
   * five-second `asyncExitHook` — and `main.ts` calls
   * `app.enableShutdownHooks()`, so NestJS has its own. Left connected, a
   * termination signal can see the process exited from under the ordering
   * `AgentModule.onApplicationShutdown` exists to guarantee (flush observability
   * *before* closing storage, CLAUDE.md §4.5.56). `disconnect()` removes them.
   */
  async disconnect(): Promise<void> {
    const client = this.client;

    if (!client) {
      return;
    }

    this.client = undefined;
    this.cached = undefined;
    this.inFlight = undefined;

    try {
      await client.disconnect();
    } catch (error) {
      // Shutdown is not a place to throw: the process is going away anyway, and
      // an exception here would mask whatever else was still closing.
      this.logger.warn({ err: error }, 'mcp.disconnect_failed');
    }
  }
}
