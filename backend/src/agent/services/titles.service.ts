import type { MastraMemory } from '@mastra/core/memory';
import type { Mastra } from '@mastra/core/mastra';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { TRAVEL_AGENT_ID } from '../agents/travel.agent';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';

/**
 * Naming a conversation, on our side of the framework boundary.
 *
 * **Why this is ours rather than Mastra's, which does it perfectly well.**
 * Mastra writes a finished title back with
 * `memory.createThread({ threadId, title })`, and `@mastra/pg`'s `saveThread` is
 * an unconditional `INSERT … ON CONFLICT (id) DO UPDATE`. Title generation is
 * fire-and-forget — a bare `.then()` the agent never awaits — so a title landing
 * after `DELETE /agent/threads/:id` **re-creates the row**: titled, empty, at the
 * top of the list because `createThread` also stamps a fresh `createdAt`. The
 * window is the second or two after the first message of a conversation, which
 * is precisely when a user is most likely to change their mind. Confirmed by
 * forensics on a failing run, not inferred (CLAUDE.md §4.5.36).
 *
 * The fix is not a guard, because there is nothing to guard: the write happens
 * inside Mastra after our request has returned. `onTitleGenerated`, the only
 * hook available, fires *after* the write — it can observe a resurrection but
 * not prevent one. So the generation stays Mastra's (`generateTitleFromUserMessage`
 * is public, and its prompt handling is worth keeping) and only the **write**
 * moves here, onto `memory.updateThread` — which is *not* an upsert and throws
 * `Thread ${id} not found` for a row that is gone. A deleted thread now stays
 * deleted by construction rather than by timing.
 *
 * **It never throws, and it is never awaited by a request.** A title is a
 * nicety; failing to produce one must not fail the turn that produced the
 * conversation, and an unawaited call that rejects is an unhandled rejection
 * rather than a failed request — the same rule the phase-1 mail dispatchers
 * follow (CLAUDE.md §4.2.3).
 */
@Injectable()
export class TitlesService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TitlesService.name);
  }

  /**
   * Names a thread from its first message, if it has no name yet.
   *
   * Safe to call after every turn: it costs one thread read, and returns without
   * touching a model for a conversation that is already named — which is every
   * turn but the first, and every thread the user titled themselves through
   * `POST`/`PATCH /agent/threads`.
   */
  async ensureTitle(
    context: AgentRequestContext,
    threadId: string,
    message: string,
  ): Promise<void> {
    try {
      const agent = this.mastra.getAgentById(TRAVEL_AGENT_ID);
      const memory = await agent.getMemory();

      if (!memory) {
        return;
      }

      const thread = await memory.getThreadById({ threadId });

      // Deleted between the reply and here. Nothing to name, and nothing to
      // recreate — this early return is half of why the class exists.
      if (!thread) {
        return;
      }

      // Mastra stores an untitled thread as `''`, not null. The same emptiness
      // its own generator tests, so a renamed thread is left alone permanently.
      if (thread.title) {
        return;
      }

      const settings = this.titleSettings(memory);

      if (!settings) {
        return;
      }

      const title = await agent.generateTitleFromUserMessage({
        message,
        model: settings.model,
        instructions: settings.instructions,
      });

      if (!title) {
        return;
      }

      // The whole point. `updateThread` reads the row first and throws when it
      // is gone; `createThread` would insert it back. The check above narrows
      // the window and this closes it — if the delete lands between the two,
      // the write fails instead of resurrecting.
      await memory.updateThread({
        id: threadId,
        title,
        // Required by the signature, and re-supplied rather than omitted: an
        // omitted value would erase whatever Mastra put there.
        metadata: thread.metadata ?? {},
      });

      this.logger.info({ threadId, title }, 'thread.titled');
    } catch (error) {
      // Includes the deliberate case: `updateThread` throwing because the thread
      // was deleted while the model was still writing its title. That is the
      // defect this service exists to turn into a no-op, so it is logged at
      // debug rather than as a failure.
      this.logger.debug(
        { err: error, threadId, resourceId: resourceIdFrom(context) },
        'thread.title.skipped',
      );
    }
  }

  /**
   * The model and instructions to title with.
   *
   * Read back off the agent's own memory configuration rather than taken as a
   * constructor dependency, so there stays exactly one declaration of which
   * model names a thread — `travel.agent.ts` — and the e2e suite's existing
   * `createTestApp({ titleModel })` override keeps working untouched. Mastra no
   * longer *acts* on that configuration, because `ChatService` disables title
   * generation per call; it is now a declaration this service reads.
   */
  private titleSettings(memory: MastraMemory) {
    const { generateTitle } = memory.getMergedThreadConfig();

    return typeof generateTitle === 'object' && generateTitle !== null
      ? generateTitle
      : undefined;
  }
}
