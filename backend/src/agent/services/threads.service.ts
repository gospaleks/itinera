import type { Mastra } from '@mastra/core/mastra';
import type { MastraMemory, StorageThreadType } from '@mastra/core/memory';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { TRAVEL_AGENT_ID } from '../agents/travel.agent';
import type { ThreadHistory } from '../dto';
import {
  ThreadAccessDeniedException,
  ThreadNotFoundException,
} from '../exceptions';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';

/**
 * Conversations, as this application owns them.
 *
 * There is no `chats` table: threads live in `mastra_threads` and this service
 * is a thin, authenticated wrapper over Mastra's Memory API
 * (docs/plans/02-agent-core.md §4.1). Every method takes an
 * `AgentRequestContext` rather than a `userId`, so the identity it acts under is
 * the one the JWT produced and nothing a caller could supply.
 *
 * **The ownership check here is the enforcement, not a second opinion.** Mastra's
 * own documentation is explicit that "the memory system doesn't enforce access
 * control" and that the caller must verify authorisation before running a query.
 * The reserved context key constrains the *agent* path; `listThreads`,
 * `recall`, `updateThread` and `deleteThread` are direct store calls that would
 * happily read and write another user's thread if handed its id. Which is why
 * `requireOwned` guards every one of them.
 */
@Injectable()
export class ThreadsService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ThreadsService.name);
  }

  /** The caller's conversations, most recently active first. */
  async list(context: AgentRequestContext): Promise<StorageThreadType[]> {
    const memory = await this.getMemory();

    const { threads } = await memory.listThreads({
      filter: { resourceId: resourceIdFrom(context) },
      // The whole list: a user's conversations do not grow the way one
      // conversation's messages do, and a sidebar wants all of them.
      perPage: false,
      orderBy: { field: 'updatedAt', direction: 'DESC' },
    });

    return threads;
  }

  /**
   * Starts a conversation.
   *
   * Called by `ChatService` with no title, which is the usual path: an untitled
   * thread is the one the agent titles itself after the first turn. A title
   * supplied here opts out of that, because generation only runs on a thread
   * whose title is still empty.
   */
  async create(
    context: AgentRequestContext,
    title?: string,
  ): Promise<StorageThreadType> {
    const memory = await this.getMemory();
    const resourceId = resourceIdFrom(context);

    // Mastra generates the id.
    const thread = await memory.createThread({ resourceId, title });

    this.logger.info({ threadId: thread.id }, 'thread.created');

    return thread;
  }

  /** @throws ThreadNotFoundException @throws ThreadAccessDeniedException */
  async rename(
    context: AgentRequestContext,
    threadId: string,
    title: string,
  ): Promise<StorageThreadType> {
    const memory = await this.getMemory();
    const thread = await this.requireOwned(context, threadId);

    const updated = await memory.updateThread({
      id: thread.id,
      title,
      // Not optional in the signature, and not merged by the store either: the
      // existing metadata has to be handed back or the rename erases it.
      metadata: thread.metadata ?? {},
    });

    this.logger.info({ threadId: thread.id }, 'thread.renamed');

    return updated;
  }

  /**
   * Deletes a conversation and everything said in it.
   *
   * The messages go too, but not by a foreign key: `@mastra/pg` deletes them
   * itself, in one transaction with the thread row and any semantic-recall
   * vectors. Nothing here has to sequence that.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async remove(context: AgentRequestContext, threadId: string): Promise<void> {
    const memory = await this.getMemory();
    const thread = await this.requireOwned(context, threadId);

    // A positional string. The *store's* deleteThread takes `{ threadId }`, and
    // the two are easy to confuse; this one is `Memory`'s.
    await memory.deleteThread(thread.id);

    this.logger.info({ threadId: thread.id }, 'thread.deleted');
  }

  /**
   * Removes a thread that was started and then never used.
   *
   * The case this exists for is narrow and entirely self-inflicted: a turn the
   * scope guardrail refuses has already had its thread created, because
   * `ChatService` creates one before `agent.stream()` runs and the guardrail
   * only decides afterwards. Mastra then aborts in `prepare-memory-step`, before
   * the save, so neither the question nor the refusal is persisted (CLAUDE.md
   * §4.5.53) — and a user whose first message was off-topic is left with an
   * empty, untitled conversation in their sidebar that they cannot tell apart
   * from a real one.
   *
   * **Emptiness is checked rather than assumed**, even though the caller has an
   * invariant that guarantees it. The invariant is sound — the thread was
   * created milliseconds earlier in the same request, and its id has not been
   * given to the client — but it is an invariant about a *deletion*, and the
   * cost of it being wrong one day is a user's conversation. One count query on
   * a path that only runs for refused turns is a cheap thing to be sure about.
   *
   * **Never throws**, like `TitlesService.ensureTitle` and for the same reason:
   * it is called unawaited after the reply has been delivered, where an escaping
   * rejection is an unhandled rejection rather than a failed request
   * (CLAUDE.md §4.2.3). The turn was answered; tidying up afterwards is not
   * allowed to be the thing that breaks it.
   */
  async discardEmpty(
    context: AgentRequestContext,
    threadId: string,
  ): Promise<void> {
    try {
      const memory = await this.getMemory();
      const thread = await this.requireOwned(context, threadId);

      const { total } = await memory.recall({
        threadId: thread.id,
        resourceId: resourceIdFrom(context),
        page: 0,
        perPage: 1,
      });

      if (total > 0) {
        this.logger.warn(
          { threadId: thread.id, total },
          'thread.discard_skipped_not_empty',
        );
        return;
      }

      await memory.deleteThread(thread.id);

      this.logger.info({ threadId: thread.id }, 'thread.discarded_empty');
    } catch (error) {
      this.logger.warn({ err: error, threadId }, 'thread.discard_failed');
    }
  }

  /**
   * One page of a conversation.
   *
   * **Page 0 is the newest page**, not the oldest. Passing no `orderBy` puts
   * `recall` into its `shouldGetNewestAndReverse` mode: it takes the most
   * recent `perPage` messages and reverses them, so a page reads
   * chronologically while paging *back* through the conversation. That is the
   * order a chat client wants — open on the latest exchange, fetch page 1 when
   * the user scrolls up — so it is passed through rather than corrected.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async history(
    context: AgentRequestContext,
    threadId: string,
    page: number,
    perPage: number,
  ): Promise<ThreadHistory> {
    const memory = await this.getMemory();
    const thread = await this.requireOwned(context, threadId);

    const recalled = await memory.recall({
      threadId: thread.id,
      // Redundant after `requireOwned`, and kept anyway: `recall` runs its own
      // `validateThreadIsOwnedByResource` when given a resource id, so the
      // narrow path stays scoped even if the guard above is ever moved.
      resourceId: resourceIdFrom(context),
      page,
      perPage,
    });

    return {
      messages: recalled.messages,
      total: recalled.total,
      page: recalled.page,
      // `perPage` is `number | false` upstream, because `false` means "no
      // pagination". This endpoint always paginates, so the union is narrowed
      // here rather than leaking into a response schema that would reject it.
      perPage:
        recalled.perPage === false
          ? recalled.messages.length
          : recalled.perPage,
      hasMore: recalled.hasMore,
    };
  }

  /**
   * The single place a thread is proved to belong to the caller.
   *
   * Returns the thread rather than its id: `rename` needs its metadata, and a
   * second fetch to get it would be a race as well as a waste.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async requireOwned(
    context: AgentRequestContext,
    threadId: string,
  ): Promise<StorageThreadType> {
    const memory = await this.getMemory();
    const thread = await memory.getThreadById({ threadId });

    if (!thread) {
      throw new ThreadNotFoundException();
    }

    if (thread.resourceId !== resourceIdFrom(context)) {
      throw new ThreadAccessDeniedException();
    }

    return thread;
  }

  private async getMemory(): Promise<MastraMemory> {
    const memory = await this.mastra.getAgentById(TRAVEL_AGENT_ID).getMemory();

    if (!memory) {
      // A wiring bug, not a user error: the agent is built with memory, and
      // without it there are no threads to manage at all.
      throw new Error(
        `Agent ${TRAVEL_AGENT_ID} has no memory configured; conversations ` +
          'cannot be threaded.',
      );
    }

    return memory;
  }
}
