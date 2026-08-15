import { MASTRA_RESOURCE_ID_KEY } from '@mastra/core/request-context';
import type { ToolExecutionContext } from '@mastra/core/tools';

/**
 * The caller's id, from the one key that carries it.
 *
 * **The single identity read on this server**, shared by all four tools since
 * stage 5. Having exactly one of these is the point: hard rule 4 says a user id
 * never comes from the model, and a rule enforced in one four-line function is
 * one a reviewer can check, where the same logic pasted into four `execute`
 * bodies is four chances to reach for `input.userId` instead.
 *
 * `MASTRA_RESOURCE_ID_KEY` is set only by `createAgentRequestContext(user)`,
 * from a verified JWT. Over MCP the runtime hands the tool a **fresh**
 * `RequestContext` built from the transport's `extra`
 * (`@mastra/mcp/dist/index.js:36511`), so this is `undefined` there — which is
 * the whole reason the stdio path is bound to demo sources instead.
 *
 * `get` is typed as returning a string but answers `undefined` for a key that
 * was never set; widening the local is what makes the callers' guards real
 * checks rather than dead code.
 */
export function callerFrom(context: ToolExecutionContext): string | undefined {
  const userId: string | undefined = context?.requestContext?.get(
    MASTRA_RESOURCE_ID_KEY,
  );

  return userId;
}
