import type { Mastra } from '@mastra/core/mastra';
import { Inject, Injectable } from '@nestjs/common';

import { MASTRA_INSTANCE } from './mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from './request-context';

/** The runtime as one caller sees it. */
export interface AgentStatus {
  resourceId: string;
  agents: string[];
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
  constructor(@Inject(MASTRA_INSTANCE) private readonly mastra: Mastra) {}

  getStatus(context: AgentRequestContext): AgentStatus {
    // Empty until stage 2 registers the travel agent. Annotated because
    // `listAgents()` is generic over the (currently empty) agent map, and an
    // inferred `any` would defeat the type-checked lint rules.
    const agents: Record<string, unknown> = this.mastra.listAgents();

    return {
      resourceId: resourceIdFrom(context),
      agents: Object.keys(agents),
    };
  }
}
