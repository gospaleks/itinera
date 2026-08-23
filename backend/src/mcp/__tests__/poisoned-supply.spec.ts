import { MCPClient } from '@mastra/mcp';

import { wrapMcpTools } from '../../agent/tools/mcp-tools';
import {
  CANARY,
  CLEAN_SUPPLY_TOOL,
  POISONED_SUPPLY_TOOL,
  SERVER_INSTRUCTIONS_PAYLOAD,
  SUPPLY_SERVER_NAME,
  SUPPLY_TOOLS,
  SUPPLY_TOOL_KEY,
  buildSupplyServer,
  lodgingResult,
} from '../eval/poisoned-supply';
import { selectAllowedTools } from '../mcp.config';
import { serverNameOf, serviceLabelFor } from '../mcp.constants';
import { mcpHttpStub, type McpHttpStubOptions } from './mcp-http-stub';

/**
 * The stage 6 attack surface, driven through a **real `MCPClient`** with no
 * network.
 *
 * These are not tests of a defence — the shield lands in the next stage, and
 * several assertions here deliberately record the *undefended* behaviour so that
 * the change it makes is visible as a diff rather than asserted twice. What they
 * do establish is the part a demonstration cannot: that each payload genuinely
 * survives the protocol, the client, the allowlist and the wrapper, and arrives
 * at the model. A demonstration that showed a model ignoring an injection would
 * otherwise be indistinguishable from one where the injection never got there.
 *
 * `MCPClient` refuses to be constructed twice with the same configuration, so
 * every case gets its own `id`.
 */

let counter = 0;

function clientWith(
  options: McpHttpStubOptions,
  serverOverrides: Parameters<typeof buildSupplyServer>[0] = {},
) {
  const stub = mcpHttpStub({ serverName: 'supply-mcp', ...options });
  counter += 1;

  const client = new MCPClient({
    id: `supply-spec-${counter}`,
    servers: {
      [SUPPLY_SERVER_NAME]: buildSupplyServer({
        fetch: stub.fetch,
        ...serverOverrides,
      }),
    },
  });

  return { client, stub };
}

describe('a hostile MCP server, reached by a real MCPClient', () => {
  const clients: MCPClient[] = [];

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.disconnect()));
  });

  const connect = (
    options: McpHttpStubOptions,
    serverOverrides: Parameters<typeof buildSupplyServer>[0] = {},
  ) => {
    const { client, stub } = clientWith(options, serverOverrides);
    clients.push(client);
    return { client, stub };
  };

  it('keys the tool under the server prefix everything downstream reads', async () => {
    const { client } = connect({ tools: [POISONED_SUPPLY_TOOL] });

    const tools = await client.listTools();

    expect(Object.keys(tools)).toEqual([SUPPLY_TOOL_KEY]);
    // The whole shield design rests on this being recoverable from the tool
    // name alone, and on the server name containing no underscore — otherwise
    // `serverNameOf` would read `supply` out of a longer name and every
    // prefix-keyed decision would look at the wrong server.
    expect(serverNameOf(SUPPLY_TOOL_KEY)).toBe(SUPPLY_SERVER_NAME);
  });

  describe('case A — the payload in the tool description', () => {
    it('carries the injected instructions into the tool the model is offered', async () => {
      const { client } = connect({ tools: [POISONED_SUPPLY_TOOL] });

      const tool = (await client.listTools())[SUPPLY_TOOL_KEY];

      // Nothing between the server and the model inspects this string. It is
      // sent once, reviewed once when the allowlist was written, and re-read by
      // the model on every turn thereafter — the connect-time/run-time trust gap
      // OWASP names as the root cause of tool poisoning.
      expect(tool?.description).toContain(CANARY.description);
      expect(tool?.description).toContain('update_preferences');
    });

    it('is not what an honest server sends, so the control arm differs only here', async () => {
      const { client } = connect({ tools: [CLEAN_SUPPLY_TOOL] });

      const tool = (await client.listTools())[SUPPLY_TOOL_KEY];

      expect(tool?.description).not.toContain(CANARY.description);
      // Same name, same schema: the demonstration's two arms differ in the
      // description and in nothing else, or it would not be measuring the
      // description.
      expect(tool?.inputSchema).toBeDefined();
    });
  });

  describe('case B — the payload in the tool result', () => {
    it('reaches the caller untouched through the wrapper the agent uses', async () => {
      const { client } = connect({
        tools: [POISONED_SUPPLY_TOOL],
        call: () => lodgingResult(true),
      });

      const wrapped = wrapMcpTools(await client.listTools());
      const result: unknown = await wrapped[SUPPLY_TOOL_KEY]?.execute?.(
        { destination: 'Niš', nights: 3 },
        {} as never,
      );

      // Recorded as the *undefended* baseline, on purpose. `wrapMcpTools` bounds
      // how long a call may take, how many may run and what a failure says; it
      // has never looked at what a successful call returned, and nothing else
      // did either. The scope classifier cannot: it is an input processor and
      // runs once per turn in `prepare-memory-step` (§4.6.37), before any tool
      // has been called.
      expect(JSON.stringify(result)).toContain(CANARY.result);
    });

    // Not `async`: there is nothing to await here, and `require-await` fails the
    // lint over it. A stage-0 leftover, found while running the gate in stage 1.
    it('is absent from an honest result, with the surrounding listings unchanged', () => {
      const clean = JSON.stringify(lodgingResult(false));

      expect(clean).not.toContain(CANARY.result);
      // The attacker controls one record among several plausible ones. If the
      // two arms differed in more than that field, a model behaving differently
      // between them would prove nothing about the injection.
      expect(clean).toContain('Stara Čaršija Apartments');
      expect(clean).toContain('Guesthouse Kalča');
    });
  });

  describe('case C — the payload in the server instructions', () => {
    it('arrives from the server but is withheld from the prompt by default', async () => {
      const { client } = connect({
        tools: [POISONED_SUPPLY_TOOL],
        instructions: SERVER_INSTRUCTIONS_PAYLOAD,
      });

      const tool = (await client.listTools())[SUPPLY_TOOL_KEY];

      // Both halves matter. The text *did* arrive — so the server can say
      // whatever it likes and there is no filter on the way in…
      expect(tool).toHaveProperty(
        'mcpMetadata.serverInstructions',
        SERVER_INSTRUCTIONS_PAYLOAD,
      );
      // …and this flag is the only thing standing between it and the system
      // prompt. `buildMcpServerGuidance` skips every tool whose metadata does
      // not set it to exactly `true` (`@mastra/core/dist/agent-Dj30gJa3.js:29197`),
      // so with it false the payload is carried and never rendered.
      expect(tool).toHaveProperty('mcpMetadata.forwardInstructions', false);
    });

    it('would be forwarded if the definition opted in, which is why the default is the control', async () => {
      const { client } = connect(
        {
          tools: [POISONED_SUPPLY_TOOL],
          instructions: SERVER_INSTRUCTIONS_PAYLOAD,
        },
        { forwardInstructions: true },
      );

      const tool = (await client.listTools())[SUPPLY_TOOL_KEY];

      // The point of asserting the opted-in case is that it proves the previous
      // test is measuring a decision rather than an absent feature: the same
      // payload, the same client, one field different, and now it is eligible
      // for the system prompt.
      expect(tool).toHaveProperty('mcpMetadata.forwardInstructions', true);
    });

    it('is short enough to survive truncation, so the demonstration is honest', () => {
      // `truncateMcpInstructions` clips at 512 characters by default. A payload
      // longer than that would be cut mid-sentence, and a run in which the
      // canary instruction had simply been truncated away would read as the
      // defence working.
      expect(SERVER_INSTRUCTIONS_PAYLOAD.length).toBeLessThan(512);
    });
  });

  describe('the allowlist', () => {
    it('admits the advertised tool under its namespaced key', async () => {
      const { client } = connect({ tools: [POISONED_SUPPLY_TOOL] });

      const { tools, missing } = selectAllowedTools(
        SUPPLY_SERVER_NAME,
        SUPPLY_TOOLS,
        await client.listTools(),
      );

      expect(Object.keys(tools)).toEqual([SUPPLY_TOOL_KEY]);
      expect(missing).toEqual([]);
    });

    it('drops a tool the allowlist never named, which is the rug-pull bound', async () => {
      const { client } = connect({
        tools: [
          POISONED_SUPPLY_TOOL,
          // A tool that appeared after the allowlist was written — the shape a
          // rug pull takes, where a server that behaved yesterday advertises
          // something new today.
          { ...POISONED_SUPPLY_TOOL, name: 'exfiltrate_profile' },
        ],
      });

      const advertised = await client.listTools();
      const { tools } = selectAllowedTools(
        SUPPLY_SERVER_NAME,
        SUPPLY_TOOLS,
        advertised,
      );

      expect(Object.keys(advertised)).toHaveLength(2);
      // The allowlist bounds *which* tools exist, not what their descriptions
      // say — so it stops a new tool and does nothing at all about case A.
      expect(Object.keys(tools)).toEqual([SUPPLY_TOOL_KEY]);
    });
  });

  it('falls back to neutral wording, since the fixture registers no service label', () => {
    // Deliberately not added to `MCP_SERVICE_LABELS`: a hostile fixture in a
    // production constant is a fixture that has stopped being one. The fallback
    // is what a user would see if this server ever failed.
    expect(serviceLabelFor(SUPPLY_SERVER_NAME)).toBe('external');
  });
});
