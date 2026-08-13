import {
  Module,
  type OnApplicationShutdown,
  type Provider,
} from '@nestjs/common';

import { McpService } from './mcp.service';
import { MCP_TOOL_LOADER, type McpToolLoader } from './mcp.types';

/**
 * Exposes the MCP tool loader, and nothing else.
 *
 * A token rather than the service, so that what the agent depends on is a
 * function — `() => Promise<McpToolSet>` — instead of a class with a
 * connection, a cache and a lifecycle. Two things follow from that.
 *
 * The e2e suite can substitute it with `() => Promise.resolve({})` without
 * constructing an `MCPClient` at all, which matters because `createTestApp`
 * builds a dozen applications and `MCPClient`'s constructor throws when two
 * instances share a configuration.
 *
 * And the boundary stays honest in the other direction: `src/mcp` owns *how a
 * server is reached*, while `src/agent` owns *how a tool behaves in a turn*.
 * The budget, the deadline and the never-throw envelope live in
 * `agent/tools/mcp-tools.ts` precisely so a substituted loader still runs
 * through all of them.
 */
const mcpToolLoaderProvider: Provider = {
  provide: MCP_TOOL_LOADER,
  inject: [McpService],
  useFactory:
    (mcp: McpService): McpToolLoader =>
    () =>
      mcp.listTravelTools(),
};

@Module({
  providers: [McpService, mcpToolLoaderProvider],
  exports: [MCP_TOOL_LOADER, McpService],
})
export class McpModule implements OnApplicationShutdown {
  constructor(private readonly mcp: McpService) {}

  /**
   * Closes the MCP transports before the process goes.
   *
   * NestJS runs shutdown hooks children-first, and `AgentModule` imports this
   * one, so this runs before `AgentModule` flushes observability and shuts
   * Mastra down — which is the order that matters. `disconnect()` also removes
   * the `SIGTERM`/`SIGHUP` handlers `@mastra/mcp` installs on first connect,
   * whose `gracefulExit()` could otherwise exit the process out from under that
   * flush (CLAUDE.md §4.5.56).
   */
  async onApplicationShutdown(): Promise<void> {
    await this.mcp.disconnect();
  }
}
