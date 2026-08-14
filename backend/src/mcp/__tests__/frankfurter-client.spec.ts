import { MCPClient } from '@mastra/mcp';

import { wrapMcpTools, type McpToolFailure } from '../../agent/tools/mcp-tools';
import { buildFrankfurterServer, selectFrankfurterTools } from '../mcp.config';
import { FRANKFURTER_SERVER_NAME } from '../mcp.constants';
import {
  FRANKFURTER_CONVERT_TOOL,
  mcpHttpStub,
  type McpHttpStubOptions,
} from './mcp-http-stub';

/**
 * A real `MCPClient`, over the real Frankfurter server definition, with no
 * network.
 *
 * **This is the first spec in the repository that constructs an MCP client.**
 * Everything MCP-shaped before it substituted the tool *loader* and asserted on
 * what came after, because stdio — the only transport in use until stage 4 —
 * offers no injection point: `MastraMCPServerDefinition` is `command` XOR
 * `url`, and `fetch?: MastraFetchLike` exists on the HTTP arm alone. So a whole
 * layer went untested: JSON-RPC framing, transport negotiation, and
 * `@mastra/mcp`'s conversion of an advertised JSON Schema into a Mastra tool.
 *
 * That layer is where the stage 4 measurement's assumptions live, which is why
 * covering it is worth a fixture. In particular `mcpMetadata` — the flag
 * `@mastra/core` reads to choose `spanType: 'mcp_tool_call'` over `'tool_call'`
 * — is stamped on inside `@mastra/mcp` and had until now never been observed by
 * anything except the running application.
 *
 * `MCPClient` throws when a second instance is built with the same
 * configuration, so every test gets its own `id`.
 */

let counter = 0;

/** A client over the production definition, with the transport stubbed. */
function clientWith(options: McpHttpStubOptions) {
  const stub = mcpHttpStub(options);
  counter += 1;

  const client = new MCPClient({
    id: `frankfurter-spec-${counter}`,
    servers: {
      // The production factory, not a copy of it — a fixture that rebuilt the
      // definition here would verify a fiction.
      [FRANKFURTER_SERVER_NAME]: buildFrankfurterServer({ fetch: stub.fetch }),
    },
  });

  return { client, stub };
}

/**
 * The success shape the **live** server sends, verified on 2026-08-14 with
 * `npm run eval:mcp -- --probe`.
 *
 * Text, not `structuredContent` — which matters, because `@mastra/mcp` returns
 * `res.structuredContent` when it is defined and the whole `CallToolResult`
 * otherwise. A fixture that supplied structured output would have quietly
 * tested a branch the real server never takes, and the measurement harness
 * would have been written against it.
 */
const okResult = (amount: number, currency: string) => ({
  content: [{ type: 'text', text: JSON.stringify({ amount, currency }) }],
});

describe('the Frankfurter server, reached by a real MCPClient', () => {
  const clients: MCPClient[] = [];

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.disconnect()));
  });

  const connect = (options: McpHttpStubOptions) => {
    const { client, stub } = clientWith(options);
    clients.push(client);
    return { client, stub };
  };

  it('completes the handshake and lists the tool', async () => {
    const { client, stub } = connect({ tools: [FRANKFURTER_CONVERT_TOOL] });

    const tools = await client.listTools();

    // The order is the protocol: initialize, the initialized notification,
    // then the first request.
    expect(stub.calls.map((call) => call.method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
    ]);
    expect(Object.keys(tools)).toEqual(['frankfurter_convert']);
  });

  it('names the tool `frankfurter_convert`, which is what everything downstream calls it', async () => {
    const { client } = connect({ tools: [FRANKFURTER_CONVERT_TOOL] });

    const { tools, missing } = selectFrankfurterTools(await client.listTools());

    // Plan 03 stage 4 suggests `convert_currency_mcp`. The key `MCPClient`
    // produces is `${serverName}_${toolName}`, and Mastra derives the wire
    // `toolName`, the transcript entry and the `mastra_ai_spans` row from the
    // record key (§4.5.40) — so re-keying would rename the tool everywhere and
    // detach it from the server the measurement needs to attribute it to.
    expect(Object.keys(tools)).toEqual([`${FRANKFURTER_SERVER_NAME}_convert`]);
    expect(missing).toEqual([]);
  });

  it('stamps `mcpMetadata`, which is the measurement’s span discriminator', async () => {
    const { client } = connect({
      tools: [FRANKFURTER_CONVERT_TOOL],
      serverVersion: '2.1.0',
    });

    const tool = (await client.listTools())[
      `${FRANKFURTER_SERVER_NAME}_convert`
    ];

    // `@mastra/core` picks `spanType: 'mcp_tool_call'` over `'tool_call'` on
    // the presence of this property alone (`dist/utils-CCbB2dG1.js:444`), and
    // writes `serverName` into `attributes.mcpServer`. Stage 4 reads exactly
    // that to tell the two arms apart, so it is asserted here rather than
    // discovered when the experiment produces one undifferentiated column.
    expect(tool).toHaveProperty(
      'mcpMetadata.serverName',
      FRANKFURTER_SERVER_NAME,
    );
    expect(tool).toHaveProperty('mcpMetadata.serverVersion', '2.1.0');
  });

  it('converts the advertised JSON Schema into a usable input schema', async () => {
    const { client } = connect({ tools: [FRANKFURTER_CONVERT_TOOL] });

    const tool = (await client.listTools())[
      `${FRANKFURTER_SERVER_NAME}_convert`
    ];

    // The model selects on this. An empty or `unknown` schema would still
    // "work" in the sense that nothing throws, and the model would be unable to
    // call the tool correctly.
    expect(tool?.inputSchema).toBeDefined();
    expect(tool?.description).toContain('Convert');
  });

  it('calls the tool and returns its structured content', async () => {
    const { client, stub } = connect({
      tools: [FRANKFURTER_CONVERT_TOOL],
      call: () => okResult(23_450.5, 'RSD'),
    });

    const tool = (await client.listTools())[
      `${FRANKFURTER_SERVER_NAME}_convert`
    ];
    const result: unknown = await tool?.execute?.(
      { amount: 200, from: 'EUR', to: 'RSD' },
      {} as never,
    );

    expect(stub.calls.at(-1)).toEqual({
      method: 'tools/call',
      params: {
        name: 'convert',
        arguments: { amount: 200, from: 'EUR', to: 'RSD' },
      },
    });
    // The whole `CallToolResult`, because this server sends no
    // `structuredContent` — so a consumer has to parse `content[0].text`
    // itself. `eval-mcp.ts`'s `readMcpPayload` is what does that.
    expect(result).toEqual({
      content: [{ type: 'text', text: '{"amount":23450.5,"currency":"RSD"}' }],
    });
  });

  describe('through the wrapper the agent actually uses', () => {
    it('turns an `isError` result into a sentence in the currency vocabulary', async () => {
      const { client } = connect({
        tools: [FRANKFURTER_CONVERT_TOOL],
        call: () => ({
          content: [{ type: 'text', text: 'Unknown currency code: XYZ' }],
          isError: true,
        }),
      });

      const wrapped = wrapMcpTools(
        selectFrankfurterTools(await client.listTools()).tools,
      );
      const result = (await wrapped[
        `${FRANKFURTER_SERVER_NAME}_convert`
      ]?.execute?.(
        { amount: 1, from: 'EUR', to: 'XYZ' },
        {} as never,
      )) as McpToolFailure;

      // Never a throw: this runs inside a reply that has already begun
      // streaming, where `AllExceptionsFilter` returns early on `headersSent`.
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('Unknown currency code: XYZ');
    });

    it('turns a transport failure into the same words the native tool uses', async () => {
      const { client } = connect({
        tools: [FRANKFURTER_CONVERT_TOOL],
        call: () => {
          throw new Error('socket hang up');
        },
      });

      const wrapped = wrapMcpTools(
        selectFrankfurterTools(await client.listTools()).tools,
      );
      const result = (await wrapped[
        `${FRANKFURTER_SERVER_NAME}_convert`
      ]?.execute?.(
        { amount: 1, from: 'EUR', to: 'RSD' },
        {} as never,
      )) as McpToolFailure;

      // The rejection comes out of `client.callTool`, which is precisely the
      // path `onToolError: 'return'` does not cover. And the sentence is the
      // one the *native* `convert_currency` tool would have produced for the
      // same failure — so a user cannot tell the two arms apart when they fail,
      // which is one of the stage 4 results.
      expect(result.ok).toBe(false);
      expect(result.reason).toBe(
        'The exchange rate service could not be reached.',
      );
    });
  });
});
