import type { Mastra } from '@mastra/core/mastra';
import { Inject, Injectable } from '@nestjs/common';

import { loadConfiguration, type AppConfiguration } from '../../config';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';

/**
 * What the deployment can do, as far as a client needs to know.
 *
 * Two booleans rather than a tool list, because a client is deciding whether to
 * render a screen, not which tool to call — and because a tool list would be a
 * far more detailed promise than this route wants to make.
 *
 * **Both are read from configuration, and `maps` deliberately so.** The
 * accurate-looking alternative is to ask `McpToolLoader` which tools resolved,
 * which is what `renderToolGuidance` does and is right *there*, because it runs
 * inside a turn that is about to use them. Here it would be wrong twice: it
 * would make `getStatus` async, and on a cold process the first call spawns
 * `npx -y @mapbox/mcp-server` and waits for a registry download (CLAUDE.md
 * §4.6.15) — so a client polling status at boot would pay minutes for a boolean.
 * `mapboxToken` is the same fact one step earlier and costs nothing.
 *
 * The cost of that choice, stated: a configured token whose server later fails
 * to start still reports `maps: true`. That is the right error to make, because
 * the alternative reports `false` for a deployment that is merely slow.
 */
export interface AgentCapabilities {
  /** A Mapbox token is configured, so the geospatial tools are expected. */
  maps: boolean;
  /** `SUPPLY_PROVIDER` is not `off`, so stays and activities can be searched. */
  supply: boolean;
}

/** The runtime as one caller sees it. */
export interface AgentStatus {
  resourceId: string;
  agents: string[];
  capabilities: AgentCapabilities;
}

/**
 * The application's entry point into the Mastra runtime.
 *
 * Takes an `AgentRequestContext`, never a `Request` and never a bare `userId`
 * (docs/03-backend-conventions.md §2). The context is the same object Mastra
 * hands to a tool's `execute`, so a phase-3 MCP tool reads the caller's
 * identity exactly the way this service does, from one place.
 */
@Injectable()
export class AgentService {
  private readonly config: AppConfiguration = loadConfiguration();

  constructor(@Inject(MASTRA_INSTANCE) private readonly mastra: Mastra) {}

  /**
   * Synchronous, and it must stay that way.
   *
   * Nothing here touches a transport: `listAgents()` reads an in-memory record
   * and both capabilities are configuration. The moment this returns a promise,
   * somebody will resolve a capability by asking a server — see
   * `AgentCapabilities` for what that costs.
   */
  getStatus(context: AgentRequestContext): AgentStatus {
    // Empty until stage 2 registers the travel agent. Annotated because
    // `listAgents()` is generic over the (currently empty) agent map, and an
    // inferred `any` would defeat the type-checked lint rules.
    const agents: Record<string, unknown> = this.mastra.listAgents();

    return {
      resourceId: resourceIdFrom(context),
      agents: Object.keys(agents),
      capabilities: {
        maps: this.config.mcp.mapboxToken !== undefined,
        supply: this.config.supply.provider !== 'off',
      },
    };
  }
}
