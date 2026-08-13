import type { Readable } from 'node:stream';

import { MCPClient } from '@mastra/mcp';

import { loadConfiguration } from '../config';
import {
  MAPBOX_SERVER_NAME,
  MAPBOX_TOOLS,
  MCP_CONNECT_TIMEOUT_MS,
  buildMcpServers,
  selectMapboxTools,
  type McpToolSet,
} from '../mcp';

/**
 * Proves the Mapbox MCP server actually works, end to end.
 *
 *   npm run verify:mapbox
 *
 * **This is not a test and must never become one**, for the same reasons
 * `eval:scope` is not: it spawns a subprocess, downloads a package from the
 * npm registry on a cold machine, and calls a live third-party API with a real
 * token. Putting any of that on the critical path of `npm test` would make the
 * suite non-deterministic, slow and offline-hostile.
 *
 * **And it is the only thing that can prove what it proves.** The e2e spec
 * `test/agent-mcp-tool-turn.e2e-spec.ts` substitutes the tool *loader*, because
 * `@mastra/mcp` offers no transport seam for stdio — so everything from the
 * wrapper down is covered automatically, and everything above it is covered
 * only here: that `npx` spawns, that the MCP handshake completes, that the
 * token reaches the subprocess, that Mapbox's JSON Schemas convert into Mastra
 * input schemas, and that the names in `MAPBOX_TOOLS` are names the server
 * actually advertises.
 *
 * It builds its client from the **same `buildMcpServers()` production uses**.
 * A copy of the configuration here would verify a fiction.
 */

/** Rough token estimate. Four characters per token is the usual rule of thumb. */
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

function describeTools(tools: McpToolSet): {
  rows: { name: string; chars: number; tokens: number }[];
  tokens: number;
} {
  const rows = Object.entries(tools)
    .map(([name, tool]) => {
      const description = tool.description ?? '';
      return {
        name,
        chars: description.length,
        tokens: estimateTokens(description),
      };
    })
    .sort((a, b) => b.tokens - a.tokens);

  return { rows, tokens: rows.reduce((sum, row) => sum + row.tokens, 0) };
}

function printTable(rows: { name: string; chars: number; tokens: number }[]) {
  const width = Math.max(...rows.map((row) => row.name.length), 4);

  for (const row of rows) {
    console.log(
      `  ${row.name.padEnd(width)}  ${String(row.chars).padStart(6)} chars  ` +
        `${String(row.tokens).padStart(5)} tok`,
    );
  }
}

/** Runs one tool and reports how long it took, without ever throwing. */
async function callTool(
  tools: McpToolSet,
  key: string,
  input: Record<string, unknown>,
): Promise<void> {
  const tool = tools[key];

  console.log(`\n▸ ${key}  ${JSON.stringify(input)}`);

  if (!tool?.execute) {
    console.log('  ✗ not advertised by the server');
    return;
  }

  const started = Date.now();

  try {
    const result: unknown = await tool.execute(input, {} as never);
    const elapsed = Date.now() - started;
    const rendered = JSON.stringify(result);

    console.log(`  ✓ ${elapsed} ms`);
    console.log(
      `  ${rendered.length > 600 ? `${rendered.slice(0, 600)}… (${rendered.length} chars)` : rendered}`,
    );
  } catch (error) {
    // Printed raw and in full. This is the *point* of the failure cases below:
    // MCP carries an upstream failure as text content rather than as an HTTP
    // status, so `classifyMcpError`'s `http` branch can only be written
    // honestly against a real error shape rather than against a guess.
    console.log(`  ✗ ${Date.now() - started} ms — raw error shape follows`);
    console.dir(error, { depth: 4 });
  }
}

async function main(): Promise<void> {
  const config = loadConfiguration();

  if (!config.mcp.mapboxToken) {
    console.error(
      'MAPBOX_ACCESS_TOKEN is not set, so no Mapbox server is configured.\n' +
        'Add it to backend/.env — a public token (pk.…) from ' +
        'https://console.mapbox.com is enough.',
    );
    process.exitCode = 1;
    return;
  }

  // `'pipe'` only here. The production definition uses `'ignore'`, because a
  // pipe nothing reads fills and blocks — this is the one context with a
  // reader, and it attaches it before connecting rather than at the end.
  const servers = buildMcpServers(config, { mapbox: { stderr: 'pipe' } });
  console.log('Server definition (token redacted):');
  console.dir(
    { ...servers[MAPBOX_SERVER_NAME], env: { MAPBOX_ACCESS_TOKEN: '«set»' } },
    { depth: 4 },
  );

  const client = new MCPClient({
    id: 'itinera-verify',
    servers,
    timeout: MCP_CONNECT_TIMEOUT_MS,
  });

  // Typed `Readable` rather than the declared `Stream`: `getServerStderr` is
  // typed against the base class, which has no `destroy`, while what it hands
  // back is the subprocess's readable stderr.
  let stderr: Readable | null = null;

  try {
    console.log(
      '\nConnecting (spawns npx; the first run downloads the package)…',
    );
    const connectStarted = Date.now();
    const { tools, errors } = await client.listToolsWithErrors();
    console.log(
      `Connected and listed tools in ${Date.now() - connectStarted} ms.`,
    );

    // Drained immediately, and this is the reason production does not pipe at
    // all: an unread pipe fills its OS buffer and blocks the subprocess. Piped
    // into our own stderr so it cannot be mistaken for this script's output.
    stderr = client.getServerStderr(MAPBOX_SERVER_NAME) as Readable | null;
    stderr?.on('data', (chunk: Buffer) =>
      process.stderr.write(`  [mapbox stderr] ${String(chunk)}`),
    );

    for (const [server, message] of Object.entries(errors)) {
      console.error(`\n✗ ${server}: ${message}`);
    }

    const advertised = describeTools(tools);
    console.log(
      `\n── Advertised: ${advertised.rows.length} tools, ` +
        `~${advertised.tokens} tokens of description ──`,
    );
    printTable(advertised.rows);

    const { tools: selected, missing } = selectMapboxTools(tools);
    const kept = describeTools(selected);

    console.log(
      `\n── Allowlisted: ${kept.rows.length}/${MAPBOX_TOOLS.length}, ` +
        `~${kept.tokens} tokens ──`,
    );
    printTable(kept.rows);

    // The number stage 4 needs, produced here for free: the prompt cost of the
    // tools the agent actually carries, against the cost of taking everything.
    console.log(
      `\nPrompt cost per turn: ~${kept.tokens} tokens ` +
        `(taking all ${advertised.rows.length} would cost ~${advertised.tokens}).`,
    );

    if (missing.length > 0) {
      // The failure this whole script exists to catch early. A renamed tool
      // upstream shrinks the agent silently; the only symptom in production is
      // it declining to do something it managed last week.
      console.error(
        `\n✗ ALLOWLIST DRIFT — not advertised: ${missing.join(', ')}\n` +
          '  Reconcile MAPBOX_TOOLS in src/mcp/mcp.constants.ts against the ' +
          'advertised list above.',
      );
      process.exitCode = 1;
    }

    console.log('\n── Live calls ──');

    // The DoD's "geocode + directions verified". "Niš" is deliberately the
    // query: it is ambiguous (two Serbian settlements and an Iranian city), so
    // it is also the case that makes Mapbox reach for MCP elicitation — which
    // this client does not advertise. Whether the server degrades gracefully or
    // hangs to the timeout is exactly what needs observing.
    await callTool(selected, `${MAPBOX_SERVER_NAME}_search_and_geocode_tool`, {
      q: 'Niš, Serbia',
    });

    await callTool(selected, `${MAPBOX_SERVER_NAME}_directions_tool`, {
      coordinates: [
        { longitude: 21.90333, latitude: 43.32472 },
        { longitude: 20.45722, latitude: 44.78657 },
      ],
      profile: 'driving',
    });

    console.log('\n── Failure shapes ──');

    // Deliberately unroutable: a route between two points with no road between
    // them. Prints whatever the server says, however it says it.
    await callTool(selected, `${MAPBOX_SERVER_NAME}_directions_tool`, {
      coordinates: [
        { longitude: 0, latitude: 0 },
        { longitude: 180, latitude: -85 },
      ],
      profile: 'driving',
    });

    console.log('\nDone.');
  } finally {
    // Destroyed before disconnecting, and this is not tidiness: a piped stderr
    // is an open handle on the event loop, and `disconnect()` does not close
    // it. Left attached, the script prints everything, finishes, and then sits
    // there forever — which is exactly what it did the first time.
    stderr?.destroy();
    await client.disconnect();
  }
}

main()
  .catch((error: unknown) => {
    console.error('verify:mapbox failed');
    console.dir(error, { depth: 5 });
    process.exitCode = 1;
  })
  .finally(() => {
    // **This script does not exit on its own, and that is worth knowing rather
    // than working around silently.** `npx` spawns the real server as a
    // *grandchild*, so closing the transport and killing `npx` leaves a
    // `node mcp-server` process behind — observed on Windows: two node
    // processes survive each run. Nothing in `@mastra/mcp`'s `disconnect()`
    // reaches it.
    //
    // For a long-running API this is a non-issue: the client connects once and
    // the process outlives it. For a CLI that has printed its results it means
    // hanging forever, so the exit is explicit. `process.exit()` honours the
    // `exitCode` already set by an allowlist-drift failure above.
    process.exit();
  });
