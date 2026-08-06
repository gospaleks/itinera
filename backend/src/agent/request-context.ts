import {
  MASTRA_RESOURCE_ID_KEY,
  RequestContext,
} from '@mastra/core/request-context';

import type { RequestUser } from '../common';

/**
 * The identity boundary of the agent layer (CLAUDE.md hard rule 4).
 *
 * Everything the agent runtime does on a user's behalf — recalling a thread,
 * writing a message, and from phase 3 calling an MCP tool — is scoped by the
 * resource id carried in this context. Mastra treats
 * `MASTRA_RESOURCE_ID_KEY` as reserved: when it is set, memory operations are
 * forced onto that resource and a thread belonging to anyone else answers 403.
 *
 * The single input is a `RequestUser`, which is what `JwtStrategy.validate()`
 * returns after verifying the access token signature. There is deliberately no
 * overload taking a request, a body, or a `resourceId` string: a client cannot
 * spoof an identity this function has no parameter for, so the guarantee is
 * structural rather than a filter someone has to remember to apply. This
 * matters more here than elsewhere, because the alternative wiring — Mastra's
 * `mapUserToResourceId` through `@mastra/nestjs` — looks correct and silently
 * does nothing (docs/adr/0002-first-party-agent-http-surface.md).
 *
 * A pure function rather than a REQUEST-scoped provider, because request scope
 * propagates to every provider that injects it. Were `MASTRA_INSTANCE` ever to
 * pick it up transitively, NestJS would build a fresh `Mastra`, `PostgresStore`
 * and connection pool per HTTP request, with nothing to warn about it.
 */

/**
 * Exactly one key. `RequestContext.serializeForSpan()` writes primitives
 * straight into `mastra_ai_spans`, so anything added here is persisted with
 * every trace — `email` is intentionally left out rather than forgotten.
 */
export type AgentRequestContextValues = {
  [MASTRA_RESOURCE_ID_KEY]: string;
};

export type AgentRequestContext = RequestContext<AgentRequestContextValues>;

/** Binds the verified caller to the context the agent runtime will act under. */
export function createAgentRequestContext(
  user: RequestUser,
): AgentRequestContext {
  const context: AgentRequestContext = new RequestContext();
  context.set(MASTRA_RESOURCE_ID_KEY, user.id);

  return context;
}

/**
 * Reads the identity back out of a context.
 *
 * Services take the context rather than a `userId`, so this is the one place
 * the value is unwrapped — which is also what makes "the caller cannot
 * influence it" observable in a test rather than merely asserted.
 *
 * `get` is typed as returning `string`, but returns `undefined` for a key that
 * was never set. Widening the local is what lets the guard be a real check
 * instead of dead code. A missing key is a wiring bug, never a user error, so
 * it throws a plain `Error`: `AllExceptionsFilter` renders that as a 500
 * `INTERNAL_ERROR`, which is the honest answer.
 */
export function resourceIdFrom(context: AgentRequestContext): string {
  const resourceId: string | undefined = context.get(MASTRA_RESOURCE_ID_KEY);

  if (!resourceId) {
    throw new Error(
      'Agent request context carries no resource id. It must be built with ' +
        'createAgentRequestContext() from a verified user.',
    );
  }

  return resourceId;
}
