import {
  MASTRA_RESOURCE_ID_KEY,
  RequestContext,
} from '@mastra/core/request-context';

import type { RequestUser } from '../../common';
import {
  createAgentRequestContext,
  resourceIdFrom,
  type AgentRequestContextValues,
} from '../request-context';

const user: RequestUser = {
  id: '0199c0de-0000-7000-8000-000000000001',
  email: 'traveller@example.test',
};

describe('agent request context', () => {
  it('carries the verified user id as the Mastra resource id', () => {
    const context = createAgentRequestContext(user);

    expect(context.get(MASTRA_RESOURCE_ID_KEY)).toBe(user.id);
    expect(resourceIdFrom(context)).toBe(user.id);
  });

  it('uses the reserved key Mastra actually honours', () => {
    // A tripwire, not a tautology. This key is the whole isolation mechanism:
    // Mastra forces memory operations onto it and answers 403 for a thread
    // belonging to anyone else. If an upstream release renamed it, every call
    // here would keep succeeding while silently scoping nothing, so the
    // literal is pinned the same way the lockfile is in supply-chain.spec.ts.
    expect(MASTRA_RESOURCE_ID_KEY).toBe('mastra__resourceId');
  });

  it('puts nothing else in the context', () => {
    const context = createAgentRequestContext(user);

    // RequestContext values are serialised into `mastra_ai_spans`, so every
    // extra key is personal data persisted with every trace. The email is
    // left out by decision; this asserts the decision rather than the comment.
    expect([...context.keys()]).toEqual([MASTRA_RESOURCE_ID_KEY]);
    expect(JSON.stringify([...context.values()])).not.toContain(user.email);
  });

  it('gives each caller an independent context', () => {
    const other: RequestUser = {
      id: '0199c0de-0000-7000-8000-000000000002',
      email: 'other@example.test',
    };

    const first = createAgentRequestContext(user);
    const second = createAgentRequestContext(other);

    expect(resourceIdFrom(first)).toBe(user.id);
    expect(resourceIdFrom(second)).toBe(other.id);
  });

  it('refuses to read an identity out of a context that never had one', () => {
    // The failure mode this guards is a context built by hand somewhere in a
    // later stage: it must fail loudly rather than scope a query to undefined.
    // The generic is spelled out rather than cast: an empty context is a
    // legitimate value of the type, and a cast here would hide the very
    // mismatch this asserts on.
    const bare = new RequestContext<AgentRequestContextValues>();

    expect(() => resourceIdFrom(bare)).toThrow(/no resource id/i);
  });
});
