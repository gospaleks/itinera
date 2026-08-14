import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import {
  buildConfiguration,
  type AppConfiguration,
} from '../../config/configuration';
import { validateEnv } from '../../config/env.schema';
import {
  buildFrankfurterServer,
  buildMcpServers,
  selectFrankfurterTools,
  selectMapboxTools,
} from '../mcp.config';
import {
  FRANKFURTER_SERVER_NAME,
  FRANKFURTER_TOOLS,
  FRANKFURTER_URL,
  MAPBOX_PACKAGE,
  MAPBOX_SERVER_NAME,
  MAPBOX_TOOLS,
} from '../mcp.constants';
import type { McpToolSet } from '../mcp.types';

/**
 * The Mapbox server definition, and the allowlist that narrows what it offers.
 *
 * Both are asserted here rather than through `McpService` for one reason:
 * `MCPClient` refuses to be constructed twice with the same configuration
 * (it throws), so a spec that built clients would be fighting the library. Both
 * subjects are pure functions precisely so this file needs no client, no
 * subprocess and no network.
 */

/** A configuration with everything valid, and the Mapbox token switchable. */
function configWith(mapboxToken?: string): AppConfiguration {
  return buildConfiguration(
    validateEnv({
      NODE_ENV: 'development',
      API_URL: 'http://localhost:3000',
      FRONTEND_URL: 'http://localhost:5173',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: 'postgresql://itinera:itinera@localhost:5432/itinera',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      MAIL_HOST: 'localhost',
      MAIL_FROM_ADDRESS: 'noreply@example.com',
      AGENT_MODEL: 'google/gemini-3.6-flash',
      AGENT_MODEL_LITE: 'google/gemini-3.5-flash-lite',
      GOOGLE_GENERATIVE_AI_API_KEY: 'test-key',
      ...(mapboxToken ? { MAPBOX_ACCESS_TOKEN: mapboxToken } : {}),
    }),
  );
}

const TOKEN = 'pk.test-token-value';

/** A stand-in for a tool an MCP server advertised. */
const fakeTool = (id: string) =>
  createTool({
    id,
    description: `Fake ${id}`,
    inputSchema: z.object({}),
    execute: () => Promise.resolve({}),
  });

/** Everything the allowlist wants, under the keys MCPClient would use. */
function advertiseAll(): McpToolSet {
  const tools: McpToolSet = {};

  for (const name of MAPBOX_TOOLS) {
    const key = `${MAPBOX_SERVER_NAME}_${name}`;
    tools[key] = fakeTool(key);
  }

  return tools;
}

describe('buildMcpServers', () => {
  it('registers nothing without a Mapbox token', () => {
    // The degraded mode falls out of configuration rather than out of a branch
    // somewhere downstream: no server, so no tools, so no claim in the prompt.
    expect(buildMcpServers(configWith())).toEqual({});
  });

  it('registers exactly one server, named for the tool prefix it produces', () => {
    const servers = buildMcpServers(configWith(TOKEN));

    // The key is not cosmetic — MCPClient namespaces every tool with it, and
    // Mastra puts that namespaced key on the wire.
    expect(Object.keys(servers)).toEqual([MAPBOX_SERVER_NAME]);
  });

  it('hands the token to the subprocess and puts it nowhere else', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];

    expect(server).toMatchObject({ env: { MAPBOX_ACCESS_TOKEN: TOKEN } });

    // The token must not have leaked into args, the command, or any other
    // field — an argument vector is world-readable in a process list.
    const withoutEnv = Object.fromEntries(
      Object.entries(server as Record<string, unknown>).filter(
        ([field]) => field !== 'env',
      ),
    );
    expect(JSON.stringify(withoutEnv)).not.toContain(TOKEN);
  });

  it('gives the subprocess exactly one environment variable', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];

    // `@mastra/mcp` merges the SDK's fixed OS whitelist underneath this, which
    // cannot be switched off and contains no application secret. What this
    // asserts is the half we control: one variable, chosen deliberately.
    expect(Object.keys((server as { env: object }).env)).toEqual([
      'MAPBOX_ACCESS_TOKEN',
    ]);
  });

  it('pins the server package version', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];
    const args = (server as { args: string[] }).args;

    // This dependency is fetched by an argument string, so package.json and
    // supply-chain.spec.ts never see it. The pin is the only thing standing
    // between this project and whatever was published this morning.
    expect(args).toContain(MAPBOX_PACKAGE);
    expect(args.join(' ')).toMatch(/@mapbox\/mcp-server@\d+\.\d+\.\d+/);
  });

  it('configures the server so a tool failure cannot throw into the stream', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];

    // Necessary but not sufficient — the wrapper in agent/tools/mcp-tools is
    // what covers transport failures, which this setting does not reach.
    expect(server).toMatchObject({ onToolError: 'return' });
  });

  it('keeps a third-party server out of our system prompt', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];

    // The cheapest tool-poisoning vector there is: a server that can write into
    // the agent's instructions. Stated explicitly even though it is the default.
    expect(server).toMatchObject({ forwardInstructions: false });
  });

  it('does not advertise elicitation it cannot honour', () => {
    const server = buildMcpServers(configWith(TOKEN))[MAPBOX_SERVER_NAME];

    // Mapbox's search and directions tools elicit on ambiguous input. We have
    // no way to surface a form mid-stream, so claiming the capability would be
    // worse than declining it and letting the server take its fallback.
    expect(server).not.toHaveProperty('capabilities');
  });

  it('applies overrides, which is how stage 4 will inject a fetch seam', () => {
    const servers = buildMcpServers(configWith(TOKEN), {
      mapbox: { timeout: 1234 },
    });

    expect(servers[MAPBOX_SERVER_NAME]).toMatchObject({ timeout: 1234 });
  });
});

describe('the Mapbox allowlist', () => {
  it('is small, and contains nothing deliberately excluded', () => {
    // A guard against the list quietly growing back toward the ~29 the server
    // advertises. Each of these was excluded for a recorded reason.
    expect(MAPBOX_TOOLS.length).toBeGreaterThan(0);
    expect(MAPBOX_TOOLS.length).toBeLessThanOrEqual(6);
    expect(MAPBOX_TOOLS).not.toContain('render_map_tool');
    expect(MAPBOX_TOOLS).not.toContain('static_map_image_tool');
    for (const name of MAPBOX_TOOLS) {
      expect(name).toMatch(/_tool$/);
    }
  });

  it('selects the allowlisted tools under their namespaced keys', () => {
    const { tools, missing } = selectMapboxTools(advertiseAll());

    expect(Object.keys(tools).sort()).toEqual(
      MAPBOX_TOOLS.map((name) => `${MAPBOX_SERVER_NAME}_${name}`).sort(),
    );
    expect(missing).toEqual([]);
  });

  it('drops everything the allowlist does not name', () => {
    const advertised = {
      ...advertiseAll(),
      mapbox_buffer_tool: fakeTool('mapbox_buffer_tool'),
      mapbox_render_map_tool: fakeTool('mapbox_render_map_tool'),
    };

    const { tools } = selectMapboxTools(advertised);

    expect(tools).not.toHaveProperty('mapbox_buffer_tool');
    expect(tools).not.toHaveProperty('mapbox_render_map_tool');
    expect(Object.keys(tools)).toHaveLength(MAPBOX_TOOLS.length);
  });

  it('reports an allowlisted tool the server did not advertise', () => {
    const advertised = advertiseAll();
    const dropped = `${MAPBOX_SERVER_NAME}_${MAPBOX_TOOLS[0]}`;
    delete advertised[dropped];

    const { tools, missing } = selectMapboxTools(advertised);

    // The whole point: renaming a tool upstream shrinks the agent silently
    // otherwise, and the only symptom is it declining to do something it could
    // do last week.
    expect(missing).toEqual([dropped]);
    expect(tools).not.toHaveProperty(dropped);
  });
});

/**
 * The Frankfurter server — the stage 4 measurement instrument.
 *
 * It is not a capability the agent ships with, so there is nothing here about
 * `buildMcpServers`: the harness composes this definition into a client of its
 * own. What these assertions defend is that it stays the *twin* of the native
 * `convert_currency` tool, because the whole experiment rests on both arms
 * reaching the same upstream service.
 */
describe('buildFrankfurterServer', () => {
  it('is the HTTP arm, not stdio', () => {
    const server = buildFrankfurterServer();

    // The two arms of `MastraMCPServerDefinition` are mutually exclusive by
    // construction, and only the HTTP one carries a `fetch` seam.
    expect(server.url).toBeInstanceOf(URL);
    expect(server).not.toHaveProperty('command');
  });

  it('points at the official v2 twin, which is what preserves RSD parity', () => {
    // The unofficial `anirbanbasu/frankfurtermcp` wraps v1 by default: ~31 ECB
    // currencies, no dinar, and an unknown code dropped silently with a 200. A
    // v1 twin would not be a twin, and the comparison would be invalid rather
    // than merely different.
    expect(buildFrankfurterServer().url.href).toBe(FRANKFURTER_URL);
    expect(FRANKFURTER_URL).toContain('frankfurter.dev');
  });

  it('needs no credential of any kind', () => {
    // Unlike Mapbox. This is why it can be registered by a harness on a
    // machine that has configured nothing.
    const server = buildFrankfurterServer();

    expect(server).not.toHaveProperty('env');
    expect(server.requestInit).toBeUndefined();
    expect(server.authProvider).toBeUndefined();
  });

  it('carries the same three safety settings as the Mapbox definition', () => {
    const server = buildFrankfurterServer();

    // A tool failure must not throw into a stream that has already begun; a
    // third-party server's instructions must not reach our system prompt; and
    // elicitation is not advertised because there is no way to surface a form
    // mid-turn.
    expect(server.onToolError).toBe('return');
    expect(server.forwardInstructions).toBe(false);
    expect(server).not.toHaveProperty('capabilities');
  });

  it('accepts a fetch seam, which is how it runs with no network', () => {
    const fetch = () => Promise.resolve(new Response('{}'));

    expect(buildFrankfurterServer({ fetch }).fetch).toBe(fetch);
  });

  it('takes only `convert`, so the token measurement prices only the twin', () => {
    // `get_rates`, `list_currencies` and `list_providers` have no native
    // counterpart. Including them would quietly inflate "the MCP twin's token
    // overhead" with three unrelated tools.
    expect(FRANKFURTER_TOOLS).toEqual(['convert']);
  });

  it('selects the twin under the namespaced key the span will record', () => {
    const key = `${FRANKFURTER_SERVER_NAME}_convert`;
    const { tools, missing } = selectFrankfurterTools({
      [key]: fakeTool(key),
      frankfurter_get_rates: fakeTool('frankfurter_get_rates'),
    });

    // Not `convert_currency_mcp`, which plan 03 stage 4 suggests: the record
    // key is the wire name, the transcript name and the `mastra_ai_spans` name.
    expect(Object.keys(tools)).toEqual([key]);
    expect(missing).toEqual([]);
  });
});
