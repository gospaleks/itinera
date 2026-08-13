import type { Mastra } from '@mastra/core/mastra';
import { createTool } from '@mastra/core/tools';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { z } from 'zod';

import { MASTRA_INSTANCE } from '../src/agent';
import { MAPBOX_CALLS_PER_TURN, type McpToolSet } from '../src/mcp';
import { createRepeatingToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * A tool that arrived over MCP, driven through a whole HTTP turn.
 *
 * **What is faked and what is not.** Only the transport: the loader hands back
 * ordinary `createTool` fakes instead of tools discovered from a subprocess.
 * Everything downstream is production code — the wrapper, the per-turn budget,
 * the deadline, the never-throw envelope, the progress events, Mastra's
 * tool-name derivation, the AI SDK stream, Express, and real PostgreSQL. That
 * split is deliberate: `@mastra/mcp` offers no transport seam for stdio, and
 * spawning `npx -y @mapbox/mcp-server` here would put a registry download and a
 * live third-party API on the critical path of `npm run test:e2e`.
 *
 * What this file therefore does *not* prove is that Mapbox's own server spawns,
 * handshakes and advertises the tools the allowlist names. That is
 * `npm run verify:mapbox`, deliberately outside the suite.
 *
 * **The budget assertion is the one that could not be made any other way, and
 * it has already earned its place.** The cap began as a closure inside the
 * agent's dynamic `tools` field, on the reading that Mastra resolves that field
 * once per `agent.stream()`. This file is what showed it resolves it once per
 * model *step*, so every step was handed a fresh budget and the cap bounded
 * nothing. Neither the types, the stream, nor any single-call test could have
 * said so — the failure mode is a Mapbox bill, not a red test.
 */

const PASSWORD = 'correct horse battery staple';

/** The key `MCPClient.listTools()` would have produced for a Mapbox tool. */
const TOOL_KEY = 'mapbox_directions_tool';

/**
 * The turn this spec drives: three steps of three calls, against the real cap.
 *
 * **Deliberately the shipped constant**, not a smaller limit injected through a
 * seam — proving that a budget of two holds would say nothing about the number
 * the application actually runs with, and that number is what the thesis cites.
 *
 * **And deliberately several calls per step**, because sequential calls cannot
 * reach six at all: Mastra's default `stopWhen` is `stepCountIs(5)`, so a turn
 * gets five steps and four of them at most can be tool calls. Nine calls over
 * three steps exceeds the budget while staying inside that ceiling, and it
 * exercises both dimensions the budget has to bound — across steps, and across
 * the parallel calls within one.
 */
const CALLS_PER_STEP = 3;
const TOOL_STEPS = 3;
const BUDGET = MAPBOX_CALLS_PER_TURN;

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('Agent MCP tool turn (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let mastra: Mastra;
  let toolCalls: unknown[];

  beforeAll(async () => {
    toolCalls = [];

    // Stands in for what the Mapbox server would have advertised. It records
    // its calls, which is how "the third one never reached the server" is
    // asserted rather than inferred from the reply.
    const loadMcpTools = (): Promise<McpToolSet> =>
      Promise.resolve({
        [TOOL_KEY]: createTool({
          id: TOOL_KEY,
          description:
            'Fake directions tool standing in for the one Mapbox advertises.',
          inputSchema: z.object({ from: z.string(), to: z.string() }),
          execute: (input: unknown) => {
            toolCalls.push(input);
            return Promise.resolve({ minutes: 150, km: 240 });
          },
        } as never),
      } as McpToolSet);

    context = await createTestApp({
      agentModel: createRepeatingToolCallingMockModel(
        TOOL_KEY,
        Array.from({ length: TOOL_STEPS }, () =>
          Array.from({ length: CALLS_PER_STEP }, () =>
            JSON.stringify({ from: 'Niš', to: 'Beograd' }),
          ),
        ),
        ['Do Beograda ', 'ima oko 240 km.'],
      ),
      mcpTools: loadMcpTools,
    });

    server = context.app.getHttpServer();

    // A real socket: supertest buffers the body, and the stream is the subject.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    mastra = context.app.get<Mastra>(MASTRA_INSTANCE);
  });

  afterAll(async () => {
    await context.close();
  });

  let body: string;
  let threadId: string;

  beforeAll(async () => {
    const registered = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('mcp-tool-turn'),
        password: PASSWORD,
        displayName: 'MCP Tool Turn E2E',
      });

    expect(registered.status).toBe(201);
    const session = registered.body as SessionBody;
    context.track(session.user.id);

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Kako da stignem od Niša do Beograda?' }),
    });

    body = await response.text();
    threadId = response.headers.get('x-thread-id') ?? '';

    expect(response.status).toBe(200);
  });

  it('puts the namespaced MCP tool name on the wire', () => {
    // `MCPClient` namespaces its tools `${server}_${tool}` and this project
    // keeps that key untouched, because Mastra derives the wire `toolName` from
    // the record key (§4.5.40). A wrapper that re-keyed would rename every
    // Mapbox tool for every client and every trace.
    expect(body).toContain(TOOL_KEY);
  });

  it('streams the MCP tool progress events to the client', () => {
    // MCP tools emit the same `data-agent-step` chunks the native ones do, so a
    // client renders one gap the same way regardless of where the tool came
    // from. The wrapper is the only thing that could have produced these — the
    // fake tool knows nothing about progress.
    expect(body).toContain('data-agent-step');
    expect(body).toContain('Looking at the map');
  });

  it('keeps the assistant reply', () => {
    expect(body).toContain('240 km');
  });

  describe('the per-turn budget', () => {
    it('stops calling the server once the budget is spent', () => {
      // The assertion this file exists for. Nine calls were made in one turn
      // against a budget of six. If the budget were scoped to a model step —
      // which is what the first implementation did, and what the bundle reads
      // like — each of the three steps would have got a fresh six and all nine
      // would have gone through.
      expect(toolCalls).toHaveLength(BUDGET);
      expect(TOOL_STEPS * CALLS_PER_STEP).toBeGreaterThan(BUDGET);
    });

    it('tells the model why, instead of throwing', () => {
      // A throw here would truncate the reply mid-stream, where
      // `AllExceptionsFilter` returns early on `headersSent` and no envelope is
      // possible (§4.5.17). The refusal has to be something the model can read
      // and explain, so it travels as an ordinary tool result.
      expect(body).toContain('limit');
    });

    it('reports the capped call as a failed step, not a completed one', () => {
      expect(body).toContain('Map lookup limit reached');
    });
  });

  it('writes no progress event into the transcript', async () => {
    const rows = await context.db.execute<{ count: string }>(
      sql`select count(*)::text as count
          from mastra_messages
          where thread_id = ${threadId}
            and content::text like '%data-agent-step%'`,
    );

    // `transient: true`, same as the native tools. Without it every history
    // read replays "Looking at the map…" as part of the conversation.
    expect(rows.rows[0]?.count).toBe('0');
  });

  it('keeps the MCP tool call itself in the transcript', async () => {
    const rows = await context.db.execute<{ count: string }>(
      sql`select count(*)::text as count
          from mastra_messages
          where thread_id = ${threadId}
            and content::text like ${'%' + TOOL_KEY + '%'}`,
    );

    // The other half: the call and its result must survive, because the model
    // needs them in context on the next turn.
    expect(Number(rows.rows[0]?.count)).toBeGreaterThan(0);
  });

  it('records the MCP tool call as its own span', async () => {
    await mastra.observability.flush();

    const rows = await context.db.execute<{ name: string }>(
      sql`select name from mastra_ai_spans
          where "threadId" = ${threadId} and "spanType" = 'tool_call'`,
    );

    // Stage 4 reads exactly this table to compare a native REST tool against
    // the same upstream reached over MCP. Without a span per MCP tool call
    // there is nothing to measure, so the measurement's data source is asserted
    // here rather than discovered when the experiment is run.
    expect(rows.rows.length).toBeGreaterThan(0);
    expect(rows.rows.map((row) => row.name).join(' ')).toContain(TOOL_KEY);
  });
});
