import type { Mastra } from '@mastra/core/mastra';
import type { MastraMemory } from '@mastra/core/memory';
import type { MastraModelOutput } from '@mastra/core/stream';
import { Inject, Injectable } from '@nestjs/common';

import { TRAVEL_AGENT_ID } from './agents/travel.agent';
import {
  ThreadAccessDeniedException,
  ThreadNotFoundException,
} from './exceptions';
import { MASTRA_INSTANCE } from './mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from './request-context';

export interface ChatTurn {
  /** The thread the turn belongs to, created here when the caller sent none. */
  threadId: string;
  /** The agent's response, still streaming. */
  output: MastraModelOutput<unknown>;
}

/**
 * Runs one conversational turn.
 *
 * Takes an `AgentRequestContext` rather than a `userId` or a request, so the
 * identity it acts under is the one the JWT produced and the same object a
 * phase-3 MCP tool will read (docs/03-backend-conventions.md §2).
 */
@Injectable()
export class ChatService {
  constructor(@Inject(MASTRA_INSTANCE) private readonly mastra: Mastra) {}

  async run(
    context: AgentRequestContext,
    message: string,
    threadId: string | undefined,
    abortSignal: AbortSignal,
  ): Promise<ChatTurn> {
    const resourceId = resourceIdFrom(context);
    const agent = this.mastra.getAgentById(TRAVEL_AGENT_ID);
    const memory = await agent.getMemory();

    if (!memory) {
      // A wiring bug, not a user error: the agent is built with memory, and
      // without it every turn would silently start from nothing.
      throw new Error(
        `Agent ${TRAVEL_AGENT_ID} has no memory configured; conversations ` +
          'cannot be threaded.',
      );
    }

    const thread = threadId
      ? await this.requireOwnedThread(memory, threadId, resourceId)
      : await this.createThread(memory, resourceId);

    const output = await agent.stream(message, {
      // `requestContext` already forces the resource id inside Mastra and
      // outranks this field. Passing it anyway keeps the call site honest about
      // what the turn is scoped to, instead of leaving the project's central
      // security property implicit in a third-party precedence rule.
      memory: { thread, resource: resourceId },
      requestContext: context,
      abortSignal,
    });

    return { threadId: thread, output };
  }

  private async createThread(
    memory: MastraMemory,
    resourceId: string,
  ): Promise<string> {
    // No title: generation is stage 3, and an untitled thread is honest until
    // then. Mastra generates the id.
    const thread = await memory.createThread({ resourceId });

    return thread.id;
  }

  /**
   * Defence in depth, deliberately duplicating what the reserved context key
   * already enforces. The check is cheap, it is the one place this rule is
   * visible in our own code, and it is what turns a cross-user request into
   * this project's error envelope rather than whatever the framework would say.
   */
  private async requireOwnedThread(
    memory: MastraMemory,
    threadId: string,
    resourceId: string,
  ): Promise<string> {
    const thread = await memory.getThreadById({ threadId });

    if (!thread) {
      throw new ThreadNotFoundException();
    }

    if (thread.resourceId !== resourceId) {
      throw new ThreadAccessDeniedException();
    }

    return thread.id;
  }
}
