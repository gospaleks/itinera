import type { z } from 'zod';

import {
  StaySelectionResumeSchema,
  StaySelectionSuspendSchema,
} from './supply.schemas';
import { SEARCH_STAYS_TOOL_ID } from './travel-supply.constants';

/**
 * What the HTTP layer needs in order to check a traveller's answer, without
 * knowing anything about stays.
 *
 * **Why this exists rather than `agent.listTools()`.** The obvious way to find a
 * tool's `resumeSchema` is to ask the agent for its tools and read the field off
 * the one named in the snapshot. That resolves the agent's *dynamic* `tools`
 * function — which awaits `loadMcpTools()` — so on a cold process a resume
 * request would spawn `npx -y @mapbox/mcp-server` and wait for a registry
 * download before it could reject a malformed body (CLAUDE.md §4.6.15). It is
 * the same cost that made `capabilities.maps` read configuration instead of the
 * resolved tool set (§4.10.9), and here it would be paid on the critical path of
 * every selection.
 *
 * A static registry is also *more* correct, not merely cheaper: only tools this
 * project wrote can suspend at all. An MCP tool has no `suspendSchema`
 * (`@mastra/mcp` never sets one) and `requireApproval` is answered on a
 * different route, so there is no tool outside this file that could ever appear
 * here. A lookup that can only find the right answers cannot be pointed at the
 * wrong one.
 *
 * **Adding `search_activities` later is one entry.** That tool's multi-select
 * suspend is plan 05 stage 3's named cut-first item and was cut; `chosenIds`
 * returns an array precisely so the multi-select case needs no change to the
 * service that consumes this.
 */
export interface SelectionContract {
  /**
   * What `resumeData` must satisfy.
   *
   * Validated at the HTTP edge **as well as** by Mastra, and the duplication is
   * the point. Mastra validates `resumeData` against `resumeSchema` before
   * `execute` runs (`tool-qGw4ZhYO.js:667-670`) — but that happens inside the
   * resumed run, past `writeHead`, where `AllExceptionsFilter` returns early on
   * `headersSent` (§4.5.17). So a malformed answer would arrive as an error
   * object inside a tool result rather than as a 400 the client can act on.
   * Checking here is what buys the error envelope.
   */
  readonly resumeSchema: z.ZodType;

  /**
   * The option ids that were actually offered, or `null` when the payload is
   * not one this contract recognises.
   *
   * `null` rather than `[]`, because the two mean opposite things: an empty
   * list would say "nothing was offered, so nothing can be chosen", while an
   * unreadable payload means this server cannot judge the answer at all. The
   * service reports them differently.
   */
  offeredIds(suspendPayload: unknown): readonly string[] | null;

  /**
   * What the traveller picked, from `resumeData` that has already passed
   * {@link resumeSchema}.
   *
   * An array for a single-select tool too, so the multi-select case is a
   * different contract rather than a different code path in the caller.
   */
  chosenIds(resumeData: unknown): readonly string[];
}

/**
 * A `Map` rather than an object literal, deliberately.
 *
 * The key is a tool name read out of a stored run snapshot. On a plain object,
 * a lookup for `constructor` or `toString` returns something truthy from the
 * prototype, and the caller would then treat `Object`'s constructor as a
 * selection contract. `Map.get` has no prototype chain to fall through to, so
 * the whole class of question does not arise.
 */
const CONTRACTS = new Map<string, SelectionContract>([
  [
    SEARCH_STAYS_TOOL_ID,
    {
      resumeSchema: StaySelectionResumeSchema,

      offeredIds: (suspendPayload) => {
        const parsed = StaySelectionSuspendSchema.safeParse(suspendPayload);

        return parsed.success
          ? parsed.data.options.map((option) => option.id)
          : null;
      },

      chosenIds: (resumeData) => {
        const parsed = StaySelectionResumeSchema.safeParse(resumeData);

        // Re-parsed rather than trusting the caller to have done it, because a
        // caller that skipped the parse would otherwise get `[]` here and see
        // "chose nothing" instead of "sent something unreadable". Cheap, and it
        // makes the two failures impossible to confuse.
        return parsed.success ? [parsed.data.selectedOptionId] : [];
      },
    },
  ],
]);

/** The contract for a tool that suspends for a choice, if it is one. */
export function selectionContractFor(
  toolName: string,
): SelectionContract | undefined {
  return CONTRACTS.get(toolName);
}

/** Whether a suspended call is a selection this server knows how to resume. */
export function isSelectionTool(toolName: string): boolean {
  return CONTRACTS.has(toolName);
}
