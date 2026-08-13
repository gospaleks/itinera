import {
  MASTRA_RESOURCE_ID_KEY,
  RequestContext,
} from '@mastra/core/request-context';

import {
  emptyPreferences,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../../modules/users/dto';
import { createTravelProfileTools } from '../profile.tools';
import {
  GET_TRAVELER_PROFILE_TOOL_ID,
  UPDATE_PREFERENCES_TOOL_ID,
} from '../travel-profile.constants';
import { DEMO_PROFILE, createDemoProfileSource } from '../travel-profile.demo';
import type { TravelProfileSource } from '../travel-profile.types';

/**
 * The profile tools, driven directly rather than through a server or an agent.
 *
 * **What this defends.** Two things the protocol spec above cannot see, because
 * over MCP there is never a caller to scope to:
 *
 * 1. **Identity comes from `requestContext` and from nowhere else.** The tool
 *    must read `MASTRA_RESOURCE_ID_KEY` — the key only
 *    `createAgentRequestContext(user)` sets, from a verified JWT — and must
 *    ignore anything that arrives as input. That is hard rule 4, and it is the
 *    single assertion in this stage most worth having.
 * 2. **The tools never throw.** They run inside a reply that has already begun
 *    streaming, where an exception truncates the answer and can never become the
 *    error envelope (CLAUDE.md §4.5.17, §4.5.39).
 *
 * **Faked:** the data source, which is the seam the whole design turns on. No
 * `jest.mock` anywhere — a source is a two-method object, so a spec writes one.
 */

/** The execution context Mastra hands a tool, with only the parts these tools read. */
const contextFor = (userId?: string) => {
  const requestContext = new RequestContext();

  if (userId) {
    requestContext.set(MASTRA_RESOURCE_ID_KEY, userId);
  }

  return { requestContext } as never;
};

const USER = '0199f2f0-0000-7000-8000-000000000001';

/** Records what it was asked, so a spec can assert *which* user was read. */
function recordingSource(profile: TravelPreferences = emptyPreferences()): {
  source: TravelProfileSource;
  reads: (string | undefined)[];
  writes: { userId: string | undefined; patch: UpdatePreferencesRequest }[];
} {
  const reads: (string | undefined)[] = [];
  const writes: {
    userId: string | undefined;
    patch: UpdatePreferencesRequest;
  }[] = [];

  return {
    reads,
    writes,
    source: {
      read: (userId) => {
        reads.push(userId);
        return Promise.resolve(userId ? profile : null);
      },
      update: (userId, patch) => {
        writes.push({ userId, patch });
        return Promise.resolve(userId ? profile : null);
      },
    },
  };
}

/** A source whose every method rejects, for the never-throw assertions. */
const brokenSource: TravelProfileSource = {
  read: () => Promise.reject(new Error('the database is on fire')),
  update: () => Promise.reject(new Error('the database is still on fire')),
};

const runRead = (source: TravelProfileSource, userId?: string) => {
  const tool = createTravelProfileTools(source)[GET_TRAVELER_PROFILE_TOOL_ID];

  return tool.execute!({}, contextFor(userId)) as Promise<{
    ok: boolean;
    reason: string | null;
    profile: TravelPreferences | null;
  }>;
};

const runWrite = (
  source: TravelProfileSource,
  patch: UpdatePreferencesRequest,
  userId?: string,
) => {
  const tool = createTravelProfileTools(source)[UPDATE_PREFERENCES_TOOL_ID];

  return tool.execute!(patch, contextFor(userId)) as Promise<{
    ok: boolean;
    reason: string | null;
    profile: TravelPreferences | null;
    updated: string[];
  }>;
};

describe('createTravelProfileTools', () => {
  it('registers both tools under their ids, which are their wire names', () => {
    const tools = createTravelProfileTools(createDemoProfileSource());

    expect(Object.keys(tools).sort()).toEqual(
      [GET_TRAVELER_PROFILE_TOOL_ID, UPDATE_PREFERENCES_TOOL_ID].sort(),
    );
    expect(tools[GET_TRAVELER_PROFILE_TOOL_ID].id).toBe(
      GET_TRAVELER_PROFILE_TOOL_ID,
    );
  });

  it('describes each tool, since the description is what the model chooses on', () => {
    const tools = createTravelProfileTools(createDemoProfileSource());

    for (const tool of Object.values(tools)) {
      expect(tool.description.length).toBeGreaterThan(40);
    }
  });

  it('declares the approval gate on the write tool and on nothing else', () => {
    // **This flag protects one of the two paths this definition serves**, and
    // the spec is written to keep that honest rather than to celebrate it. On
    // the agent path Mastra pauses before `execute` and emits a
    // `tool-call-approval` chunk. On the MCP path it is inert: the `tools/call`
    // handler validates arguments (`@mastra/mcp/dist/index.js:35169`) and calls
    // `execute` (`:35256`) without ever reading the field — which is half the
    // argument for binding the stdio server to a demo document rather than to
    // real user rows (ADR-0003, finding 2).
    //
    // `travel-profile.server.spec.ts` is the other half of the pair: it drives a
    // real MCP client against this same tool and watches the write go through
    // *ungated*. Both are needed, because either one alone reads as a claim
    // about the whole system.
    const tools = createTravelProfileTools(createDemoProfileSource());

    expect(tools[UPDATE_PREFERENCES_TOOL_ID].requireApproval).toBe(true);

    // `false`, not `undefined`: `createTool` normalises an unset flag rather
    // than leaving the property off. Asserted exactly, because a loose
    // `toBeFalsy` would keep passing if a later version started returning
    // something else falsy for a tool that had quietly become gated.
    expect(tools[GET_TRAVELER_PROFILE_TOOL_ID].requireApproval).toBe(false);
  });

  describe('identity', () => {
    it('reads the caller from the reserved request-context key', async () => {
      const { source, reads } = recordingSource();

      await runRead(source, USER);

      expect(reads).toEqual([USER]);
    });

    it('ignores a user id supplied as tool input on the read', async () => {
      // Hard rule 4, at the one place it could actually be broken. The read
      // tool's input schema is empty, so `userId` is stripped before `execute`
      // runs and the caller reaching the source is the *context's*. What is
      // asserted is the outcome that matters: the model-supplied id reached
      // nothing.
      const { source, reads } = recordingSource();
      const tool =
        createTravelProfileTools(source)[GET_TRAVELER_PROFILE_TOOL_ID];

      await tool.execute!(
        { userId: 'someone-else' } as never,
        contextFor(USER),
      );

      expect(reads).toEqual([USER]);
      expect(reads).not.toContain('someone-else');
    });

    it('rejects a write carrying a user id outright, before the tool body runs', async () => {
      // The write schema is `strictObject`, so an unknown key is rejected rather
      // than stripped — and Mastra's `Tool.execute` wrapper enforces it *before*
      // this tool's own code, answering `{ error: true }` and never calling
      // through. Stronger than "ignored": the call fails and the source is never
      // touched.
      const { source, writes } = recordingSource();

      const result = (await runWrite(
        source,
        { userId: 'someone-else', pace: 'packed' } as never,
        USER,
      )) as unknown as { error?: boolean; message?: string };

      expect(result.error).toBe(true);
      expect(result.message).toContain('userId');
      expect(writes).toHaveLength(0);
    });

    it('normalises the patch before the source sees it', async () => {
      // The other half of "already validated": the value handed to `execute` is
      // the *parsed* one, so the tool never has to repeat the Zod-4 ordering
      // fix that makes `rsd` acceptable (docs/03-backend-conventions.md §3).
      const { source, writes } = recordingSource();

      await runWrite(source, { currency: 'rsd' }, USER);

      expect(writes[0]?.patch).toEqual({ currency: 'RSD' });
    });

    it('declines rather than guessing when no caller is identified', async () => {
      // The stdio path never reaches this tool with the real source — the stdio
      // entry point binds the demo one — but a wiring fault on the agent path
      // would, and the one thing that must not happen then is serving somebody a
      // document that looks like theirs.
      const result = await runRead(recordingSource().source);

      expect(result.ok).toBe(false);
      expect(result.profile).toBeNull();
      expect(result.reason).toContain('No signed-in traveller');
    });

    it('declines a write with no caller, and writes nothing', async () => {
      const { source, writes } = recordingSource();

      const result = await runWrite(source, { pace: 'packed' });

      expect(result.ok).toBe(false);
      expect(result.updated).toEqual([]);
      // The source is still called — it is what decides an unidentified caller
      // has no row — but it answers `null` and nothing is stored.
      expect(writes[0]?.userId).toBeUndefined();
    });
  });

  describe('failure handling', () => {
    it('never throws when the source rejects on read', async () => {
      // Not politeness. A throw here truncates a reply that has already started
      // streaming and can never become the error envelope.
      await expect(runRead(brokenSource, USER)).resolves.toMatchObject({
        ok: false,
      });
    });

    it('never throws when the source rejects on write', async () => {
      await expect(
        runWrite(brokenSource, { pace: 'packed' }, USER),
      ).resolves.toMatchObject({ ok: false, updated: [] });
    });

    it('refuses a patch that names no fields', async () => {
      // Also enforced by the wrapper rather than by the tool body — the
      // `.refine()` on `UpdatePreferencesRequestSchema` survives into every
      // caller, which is why this tool does not re-parse its own input.
      const { source, writes } = recordingSource();

      const result = (await runWrite(source, {}, USER)) as unknown as {
        error?: boolean;
        message?: string;
      };

      expect(result.error).toBe(true);
      expect(result.message).toContain('at least one field to update');
      expect(writes).toHaveLength(0);
    });
  });

  describe('what the model is shown', () => {
    it('renders only the fields the traveller has set', async () => {
      const tool = createTravelProfileTools(createDemoProfileSource())[
        GET_TRAVELER_PROFILE_TOOL_ID
      ];

      const output = await runRead(createDemoProfileSource(), USER);
      const shown = tool.toModelOutput!(output) as { value: string };

      expect(shown.value).toContain(`homeCity: ${DEMO_PROFILE.homeCity}`);
      // `schemaVersion` is the server's bookkeeping and means nothing to a
      // model; spending tokens on it every read would be pure cost.
      expect(shown.value).not.toContain('schemaVersion');
    });

    it('says so plainly when nothing has been saved', async () => {
      const tool = createTravelProfileTools(recordingSource().source)[
        GET_TRAVELER_PROFILE_TOOL_ID
      ];

      const output = await runRead(recordingSource().source, USER);
      const shown = tool.toModelOutput!(output) as { value: string };

      expect(shown.value).toContain('has not saved any preferences');
    });
  });

  describe('elicitation', () => {
    /** A context carrying an `mcp` block, as a real MCP call would. */
    const mcpContext = (
      elicit: () => Promise<{ action: string; content?: unknown }>,
    ) =>
      ({
        requestContext: (() => {
          const context = new RequestContext();
          context.set(MASTRA_RESOURCE_ID_KEY, USER);
          return context;
        })(),
        mcp: { elicitation: { sendRequest: elicit } },
      }) as never;

    const writeWith = (source: TravelProfileSource, context: never) =>
      createTravelProfileTools(source)[UPDATE_PREFERENCES_TOOL_ID].execute!(
        { pace: 'packed' } as never,
        context,
      ) as Promise<{ ok: boolean; updated: string[] }>;

    it('writes when the client accepts', async () => {
      const { source, writes } = recordingSource();

      const result = await writeWith(
        source,
        mcpContext(() => Promise.resolve({ action: 'accept' })),
      );

      expect(result.ok).toBe(true);
      expect(writes).toHaveLength(1);
    });

    it('writes nothing when the client declines', async () => {
      const { source, writes } = recordingSource();

      const result = await writeWith(
        source,
        mcpContext(() => Promise.resolve({ action: 'decline' })),
      );

      expect(result.ok).toBe(false);
      expect(writes).toHaveLength(0);
    });

    it('writes nothing when the client cancels', async () => {
      const { source, writes } = recordingSource();

      const result = await writeWith(
        source,
        mcpContext(() => Promise.resolve({ action: 'cancel' })),
      );

      expect(result.ok).toBe(false);
      expect(writes).toHaveLength(0);
    });

    it('honours an explicit refusal inside an accepted form', async () => {
      // `accept` means the form came back, not that the answer was yes.
      const { source, writes } = recordingSource();

      const result = await writeWith(
        source,
        mcpContext(() =>
          Promise.resolve({ action: 'accept', content: { confirm: false } }),
        ),
      );

      expect(result.ok).toBe(false);
      expect(writes).toHaveLength(0);
    });

    it('degrades to writing when the client cannot elicit', async () => {
      // The behaviour that matters most, because the alternative is a hang. A
      // client that never advertised the capability makes `elicitInput()`
      // reject, and this project's own MCP client is such a client — it declines
      // to advertise elicitation deliberately (CLAUDE.md §4.6.16), so degrading
      // is the posture we already rely on Mapbox's server taking towards us.
      const { source, writes } = recordingSource();

      const result = await writeWith(
        source,
        mcpContext(() =>
          Promise.reject(new Error('no elicitation capability')),
        ),
      );

      expect(result.ok).toBe(true);
      expect(writes).toHaveLength(1);
    });

    it('does not elicit at all on the agent path', async () => {
      // There is no `mcp` block on an in-process tool call, so nothing is asked
      // and the write proceeds. HITL there is stage 3's `requireApproval`, which
      // the MCP path cannot use — `tools/call` never reads that field.
      const { source, writes } = recordingSource();

      const result = await runWrite(source, { pace: 'packed' }, USER);

      expect(result.ok).toBe(true);
      expect(writes).toHaveLength(1);
    });
  });
});
