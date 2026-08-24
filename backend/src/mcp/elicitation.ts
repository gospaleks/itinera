import type { ToolExecutionContext } from '@mastra/core/tools';
import type {
  ElicitRequest,
  ElicitResult,
} from '@modelcontextprotocol/sdk/types.js';

import { ELICITATION_TIMEOUT_MS } from './mcp.constants';

/**
 * Asks the connected MCP client to confirm a write, when it can be asked.
 *
 * Extracted from `profile.tools.ts` in plan 03 stage 5, when `save_trip` became
 * the second write tool on the profile server, and **moved up here in plan 05
 * stage 2**, when `create_booking` became the first write tool on a *different*
 * one. Nothing in it was ever about the profile: it reads `context.mcp` and the
 * protocol, so a second copy under `travel-supply/` would have been two ideas of
 * one three-path rule — and it is the kind of rule that gets copied *almost*
 * right, which is what the two traps below are.
 *
 * Returns `true` when the write should go ahead. Three paths, all deliberate:
 *
 * - **The agent path** has no `context.mcp` at all, so nothing is asked and the
 *   write proceeds. HITL there is `requireApproval`, which is an agent-runtime
 *   gate — nothing in `@mastra/mcp`'s `tools/call` handler reads that field
 *   (`dist/index.js:35169`, `:35256`), so it could not serve this path.
 * - **A client that advertises elicitation** sees a form; `decline` and `cancel`
 *   both stop the write, and so does an accepted form with the box unchecked.
 * - **A client that does not** makes `elicitInput()` reject, and the write
 *   proceeds. Degrading rather than failing is the same posture Mapbox's own
 *   `search_and_geocode_tool` takes against this project's client, which
 *   advertises no elicitation capability (CLAUDE.md §4.6.16): a half-supported
 *   elicitation must never turn into a hang.
 */
export async function confirmWrite(
  context: ToolExecutionContext,
  message: string,
  summary: string,
  /**
   * The checkbox's own label.
   *
   * Optional, and defaulted to what the two profile tools have always sent, so
   * this promotion changed no form anybody has seen. `create_booking` overrides
   * it, because "Save the changes" is the wrong sentence for confirming a
   * reservation — and a confirmation whose wording does not match the act is
   * exactly the sort of thing a person clicks through without reading.
   */
  confirmLabel = 'Save the changes',
): Promise<boolean> {
  const elicitation = context?.mcp?.elicitation;

  if (!elicitation) {
    return true;
  }

  // The declared and the shipped signatures disagree, and the narrower one is
  // the declaration. `MCPToolExecutionContext.elicitation.sendRequest` is typed
  // with a single parameter (@mastra/core/dist/tools/types.d.ts:171-192), while
  // the implementation forwards a second — `sendRequest: async (request,
  // options) => this.handleElicitationRequest(request, serverInstance, options)`
  // (@mastra/mcp/dist/index.js:35202) — into `Server.elicitInput(request,
  // options)`, whose `RequestOptions` is where `timeout` lives. Widening it here
  // rather than dropping the timeout, because an unbounded elicitation is a hang
  // waiting for a client that never answers.
  //
  // A type *annotation* rather than an `as` assertion, deliberately: a function
  // taking fewer parameters is assignable to one taking more, so this needs no
  // escape hatch — and `eslint --fix` strips an assertion it judges redundant,
  // which silently put the timeout back out of reach once already.
  const send: (
    request: ElicitRequest['params'],
    options?: { timeout?: number },
  ) => Promise<ElicitResult> = elicitation.sendRequest;

  try {
    const result = await send(
      {
        message: `${message}\n\n${summary}`,
        requestedSchema: {
          type: 'object',
          properties: {
            confirm: {
              type: 'boolean',
              title: confirmLabel,
              description: 'Uncheck to leave things as they are.',
            },
          },
          required: ['confirm'],
        },
      },
      // Bounded, because nothing in the protocol obliges a client to answer.
      { timeout: ELICITATION_TIMEOUT_MS },
    );

    return result.action === 'accept' && result.content?.confirm !== false;
  } catch {
    // The client does not support elicitation, or did not answer in time.
    return true;
  }
}
