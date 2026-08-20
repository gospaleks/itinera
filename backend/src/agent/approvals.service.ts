import type { AgentRun, AgentRunToolCall } from '@mastra/core/agent';
import type { Mastra } from '@mastra/core/mastra';
import type { MastraModelOutput } from '@mastra/core/stream';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { TRAVEL_AGENT_ID } from './agents/travel.agent';
import { NoPendingApprovalException } from './exceptions';
import { MASTRA_INSTANCE } from './mastra.provider';
import { createCutShortSignal, type CutShortSignal } from './cut-short-stream';
import { resourceIdFrom, type AgentRequestContext } from './request-context';
import {
  isCutShort,
  MAX_TURN_STEPS,
  stopOnUnactionableStep,
} from './stop-conditions';
import { ThreadsService } from './threads.service';

export interface ApprovalTurn {
  /** The continuation, still streaming. */
  output: MastraModelOutput<unknown>;
  /** Marked if the provider ends the continuation early — see `ChatTurn`. */
  cutShort: CutShortSignal;
}

/** A suspended tool call, narrowed to the fields that are always present. */
export interface PendingApprovalRun {
  runId: string;
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  suspendedAt: Date;
}

/**
 * The human-in-the-loop gate on the agent's only write tool.
 *
 * **The whole security design is that the client never names a run.** It names
 * a conversation; this service finds the suspended run through
 * `listSuspendedRuns({ threadId, resourceId })`, where the resource id came from
 * `createAgentRequestContext(user)` and therefore from a verified JWT. There is
 * no request field through which another user's run could be reached, so
 * answering somebody else's approval is not rejected — it is unexpressible. That
 * is the same shape as `get_traveler_profile`'s empty input schema (hard rule 4),
 * and it is why this project needs neither an approval-signing secret nor an
 * argument fingerprint: `ai@6`'s `experimental_toolApprovalSecret` defends
 * approvals carried inside *client-supplied message history*
 * (`@mastra/core/dist/message-list-BM7m-E-v.cjs:3669`), and no request here has
 * ever carried history.
 *
 * **It is also the restart story, and that is deliberate rather than incidental.**
 * `listSuspendedRuns` reads `mastra_workflow_snapshot`, not process memory, so an
 * approval survives a redeploy and can be answered by a different instance. Since
 * it is the *only* path, every approval exercises it; there is no rarely-taken
 * recovery branch to rot.
 *
 * Ownership is checked twice on purpose. `requireOwned` runs first because it
 * produces the right envelope — 403 for somebody else's thread, 404 for one that
 * does not exist — and the `resourceId` filter below is what makes the lookup
 * itself safe rather than merely well-behaved.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly threads: ThreadsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ApprovalsService.name);
  }

  /**
   * The tool call waiting for an answer in this conversation, if there is one.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async findPending(
    context: AgentRequestContext,
    threadId: string,
    toolCallId?: string,
  ): Promise<PendingApprovalRun | null> {
    await this.threads.requireOwned(context, threadId);

    const { runs } = await this.mastra
      .getAgentById(TRAVEL_AGENT_ID)
      .listSuspendedRuns({
        threadId,
        resourceId: resourceIdFrom(context),
      });

    // Newest first. `listSuspendedRuns` filters an unordered list of workflow
    // runs in memory and promises no order of its own, so "the pending
    // approval" would otherwise be whichever row storage happened to return
    // first — fine while there is one, quietly wrong the moment there are two.
    const candidates = [...runs].sort(
      (a, b) => b.suspendedAt.getTime() - a.suspendedAt.getTime(),
    );

    for (const run of candidates) {
      const pending = this.pendingCallOf(run, toolCallId);

      if (pending) {
        return pending;
      }
    }

    return null;
  }

  /**
   * Answers the pending approval and resumes the turn.
   *
   * Returns the continuation as a stream, because that is what Mastra returns:
   * `approveToolCall` and `declineToolCall` are one-line wrappers over
   * `resumeStream({ approved })` (`@mastra/core/dist/agent-Dj30gJa3.js:35554`,
   * `:35714`). So answering an approval is a second streaming response, and the
   * client renders it as the continuation of the assistant message it was
   * already showing.
   *
   * **`requestContext` is not optional here, and forgetting it fails quietly.**
   * `resumeStream` merges it into the resumed run's options and passes it to
   * `#execute`, so the dynamic `instructions` and `tools` re-resolve against the
   * caller — and `update_preferences` reads `MASTRA_RESOURCE_ID_KEY` off exactly
   * this object to decide whose row to write. Omit it and the tool identifies
   * nobody and declines the write, which is safe (hard rule 4 holds either way)
   * and looks exactly like a working feature that saves nothing.
   *
   * **`declineToolCall` takes no reason**, whatever plan 03 stage 3 assumed. The
   * model is told the call was not approved by Mastra's own built-in message; a
   * caller-supplied reason exists only on `sendToolApproval`, which answers
   * `{ accepted, runId }` rather than a stream and so could not be piped back on
   * the request that carried the decision.
   *
   * @throws NoPendingApprovalException when nothing is waiting, or when
   * `toolCallId` names a call that is not the pending one.
   */
  async resolve(
    context: AgentRequestContext,
    threadId: string,
    approved: boolean,
    toolCallId: string | undefined,
    abortSignal: AbortSignal,
  ): Promise<ApprovalTurn> {
    const pending = await this.findPending(context, threadId, toolCallId);

    if (!pending) {
      throw new NoPendingApprovalException();
    }

    const agent = this.mastra.getAgentById(TRAVEL_AGENT_ID);

    const cutShort = createCutShortSignal();

    const options = {
      runId: pending.runId,
      toolCallId: pending.toolCallId,
      requestContext: context,
      abortSignal,

      /**
       * The continuation runs the model exactly as an opening turn does, so it
       * can be cut short in exactly the same way — and a user who has just
       * approved a write is the last person who should be left guessing whether
       * it happened. No log here to match `ChatService`'s: one recording site,
       * on the far more common path, is enough to learn the raw reason from.
       */
      onStepFinish: (step: { finishReason?: string; toolCalls: unknown[] }) => {
        if (isCutShort(step)) cutShort.mark(step.finishReason);
      },

      /**
       * The same guard the opening turn carries, for the same reason: a resumed
       * turn runs the model exactly as a fresh one does, so it can be cut short
       * by the provider in exactly the same way. Both fields, always — passing
       * `stopWhen` alone would delete Mastra's default step cap
       * (`stop-conditions.ts`).
       *
       * There is no `onStepFinish` here to match `ChatService`'s: the log exists
       * to capture a raw provider reason for diagnosis, and one recording site
       * on the far more common path is enough to learn from.
       */
      maxSteps: MAX_TURN_STEPS,
      stopWhen: stopOnUnactionableStep,
      memory: {
        thread: threadId,
        resource: resourceIdFrom(context),
        // The same reason `ChatService` sets it: Mastra writes a generated
        // title with `createThread`, whose store call is an upsert, so a title
        // landing after the thread was deleted re-creates it (CLAUDE.md
        // §4.5.36). `TitlesService` owns titles, and it already named this
        // thread on the turn that suspended.
        options: { generateTitle: false },
      },
    };

    this.logger.info(
      {
        threadId,
        runId: pending.runId,
        toolName: pending.toolName,
        approved,
      },
      'agent.approval.resolved',
    );

    const output = approved
      ? await agent.approveToolCall<unknown>(options)
      : await agent.declineToolCall<unknown>(options);

    return { output, cutShort };
  }

  /**
   * The approval-pending call on a run, narrowed and optionally matched by id.
   *
   * `toolCallId`, `toolName` and `args` are all optional on `AgentRunToolCall`
   * — `args` is documented as present for approval suspensions only, and the
   * other two carry no such promise — so a call missing any of them is skipped
   * rather than surfaced with a placeholder. A suspension this service cannot
   * fully describe is one the user cannot meaningfully approve.
   */
  private pendingCallOf(
    run: AgentRun,
    toolCallId?: string,
  ): PendingApprovalRun | null {
    const match = run.toolCalls.find(
      (call: AgentRunToolCall) =>
        call.requiresApproval &&
        typeof call.toolCallId === 'string' &&
        typeof call.toolName === 'string' &&
        isArgsRecord(call.args) &&
        (toolCallId === undefined || call.toolCallId === toolCallId),
    );

    if (!match || !match.toolCallId || !match.toolName) {
      return null;
    }

    return {
      runId: run.runId,
      toolCallId: match.toolCallId,
      toolName: match.toolName,
      args: isArgsRecord(match.args) ? match.args : {},
      suspendedAt: run.suspendedAt,
    };
  }
}

/** Tool arguments are a JSON object or they are not arguments this can show. */
function isArgsRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
