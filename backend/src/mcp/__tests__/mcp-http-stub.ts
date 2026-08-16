/**
 * An MCP server that speaks Streamable HTTP over a `fetch` function, in memory.
 *
 * **Why this exists, when every other seam in the project is one level up.**
 * Stage 1's Mapbox server is stdio, and `MastraMCPServerDefinition` is
 * `command` XOR `url` with the only injection point — `fetch?: MastraFetchLike`
 * — on the HTTP arm alone. So the Mapbox seam had to be the *tool loader*, and
 * every spec that exercises MCP substitutes a loader and never constructs a
 * client. That leaves a real gap: nothing in `npm test` has ever run
 * `MCPClient`, the JSON-RPC framing, the transport negotiation, or
 * `@mastra/mcp`'s conversion of an advertised JSON Schema into a Mastra tool.
 *
 * Stage 4's Frankfurter server is HTTP, so the seam the library actually
 * provides is finally reachable, and this is what goes through it. The
 * assertions it enables are the ones that were previously only available by
 * talking to the real server: that the tool arrives under
 * `frankfurter_convert`, that `mcpMetadata` is stamped on it (which is what
 * makes the measurement's span discriminator work), and that an `isError`
 * result becomes a sentence rather than an exception.
 *
 * **What it does not claim to be.** It is not a conformance implementation of
 * revision 2025-11-25. It answers the four messages an `MCPClient` sends during
 * `listTools()` and `callTool()` — nothing else — in the simplest of the
 * transport's two response modes. The live contract is checked by
 * `npm run eval:mcp -- --probe`, against the real server, outside `npm test`.
 *
 * Three details are load-bearing and were read out of the SDK rather than
 * guessed (`@modelcontextprotocol/sdk/dist/cjs/client/streamableHttp.js`):
 *
 * - A **notification** must answer `202` with no body (`:374`). The client then
 *   tries to open a standalone SSE stream (`:379`).
 * - That stream is a `GET`, and **`405` is the documented way to decline it**
 *   (`:105-107`) — a stateless server offers no server-initiated stream, which
 *   is exactly what the hosted Frankfurter server does.
 * - A request may be answered with either `text/event-stream` or
 *   `application/json` (`:389-410`). JSON is chosen here because it needs no
 *   SSE framing to be correct.
 */

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

/** One recorded exchange, so a spec can assert what the client actually sent. */
export interface RecordedRpc {
  method: string;
  params?: Record<string, unknown>;
}

export interface McpHttpStub {
  /** Assignable to `MastraFetchLike` on the HTTP server definition. */
  fetch: (url: string | URL, init?: RequestInit) => Promise<Response>;
  /** Every JSON-RPC method the client sent, in order. */
  calls: RecordedRpc[];
}

export interface McpHttpStubOptions {
  /** What `tools/list` advertises. */
  tools: unknown[];
  /**
   * What `tools/call` answers, by tool name.
   *
   * A function so a spec can vary the answer per call, or throw to simulate the
   * transport failing rather than the tool failing — the two arrive at
   * `wrapMcpTools` by different routes and only one of them is what
   * `onToolError: 'return'` covers.
   */
  call?: (name: string, args: Record<string, unknown>, nth: number) => unknown;
  /** The server's advertised name, which becomes `mcpMetadata.serverName`. */
  serverName?: string;
  serverVersion?: string;
  /**
   * The server's own `instructions`, returned from `initialize`.
   *
   * Optional because the real Frankfurter server sends none, and adding an empty
   * string would have changed what the stage 4 fixture reproduces. It exists for
   * stage 6: `@mastra/core` renders this string into the agent's system prompt
   * as a `## Guidance from MCP server "<name>"` section
   * (`dist/agent-Dj30gJa3.js:29186-29210`), but only for a server whose
   * definition sets `forwardInstructions: true`. That makes it the third
   * poisoning vector, and the only way to demonstrate the default holding is to
   * be able to send one.
   */
  instructions?: string;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export function mcpHttpStub(options: McpHttpStubOptions): McpHttpStub {
  const calls: RecordedRpc[] = [];
  const callCounts = new Map<string, number>();

  const fetch = (_url: string | URL, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();

    // The standalone SSE stream the client opens after `initialized`. Declining
    // it with 405 is what a stateless server does, and the client treats that
    // as success rather than as an error.
    if (method === 'GET') {
      return Promise.resolve(new Response(null, { status: 405 }));
    }

    // Sent by `disconnect()` to end the session. There is no session here.
    if (method === 'DELETE') {
      return Promise.resolve(new Response(null, { status: 200 }));
    }

    // The SDK always sends a string body; anything else would mean the
    // transport changed under us, and failing loudly beats silently parsing
    // "[object Object]" into an empty message.
    const body = init?.body;

    if (typeof body !== 'string') {
      throw new TypeError(
        `Expected a string JSON-RPC body, received ${typeof body}`,
      );
    }

    const message = JSON.parse(body) as JsonRpcRequest;
    calls.push({ method: message.method, params: message.params });

    // A notification carries no id and expects no result.
    if (message.id === undefined) {
      return Promise.resolve(new Response(null, { status: 202 }));
    }

    const reply = (result: unknown) =>
      Promise.resolve(json({ jsonrpc: '2.0', id: message.id, result }));

    switch (message.method) {
      case 'initialize':
        return reply({
          // Echoed rather than hard-coded: the client rejects a version it does
          // not support, and the one it just asked for is supported by
          // definition. Pinning a literal here would make this fixture fail on
          // an SDK patch bump for a reason that has nothing to do with the test.
          protocolVersion: message.params?.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: {
            name: options.serverName ?? 'frankfurter-mcp',
            version: options.serverVersion ?? '1.0.0',
          },
          // Omitted rather than sent empty when unset: `getInstructions()`
          // returns whatever `initialize` carried, and an empty string is a
          // different thing from an absent field to the code that reads it.
          ...(options.instructions === undefined
            ? {}
            : { instructions: options.instructions }),
        });

      case 'tools/list':
        return reply({ tools: options.tools });

      case 'tools/call': {
        const rawName = message.params?.name;
        const name = typeof rawName === 'string' ? rawName : '';
        const args = (message.params?.arguments ?? {}) as Record<
          string,
          unknown
        >;
        const nth = (callCounts.get(name) ?? 0) + 1;
        callCounts.set(name, nth);

        // Deliberately outside a `try`: a throw here surfaces as a rejected
        // `fetch`, which is how a transport failure reaches `execute` — the
        // path `onToolError: 'return'` never sees.
        return reply(options.call?.(name, args, nth) ?? { content: [] });
      }

      default:
        return Promise.resolve(
          json({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: -32601,
              message: `Method not found: ${message.method}`,
            },
          }),
        );
    }
  };

  return { fetch, calls };
}

/**
 * The `convert` tool as the real Frankfurter server advertises it.
 *
 * Kept beside the stub rather than inline in a spec because two things read it:
 * the offline test, and the `--probe` mode of `npm run eval:mcp`, which
 * reconciles this shape against what the live server actually returns. A drift
 * in the upstream contract should show up as a diff here rather than as a
 * confusing failure inside the measurement.
 */
export const FRANKFURTER_CONVERT_TOOL = {
  name: 'convert',
  description:
    'Convert an amount from one currency to another using blended reference rates.',
  inputSchema: {
    type: 'object',
    properties: {
      amount: { type: 'number', description: 'The amount to convert.' },
      from: { type: 'string', description: 'ISO 4217 code to convert from.' },
      to: { type: 'string', description: 'ISO 4217 code to convert to.' },
      date: {
        type: 'string',
        description: 'YYYY-MM-DD for a historical rate.',
      },
    },
    required: ['amount', 'from', 'to'],
  },
} as const;
