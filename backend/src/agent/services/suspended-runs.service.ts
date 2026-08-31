import type { AgentRun } from '@mastra/core/agent';
import type { Mastra } from '@mastra/core/mastra';
import { Inject, Injectable } from '@nestjs/common';

import { TRAVEL_AGENT_ID } from '../agents/travel.agent';
import { MASTRA_INSTANCE } from '../mastra.provider';
import { resourceIdFrom, type AgentRequestContext } from '../request-context';
import { ThreadsService } from './threads.service';

/**
 * Finding the runs a conversation has paused, for whichever reason.
 *
 * **Discovery is shared; interpretation is not**, and the split is the whole
 * design. A run can pause on two different things — a tool-call approval
 * (`requireApproval`) and a tool that called `suspend()` — and on an
 * `AgentRunToolCall` the two are **mutually exclusive**: an approval carries
 * `args` and a suspension carries `suspendPayload`
 * (`@mastra/core/dist/agent/agent.d.ts:62-71`). Plan 05 §5's reconciliation note
 * is explicit that a predicate written to serve both would silently skip every
 * selection, because `ApprovalsService` matches on `isArgsRecord(call.args)`
 * and a selection has no `args` at all.
 *
 * So what is genuinely common is only *getting the list*: proving the thread is
 * the caller's, asking storage with the resource id from the JWT, and ordering
 * the result. `ApprovalsService` and `SelectionsService` each read that list
 * with their own predicate, and neither can accidentally answer the other's
 * question.
 *
 * **Ownership is checked twice on purpose**, exactly as it was when this lived
 * inside `ApprovalsService`: `requireOwned` runs first because it produces the
 * right envelope — 403 for somebody else's thread, 404 for one that does not
 * exist — and the `resourceId` filter is what makes the lookup itself safe
 * rather than merely well-behaved. Neither is redundant, because the first
 * answers *the client* and the second constrains *the query*.
 */
@Injectable()
export class SuspendedRunsService {
  constructor(
    @Inject(MASTRA_INSTANCE) private readonly mastra: Mastra,
    private readonly threads: ThreadsService,
  ) {}

  /**
   * Every run this conversation has waiting, newest first.
   *
   * **The sort is load-bearing rather than tidy.** `listSuspendedRuns`
   * full-scans workflow runs and filters them in memory, promising no order of
   * its own, so "the pending call" would otherwise be whichever row storage
   * happened to return first — correct while there is one, quietly wrong the
   * moment there are two.
   *
   * Not free, for the same reason: it is a scan, not an indexed lookup. Both
   * callers make exactly one of these per request.
   *
   * @throws ThreadNotFoundException @throws ThreadAccessDeniedException
   */
  async list(
    context: AgentRequestContext,
    threadId: string,
  ): Promise<AgentRun[]> {
    await this.threads.requireOwned(context, threadId);

    const { runs } = await this.mastra
      .getAgentById(TRAVEL_AGENT_ID)
      .listSuspendedRuns({
        threadId,
        resourceId: resourceIdFrom(context),
      });

    return [...runs].sort(
      (a, b) => b.suspendedAt.getTime() - a.suspendedAt.getTime(),
    );
  }
}
