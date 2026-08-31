import type { AgentRun, AgentRunToolCall } from '@mastra/core/agent';
import type { Mastra } from '@mastra/core/mastra';
import type { MastraModelOutput } from '@mastra/core/stream';
import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

// Deep import rather than the `../mcp` barrel, matching `travel.agent.ts`: that
// barrel is `McpModule`'s and would pull `MCPClient` and its transports into
// this service's import graph for the sake of one lookup function.
import { selectionContractFor } from '../../mcp/travel-supply/selection';
import { TRAVEL_AGENT_ID } from '../agents/travel.agent';
import { createCutShortSignal, type CutShortSignal } from '../cut-short-stream';
import {
  InvalidSelectionException,
  NoPendingSelectionException,
} from '../exceptions';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';
import {
  isCutShort,
  MAX_TURN_STEPS,
  stopOnUnactionableStep,
} from '../stop-conditions';
import { SuspendedRunsService } from './suspended-runs.service';

/** The continuation of a turn that paused for the traveller to choose. */
export interface SelectionTurn {
  /** The continuation, still streaming. */
  output: MastraModelOutput<unknown>;
  /** Marked if the provider ends the continuation early — see `ChatTurn`. */
  cutShort: CutShortSignal;
}

/** A suspended selection, narrowed to the fields that are always present. */
export interface PendingSelectionRun {
  runId: string;
  toolCallId: string;
  toolName: string;
  /** The tool's own suspend payload — the options, the query and the prompt. */
  suspendPayload: unknown;
  suspendedAt: Date;
}

/**
 * The traveller's half of a tool that paused to offer them a choice.
 *
 * **The twin of `ApprovalsService`, and the asymmetry between them is the
 * phase's thesis contribution.** Both are human-in-the-loop gates and both
 * resume a stored run, but they answer different questions: an approval asks
 * *may I commit this?* and a selection asks *which of these?*. Mastra expresses
 * them differently too — an approval suspends before `execute` and carries the
 * model's `args`, while a selection suspends *inside* `execute` and carries a
 * payload the tool wrote. They are mutually exclusive on the run
 * (`suspended-runs.service.ts`), which is why this is a separate service rather
 * than a flag on that one.
 *
 * **The identity design is `ApprovalsService`'s, unchanged and deliberately so.**
 * The client names a conversation and never a run: the run is found through
 * `listSuspendedRuns({ threadId, resourceId })`, where the resource id came from
 * a verified JWT. There is no request field through which another traveller's
 * selection could be named, so answering one is *unexpressible* rather than
 * rejected — the same structural move as `get_traveler_profile`'s empty input
 * schema (hard rule 4). And because the lookup reads
 * `mastra_workflow_snapshot` rather than process memory, a selection survives a
 * restart and can be answered by a different instance; since that is the only
 * path, every selection exercises it.
 *
 * **What this service adds over the approval one is that the answer is checked
 * against the snapshot.** An approval is a boolean and cannot be malformed; a
 * selection is an option id, and the only place that knows which ids were
 * genuinely offered is the run's own suspend payload. Validating there rather
 * than in the tool is what turns "an option that was never offered" into a 400
 * before a single byte is streamed.
 */
@Injectable()
export class SelectionsService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly suspended: SuspendedRunsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(SelectionsService.name);
  }

  /**
   * The choice this conversation is waiting on, if it is waiting on one.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async findPending(
    context: AgentRequestContext,
    threadId: string,
    toolCallId?: string,
  ): Promise<PendingSelectionRun | null> {
    for (const run of await this.suspended.list(context, threadId)) {
      const pending = pendingSelectionOf(run, toolCallId);

      if (pending) {
        return pending;
      }
    }

    return null;
  }

  /**
   * Records the traveller's choice and streams the rest of the turn.
   *
   * The options passed to `resumeStream` are `ApprovalsService.resolve`'s, and
   * every one of them fails *quietly* if dropped, which is why they are restated
   * here rather than assumed:
   *
   * - **`requestContext` is mandatory.** `resumeStream` does not restore it from
   *   the snapshot (`agent-Dj30gJa3.js:35355`), so omitting it re-resolves the
   *   dynamic instructions and tools for nobody. Hard rule 4 still holds either
   *   way — the tools would simply identify no user — so the symptom is a
   *   feature that works and personalises nothing (CLAUDE.md §4.6.36).
   * - **`maxSteps` *and* `stopWhen` together.** Passing `stopWhen` alone
   *   replaces Mastra's default `stepCountIs(5)` instead of composing with it,
   *   leaving the resumed turn with no step cap (§4.8.101).
   * - **`generateTitle: false`.** The turn that suspended already named this
   *   thread, and Mastra's own write is an upsert that resurrects a thread
   *   deleted in the meantime (§4.5.36).
   * - **`cutShort`.** A resumed turn is a real model call and the provider can
   *   end it early exactly as it can an opening one.
   *
   * **Every validation happens before `resumeStream` is called**, and that
   * ordering is the whole reason they can be error envelopes at all: once
   * `pipeUIMessageStreamToResponse` has written the status line,
   * `AllExceptionsFilter` returns early on `headersSent` and a client gets a
   * truncated stream with no explanation (§4.5.17). Mastra's own guards —
   * `AGENT_RESUME_TOOL_CALL_NOT_SUSPENDED` for a stale `toolCallId`, and an
   * unknown `runId` — fire on the same side of that line, so they too surface
   * properly rather than mid-stream.
   *
   * @throws NoPendingSelectionException when nothing is waiting, or when
   * `toolCallId` names a call that is not the pending one.
   * @throws InvalidSelectionException when the answer does not fit the call.
   */
  async resume(
    context: AgentRequestContext,
    threadId: string,
    toolCallId: string | undefined,
    resumeData: Record<string, unknown>,
    abortSignal: AbortSignal,
  ): Promise<SelectionTurn> {
    const pending = await this.findPending(context, threadId, toolCallId);

    if (!pending) {
      throw new NoPendingSelectionException();
    }

    this.validateAnswer(pending, resumeData);

    const cutShort = createCutShortSignal();

    this.logger.info(
      {
        threadId,
        runId: pending.runId,
        toolName: pending.toolName,
      },
      'agent.selection.resumed',
    );

    const output = await this.mastra
      .getAgentById(TRAVEL_AGENT_ID)
      .resumeStream(resumeData, {
        runId: pending.runId,
        toolCallId: pending.toolCallId,
        requestContext: context,
        abortSignal,

        onStepFinish: (step: {
          finishReason?: string;
          toolCalls: unknown[];
        }) => {
          if (isCutShort(step)) cutShort.mark(step.finishReason);
        },

        maxSteps: MAX_TURN_STEPS,
        stopWhen: stopOnUnactionableStep,
        memory: {
          thread: threadId,
          resource: resourceIdFrom(context),
          options: { generateTitle: false },
        },
      });

    return { output, cutShort };
  }

  /**
   * Checks the answer against the tool's schema and against the run's snapshot.
   *
   * The second check is the one with no framework equivalent. The tool's
   * `resumeSchema` can say that `selectedOptionId` is a non-empty string; only
   * the payload the tool itself wrote knows *which* strings were ever put in
   * front of the traveller. Without it, any well-formed id would be accepted and
   * the tool would fall through to its `UNKNOWN_OPTION` branch mid-stream —
   * a working-looking request that produces an apology instead of a 400.
   */
  private validateAnswer(
    pending: PendingSelectionRun,
    resumeData: Record<string, unknown>,
  ): void {
    // `findPending` only matches a tool the registry knows, so this cannot be
    // undefined today. Checked anyway rather than asserted away: the two are
    // separated by a class boundary, and a future selection tool added to one
    // and not the other should fail loudly here rather than resume unvalidated.
    const contract = selectionContractFor(pending.toolName);

    if (!contract) {
      throw new InvalidSelectionException(
        `${pending.toolName} does not accept a selection`,
      );
    }

    if (!contract.resumeSchema.safeParse(resumeData).success) {
      throw new InvalidSelectionException(
        `resumeData is not a valid answer for ${pending.toolName}`,
      );
    }

    const offered = contract.offeredIds(pending.suspendPayload);

    // `null` is not `[]`: the payload could not be read, which is this server's
    // problem and not the traveller's. Reported as a validation failure because
    // there is nothing the client can do differently, but with a message that
    // does not blame their choice.
    if (offered === null) {
      throw new InvalidSelectionException(
        'The pending selection could not be read back from its run',
      );
    }

    const chosen = contract.chosenIds(resumeData);
    const unknown = chosen.filter((id) => !offered.includes(id));

    if (chosen.length === 0 || unknown.length > 0) {
      throw new InvalidSelectionException(
        'The chosen option was not one of the options offered',
      );
    }
  }
}

/**
 * The selection-pending call on a run, narrowed and optionally matched by id.
 *
 * **`requiresApproval` is tested first and that is the load-bearing line.** An
 * approval entry and a selection entry are the same type with mutually
 * exclusive fields (`@mastra/core/dist/agent/agent.d.ts:62-71`), so a predicate
 * that reached for `suspendPayload` before deciding the family would match an
 * approval whose payload happens to be undefined. `ApprovalsService` leads with
 * the same test for the mirror-image reason.
 *
 * The tool must also be one the registry knows how to resume. A suspension this
 * server cannot validate an answer for is one it should not advertise as
 * pending, because the only thing a client could do with it is send an answer
 * that is rejected.
 *
 * A free function rather than a method: it reads nothing off the instance, and
 * keeping it out of the class makes it obvious that discovery involves no
 * second storage call.
 */
function pendingSelectionOf(
  run: AgentRun,
  toolCallId?: string,
): PendingSelectionRun | null {
  const match = run.toolCalls.find(
    (call: AgentRunToolCall) =>
      !call.requiresApproval &&
      typeof call.toolCallId === 'string' &&
      typeof call.toolName === 'string' &&
      selectionContractFor(call.toolName) !== undefined &&
      call.suspendPayload !== undefined &&
      (toolCallId === undefined || call.toolCallId === toolCallId),
  );

  if (!match?.toolCallId || !match.toolName) {
    return null;
  }

  return {
    runId: run.runId,
    toolCallId: match.toolCallId,
    toolName: match.toolName,
    suspendPayload: match.suspendPayload,
    suspendedAt: run.suspendedAt,
  };
}
