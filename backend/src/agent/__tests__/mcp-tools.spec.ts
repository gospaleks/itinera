import { RequestContext } from '@mastra/core/request-context';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import {
  FRANKFURTER_CALLS_PER_TURN,
  FRANKFURTER_SERVER_NAME,
  serviceLabelFor,
} from '../../mcp/mcp.constants';
import type { McpToolSet } from '../../mcp/mcp.types';
import { UpstreamError, describeUpstreamFailure } from '../tools/http';
import {
  createCallBudget,
  wrapMcpTools,
  type McpToolFailure,
} from '../tools/mcp-tools';
import { recordProgress, type ProgressRecorder } from './stub-fetch';

/**
 * The wrapper that makes an MCP tool safe to run inside a streaming turn.
 *
 * **What is actually being defended.** Native tools were written under the rule
 * that a tool never throws (CLAUDE.md §4.5.39), because a throw after the
 * response has begun streaming truncates the reply and cannot become an error
 * envelope. Tools that arrive over MCP were written by somebody else, and
 * `@mastra/mcp`'s own `onToolError: 'return'` does not cover the cases that
 * matter — it only inspects a result that already came back, while the
 * `callTool` await above it rejects on transport failure, timeout and abort.
 * Every assertion below is about that gap, or about the spend cap.
 *
 * No client, no subprocess, no network: the fixtures are ordinary `createTool`
 * tools standing in for what `MCPClient.listTools()` would have returned.
 */

const KEY = 'mapbox_directions_tool';

interface ToolCall {
  input: unknown;
  signalAborted: boolean;
}

/**
 * A fake MCP tool that records its calls.
 *
 * `behaviour` decides what one call does, so a spec can make it succeed, throw,
 * hang, or answer with an MCP error result without a second fixture per case.
 */
function fakeMcpTool(
  behaviour: (call: number) => Promise<unknown> = () =>
    Promise.resolve({ route: 'ok' }),
) {
  const calls: ToolCall[] = [];

  const tool = createTool({
    id: KEY,
    description: 'Fake directions tool standing in for one Mapbox advertises.',
    inputSchema: z.object({ from: z.string(), to: z.string() }),
    execute: (input: unknown, context: { abortSignal?: AbortSignal }) => {
      calls.push({
        input,
        signalAborted: context?.abortSignal?.aborted ?? false,
      });
      return behaviour(calls.length);
    },
  } as never);

  return { tool, calls };
}

function setOf(tool: unknown): McpToolSet {
  return { [KEY]: tool as McpToolSet[string] };
}

/** Runs a wrapped tool the way Mastra would, with a progress recorder. */
async function run(
  tools: McpToolSet,
  input: Record<string, unknown> = { from: 'Niš', to: 'Beograd' },
  options: { writer?: ProgressRecorder['writer']; signal?: AbortSignal } = {},
): Promise<unknown> {
  const tool = tools[KEY] as {
    execute: (input: never, context: never) => Promise<unknown>;
  };

  return tool.execute(
    input as never,
    {
      writer: options.writer,
      abortSignal: options.signal,
    } as never,
  );
}

describe('createCallBudget', () => {
  it('allows exactly its limit', () => {
    const budget = createCallBudget(3);

    expect([budget.take(), budget.take(), budget.take()]).toEqual([
      true,
      true,
      true,
    ]);
    expect(budget.take()).toBe(false);
    expect(budget.used).toBe(3);
  });

  it('reports its limit, so a refusal can name the number', () => {
    expect(createCallBudget(6).limit).toBe(6);
  });
});

describe('wrapMcpTools', () => {
  it('keeps the wrapped tool a Mastra tool', () => {
    // Asserted rather than assumed. `Tool` sets its marker as an own enumerable
    // symbol property, so an object spread copies it — but if that ever stopped
    // being true, Mastra would silently reclassify these as Vercel tools and
    // re-validate their output, and nothing would say so.
    const { tool } = fakeMcpTool();
    const wrapped = wrapMcpTools(setOf(tool), { budget: createCallBudget(6) })[
      KEY
    ];

    const markers = Object.getOwnPropertySymbols(tool);
    expect(markers.length).toBeGreaterThan(0);
    expect(Object.getOwnPropertySymbols(wrapped)).toEqual(markers);
  });

  it('preserves the identity and schemas the model sees', () => {
    const { tool } = fakeMcpTool();
    const wrapped = wrapMcpTools(setOf(tool), { budget: createCallBudget(6) });

    // The record key is what Mastra puts on the wire (§4.5.40), so a wrapper
    // that re-keyed would rename every Mapbox tool.
    expect(Object.keys(wrapped)).toEqual([KEY]);
    expect(wrapped[KEY]?.id).toBe(tool.id);
    expect(wrapped[KEY]?.description).toBe(tool.description);
    expect(wrapped[KEY]?.inputSchema).toBe(tool.inputSchema);
  });

  it('passes input through and returns the result untouched on success', async () => {
    const { tool, calls } = fakeMcpTool();
    const wrapped = wrapMcpTools(setOf(tool), { budget: createCallBudget(6) });

    const result = await run(wrapped);

    expect(result).toEqual({ route: 'ok' });
    expect(calls[0]?.input).toEqual({ from: 'Niš', to: 'Beograd' });
  });

  describe('the per-turn budget', () => {
    it('refuses past the limit without calling the server', async () => {
      const { tool, calls } = fakeMcpTool();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(2),
      });

      await run(wrapped);
      await run(wrapped);
      const refused = (await run(wrapped)) as McpToolFailure;

      // Not calling upstream is the whole point — a cap that still spends the
      // request caps nothing that costs money.
      expect(calls).toHaveLength(2);
      expect(refused.ok).toBe(false);
      expect(refused.reason).toContain('2');
    });

    it('refuses without throwing', async () => {
      const { tool } = fakeMcpTool();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(0),
      });

      // A throw here would truncate the user's reply mid-stream.
      await expect(run(wrapped)).resolves.toMatchObject({ ok: false });
    });

    it('is shared across every tool from one server', async () => {
      // The case that actually costs money: a model reaching for two different
      // Mapbox tools in one step. A budget per tool would bound neither.
      const first = fakeMcpTool();
      const second = fakeMcpTool();
      const budget = createCallBudget(1);
      const wrapped = wrapMcpTools(
        {
          mapbox_directions_tool: first.tool as McpToolSet[string],
          mapbox_isochrone_tool: second.tool as McpToolSet[string],
        },
        { budget },
      );

      const call = (key: string) =>
        (
          wrapped[key] as {
            execute: (i: never, c: never) => Promise<unknown>;
          }
        ).execute({} as never, {} as never);

      await call('mapbox_directions_tool');
      const refused = (await call('mapbox_isochrone_tool')) as McpToolFailure;

      expect(refused.ok).toBe(false);
      expect(second.calls).toHaveLength(0);
    });

    describe('when no budget is forced, so it is resolved per turn', () => {
      // The production path, and the one that was wrong first. Mastra wraps the
      // tools once per model *step*, so a budget scoped to a wrapping bounds a
      // step and not a turn — which for a looping agent is no bound at all. The
      // turn is identified by its `RequestContext`, the object
      // `createAgentRequestContext` builds once per HTTP request.
      const turn = () => new RequestContext();

      const callWith = (tools: McpToolSet, requestContext: RequestContext) =>
        (
          tools[KEY] as { execute: (i: never, c: never) => Promise<unknown> }
        ).execute({ from: 'a', to: 'b' } as never, { requestContext } as never);

      it('shares one budget across separate wrappings of the same turn', async () => {
        const { tool, calls } = fakeMcpTool();
        const context = turn();

        // Three wrappings, as three model steps would produce.
        await callWith(wrapMcpTools(setOf(tool), { limit: 2 }), context);
        await callWith(wrapMcpTools(setOf(tool), { limit: 2 }), context);
        const third = (await callWith(
          wrapMcpTools(setOf(tool), { limit: 2 }),
          context,
        )) as McpToolFailure;

        expect(calls).toHaveLength(2);
        expect(third.ok).toBe(false);
      });

      it('starts the next turn with a full budget', async () => {
        const { tool, calls } = fakeMcpTool();
        const tools = wrapMcpTools(setOf(tool), { limit: 1 });

        await callWith(tools, turn());
        await callWith(tools, turn());

        // Otherwise a long conversation would slowly lose its map access.
        expect(calls).toHaveLength(2);
      });

      it('falls back to a wrapping-scoped budget with no request context', async () => {
        // A tool executed outside a turn — a unit spec, in practice. Degrading
        // to the old per-wrapping bound is right; degrading to *no* bound is
        // not.
        const { tool, calls } = fakeMcpTool();
        const tools = wrapMcpTools(setOf(tool), { limit: 1 });

        await run(tools);
        const second = (await run(tools)) as McpToolFailure;

        expect(calls).toHaveLength(1);
        expect(second.ok).toBe(false);
      });
    });
  });

  describe('failure handling', () => {
    it('turns a thrown transport error into a sentence, not an exception', async () => {
      // The gap `onToolError: 'return'` leaves open: this rejection comes from
      // the `callTool` await, which that setting never sees.
      const { tool } = fakeMcpTool(() =>
        Promise.reject(new Error('fetch failed')),
      );
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      const result = (await run(wrapped)) as McpToolFailure;

      expect(result.ok).toBe(false);
      // The same vocabulary the native tools use, so a user cannot tell from
      // the wording which upstream was the one that broke.
      expect(result.reason).toBe('The map service could not be reached.');
    });

    it('reports a timeout when the call outlives its deadline', async () => {
      const { tool } = fakeMcpTool(
        () => new Promise((resolve) => setTimeout(resolve, 200)),
      );
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
        timeoutMs: 20,
      });

      const result = (await run(wrapped)) as McpToolFailure;

      expect(result).toMatchObject({ ok: false });
      expect(result.reason).toBe('The map service did not respond in time.');
    });

    it('gives up on a tool that ignores its abort signal', async () => {
      // The reason the deadline is raced rather than merely forwarded. A
      // cooperative tool would reject when its signal fires; this one does not
      // even look at it, and the reply must still not hang. @mastra/mcp uses a
      // single timeout for both connect and every tool call, so the value that
      // survives a cold `npx` download is far too long to wait mid-stream.
      const { tool } = fakeMcpTool(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ late: true }), 300),
          ),
      );
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
        timeoutMs: 20,
      });

      const started = Date.now();
      const result = (await run(wrapped)) as McpToolFailure;

      expect(result.ok).toBe(false);
      // Returned on our deadline, not on the tool's.
      expect(Date.now() - started).toBeLessThan(200);
    });

    it('still hands the signal down, so a cooperative tool cancels', async () => {
      const { tool, calls } = fakeMcpTool();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
        timeoutMs: 20,
      });

      await run(wrapped);

      // Abandoning a call is the fallback; cancelling it is the intent.
      expect(calls[0]?.signalAborted).toBe(false);
      expect(calls).toHaveLength(1);
    });

    it('normalises an MCP error result that came back as a value', async () => {
      // `onToolError: 'return'` hands this straight through, and
      // `structuredContent` can hide the flag entirely — so a result that
      // reports an error must not be mistaken for data.
      const { tool } = fakeMcpTool(() =>
        Promise.resolve({
          isError: true,
          content: [{ type: 'text', text: 'No route between those points.' }],
        }),
      );
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      const result = (await run(wrapped)) as McpToolFailure;

      expect(result.ok).toBe(false);
      expect(result.reason).toBe('No route between those points.');
    });

    it('rethrows when the caller hung up', async () => {
      // The one case where silence is right: the client is gone, so there is
      // nobody to read a polite explanation. Identical to requestJson's rule.
      const controller = new AbortController();
      const { tool } = fakeMcpTool(() => {
        controller.abort();
        return Promise.reject(new Error('aborted'));
      });
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      await expect(
        run(wrapped, { from: 'a', to: 'b' }, { signal: controller.signal }),
      ).rejects.toThrow('aborted');
    });
  });

  describe('progress events', () => {
    it('brackets a successful call', async () => {
      const { tool } = fakeMcpTool();
      const progress = recordProgress();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      await run(wrapped, { from: 'a', to: 'b' }, { writer: progress.writer });

      expect(
        progress.chunks.map((c) => (c.data as { status: string }).status),
      ).toEqual(['fetching', 'done']);
      // Transient, or "Looking at the map…" is written into the transcript and
      // replayed on every history read (§4.5.42).
      expect(progress.chunks.every((c) => c.transient)).toBe(true);
      expect(progress.chunks.every((c) => c.type === 'data-agent-step')).toBe(
        true,
      );
    });

    it('ends on failed when the call fails', async () => {
      const { tool } = fakeMcpTool(() => Promise.reject(new Error('nope')));
      const progress = recordProgress();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      await run(wrapped, { from: 'a', to: 'b' }, { writer: progress.writer });

      expect(
        progress.chunks.map((c) => (c.data as { status: string }).status),
      ).toEqual(['fetching', 'failed']);
    });

    it('reports a capped call as failed and nothing else', async () => {
      const { tool } = fakeMcpTool();
      const progress = recordProgress();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(0),
      });

      await run(wrapped, { from: 'a', to: 'b' }, { writer: progress.writer });

      // No `fetching`: nothing was fetched.
      expect(
        progress.chunks.map((c) => (c.data as { status: string }).status),
      ).toEqual(['failed']);
    });

    it('runs without a writer at all', async () => {
      // `writer` is genuinely absent outside a stream, including here.
      const { tool } = fakeMcpTool();
      const wrapped = wrapMcpTools(setOf(tool), {
        budget: createCallBudget(6),
      });

      await expect(run(wrapped)).resolves.toEqual({ route: 'ok' });
    });
  });

  /**
   * Stage 4 puts a second server behind this wrapper, and everything the user
   * can see used to be the literal word "map".
   */
  describe('with more than one server', () => {
    const CURRENCY_KEY = `${FRANKFURTER_SERVER_NAME}_convert`;

    const callTool = (
      tools: McpToolSet,
      key: string,
      context: Record<string, unknown> = {},
    ) =>
      (
        tools[key] as { execute: (i: never, c: never) => Promise<unknown> }
      ).execute({ from: 'EUR', to: 'RSD' } as never, context as never);

    it('names the failing service correctly for each server', async () => {
      // The defect this replaces: a failed currency conversion told the user
      // that the *map* service could not be reached, because the wrapper was
      // written when Mapbox was the only server it would ever see.
      const map = fakeMcpTool(() => Promise.reject(new Error('fetch failed')));
      const money = fakeMcpTool(() =>
        Promise.reject(new Error('fetch failed')),
      );

      const wrapped = wrapMcpTools({
        [KEY]: map.tool as McpToolSet[string],
        [CURRENCY_KEY]: money.tool as McpToolSet[string],
      });

      expect(((await callTool(wrapped, KEY)) as McpToolFailure).reason).toBe(
        'The map service could not be reached.',
      );
      expect(
        ((await callTool(wrapped, CURRENCY_KEY)) as McpToolFailure).reason,
      ).toBe('The exchange rate service could not be reached.');
    });

    it('fails in the same words as the native tool it is the twin of', () => {
      // Load-bearing for stage 4 rather than cosmetic. The measurement compares
      // the native `convert_currency` against this server, and "the two arms
      // are indistinguishable to the user when they fail" is one of its
      // results — so the sentence has to come out of the same function with the
      // same service word the native tool already passes.
      expect(
        describeUpstreamFailure(
          new UpstreamError('timeout', 'irrelevant'),
          serviceLabelFor(FRANKFURTER_SERVER_NAME),
        ),
      ).toBe('The exchange rate service did not respond in time.');
    });

    it('gives each server its own per-turn budget', async () => {
      // Otherwise a chatty currency loop spends the map lookups the user is
      // actually waiting on — and the two servers' costs are unrelated: Mapbox
      // bills per call with no hard cap, Frankfurter is free and keyless.
      const map = fakeMcpTool();
      const money = fakeMcpTool();
      const context = new RequestContext();

      const wrapped = wrapMcpTools(
        {
          [KEY]: map.tool as McpToolSet[string],
          [CURRENCY_KEY]: money.tool as McpToolSet[string],
        },
        { limit: 1 },
      );

      await callTool(wrapped, CURRENCY_KEY, { requestContext: context });
      const mapResult = await callTool(wrapped, KEY, {
        requestContext: context,
      });

      // The currency call spent the currency budget and nothing else.
      expect(mapResult).toEqual({ route: 'ok' });
      expect(map.calls).toHaveLength(1);
      expect(money.calls).toHaveLength(1);
    });

    it('defaults each server to its own configured limit', async () => {
      // With no explicit `limit`, Mapbox gets its spend guard and Frankfurter
      // its looser loop guard, rather than both getting whichever number
      // happened to be the module default.
      const money = fakeMcpTool();
      const wrapped = wrapMcpTools({
        [CURRENCY_KEY]: money.tool as McpToolSet[string],
      });
      const context = new RequestContext();

      for (let i = 0; i < FRANKFURTER_CALLS_PER_TURN; i += 1) {
        await callTool(wrapped, CURRENCY_KEY, { requestContext: context });
      }

      const refused = (await callTool(wrapped, CURRENCY_KEY, {
        requestContext: context,
      })) as McpToolFailure;

      expect(money.calls).toHaveLength(FRANKFURTER_CALLS_PER_TURN);
      expect(refused.ok).toBe(false);
      expect(refused.reason).toContain('exchange rate');
      expect(refused.reason).toContain(String(FRANKFURTER_CALLS_PER_TURN));
    });

    it('preserves `mcpMetadata`, which is what makes the two paths tell apart', () => {
      // Not decoration. `@mastra/core` chooses `spanType: 'mcp_tool_call'` over
      // `'tool_call'` purely on the presence of `tool.mcpMetadata`
      // (`dist/utils-CCbB2dG1.js:444`), and `@mastra/mcp` stamps it on every
      // tool it builds (`dist/index.js:32280`). That flag is the whole
      // discriminator the stage 4 measurement reads out of `mastra_ai_spans`,
      // and this wrapper returns `{ ...tool, execute }` — so it survives only
      // because the property is own and enumerable. If that ever stopped being
      // true, the experiment would silently compare `tool_call` against
      // `tool_call` and nothing would fail.
      const { tool } = fakeMcpTool();
      const withMeta = Object.assign(tool, {
        mcpMetadata: { serverName: FRANKFURTER_SERVER_NAME },
      });

      const wrapped = wrapMcpTools({
        [CURRENCY_KEY]: withMeta as McpToolSet[string],
      })[CURRENCY_KEY];

      expect(wrapped).toHaveProperty(
        'mcpMetadata.serverName',
        FRANKFURTER_SERVER_NAME,
      );
    });
  });
});
