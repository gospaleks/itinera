import type { Mastra } from '@mastra/core/mastra';
import type { MastraModelOutput } from '@mastra/core/stream';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { TRAVEL_AGENT_ID } from '../agents/travel.agent';
import { createCutShortSignal, type CutShortSignal } from '../cut-short-stream';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';
import {
  isCutShort,
  MAX_TURN_STEPS,
  stopOnUnactionableStep,
} from '../stop-conditions';
import { ThreadsService } from './threads.service';

export interface ChatTurn {
  /** The thread the turn belongs to, created here when the caller sent none. */
  threadId: string;
  /**
   * Whether this request is what created that thread.
   *
   * The controller needs to tell a conversation the user started from one this
   * request invented a moment ago, because only the second is safe to withdraw
   * when the guardrail refuses the turn.
   */
  created: boolean;
  /** The agent's response, still streaming. */
  output: MastraModelOutput<unknown>;
  /**
   * Marked if the provider ends a step with nothing to build on.
   *
   * Travels back to the controller rather than being consumed here because the
   * thing that reports it is a stream transform at the HTTP edge, and the thing
   * that detects it is a callback inside the agent run. This is the seam
   * between them — see `cut-short-stream.ts` for why `output.finishReason`
   * cannot serve instead.
   */
  cutShort: CutShortSignal;
}

/**
 * Runs one conversational turn.
 *
 * Takes an `AgentRequestContext` rather than a `userId` or a request, so the
 * identity it acts under is the one the JWT produced and the same object a
 * phase-3 MCP tool will read (docs/03-backend-conventions.md §2).
 *
 * Thread resolution belongs to `ThreadsService`: creating one and proving the
 * caller owns it are the same operations the REST endpoints perform, and the
 * ownership rule is worth having in exactly one place rather than two that can
 * drift apart.
 */
@Injectable()
export class ChatService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly threads: ThreadsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ChatService.name);
  }

  async run(
    context: AgentRequestContext,
    message: string,
    threadId: string | undefined,
    abortSignal: AbortSignal,
  ): Promise<ChatTurn> {
    const resourceId = resourceIdFrom(context);
    const agent = this.mastra.getAgentById(TRAVEL_AGENT_ID);

    // An untitled thread on purpose when the caller sent none: the agent titles
    // it itself once there is something to title it from.
    const created = threadId === undefined;
    const thread = threadId
      ? (await this.threads.requireOwned(context, threadId)).id
      : (await this.threads.create(context)).id;

    const cutShort = createCutShortSignal();

    const output = await agent.stream(message, {
      // `requestContext` already forces the resource id inside Mastra and
      // outranks this field. Passing it anyway keeps the call site honest about
      // what the turn is scoped to, instead of leaving the project's central
      // security property implicit in a third-party precedence rule.
      memory: {
        thread,
        resource: resourceId,
        /**
         * Mastra's own titling is off, and `TitlesService` does it instead.
         *
         * Not a preference: Mastra writes the finished title with
         * `createThread`, whose store call is an upsert, so a title landing
         * after the user deleted the thread re-creates it. Ours writes with
         * `updateThread`, which throws for a missing row. The model and the
         * instructions are still declared on the agent's memory config — this
         * only stops Mastra from acting on them (CLAUDE.md §4.5.36).
         */
        options: { generateTitle: false },
      },
      requestContext: context,
      abortSignal,

      /**
       * Both fields, always — see `stop-conditions.ts`. `stopWhen` alone would
       * replace Mastra's default `stepCountIs(5)` instead of composing with it,
       * leaving the turn with no step cap at all.
       */
      maxSteps: MAX_TURN_STEPS,
      stopWhen: stopOnUnactionableStep,

      /**
       * The only place the provider's real finish reason can still be found.
       *
       * The AI SDK collapses every reason it does not recognise into `"other"`
       * and Mastra stores only that mapped value, so a cut-short turn otherwise
       * leaves nothing to say *why* — which is what made the first
       * investigation of this a database dig through `mastra_ai_spans`.
       *
       * `providerMetadata` is logged **whole** rather than mined for a specific
       * key. A first draft read `providerMetadata.google.finishReason` and
       * reported `null` against a live turn, because that is not where Gemini
       * puts it. Guessing the shape of an undocumented, provider-specific
       * object is how a diagnostic quietly stops diagnosing; the object is
       * small and this fires only on the rare path, so it goes in as it is.
       *
       * Fires on nothing else: `isCutShort` excludes both the terminal reasons
       * and `tool-calls`.
       */
      onStepFinish: (step) => {
        if (!isCutShort(step)) return;

        cutShort.mark(step.finishReason);

        this.logger.warn(
          {
            threadId: thread,
            finishReason: step.finishReason,
            providerMetadata: step.providerMetadata,
            textLength: step.text?.length ?? 0,
            usage: step.usage,
          },
          'agent.turn.cut_short',
        );
      },
    });

    return { threadId: thread, created, output, cutShort };
  }
}
