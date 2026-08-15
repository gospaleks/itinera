import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import {
  GET_TRAVELER_PROFILE_TOOL_ID,
  LIST_PAST_TRIPS_TOOL_ID,
  PLAN_TRIP_PROMPT,
  PREFERENCES_SCHEMA_RESOURCE_URI,
  PROFILE_RESOURCE_URI,
  REFINE_ITINERARY_PROMPT,
  SAVE_TRIP_TOOL_ID,
  TRAVEL_PROFILE_SERVER_ID,
  TRAVEL_PROFILE_SERVER_NAME,
  TRAVEL_PROFILE_SERVER_VERSION,
  TRAVEL_PROFILE_TOOL_IDS,
  TRIP_RESOURCE_TEMPLATE,
  UPDATE_PREFERENCES_TOOL_ID,
  tripResourceUri,
} from '../travel-profile.constants';
import {
  DEMO_PROFILE,
  DEMO_TRIPS,
  createDemoProfileSource,
  createDemoTripSource,
} from '../travel-profile.demo';
import { createTravelProfileServer } from '../travel-profile.server';

/** The shipped configuration: both demo sources, exactly as stdio runs it. */
const demoSources = () => ({
  profile: createDemoProfileSource(),
  trips: createDemoTripSource(),
});

/**
 * The custom MCP server, driven over the real protocol.
 *
 * **What this defends, and why it is not a set of callback assertions.** Calling
 * `listResources()` directly would prove that a function returns an array. It
 * would not prove that `resources/read` works, because in `@mastra/mcp` that
 * handler re-derives the answer: it calls `listResources` again and rejects any
 * URI missing from it *before* `getResourceContent` runs
 * (`dist/index.js:35366-35372`). Nor would it catch `prompts/list` being cached
 * after its first call, or the server validating required prompt arguments on
 * its own. Those are properties of the request handlers, and only a request
 * exercises them.
 *
 * So the client here is a real `@modelcontextprotocol/sdk` `Client`, speaking
 * JSON-RPC to a real `MCPServer` over `InMemoryTransport.createLinkedPair()` —
 * no subprocess, no `dist/` build, no network, and every handler on the path.
 * `npm run verify:mcp-server` makes the same claim against MCP Inspector and a
 * spawned process; this makes it on every commit.
 *
 * **Faked:** nothing about the protocol. The data source is the demo one, which
 * is also what the stdio entry point runs with, so this is the shipped
 * configuration rather than a test-only assembly.
 */
/**
 * The text of a resource content block.
 *
 * `readResource` answers a union of a text block and a blob block, so `.text` is
 * not addressable without narrowing — which is the SDK being precise rather than
 * awkward: a resource may legitimately return binary.
 */
const textOf = (content: { text?: string } | object | undefined): string =>
  content && 'text' in content && typeof content.text === 'string'
    ? content.text
    : '';

describe('travel-profile MCP server', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createTravelProfileServer(demoSources());

    // The client advertises no capabilities at all — deliberately. It is the
    // same posture this project's own `MCPClient` takes towards Mapbox, and it
    // is what puts `update_preferences` on its degrade path below.
    client = new Client({ name: 'travel-profile-spec', version: '1.0.0' });

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    await Promise.all([
      client.connect(clientTransport),
      server.getServer().connect(serverTransport),
    ]);
  });

  afterAll(async () => {
    await client.close();
  });

  describe('the handshake', () => {
    it('identifies itself by name and version', () => {
      expect(client.getServerVersion()).toMatchObject({
        name: TRAVEL_PROFILE_SERVER_NAME,
        version: TRAVEL_PROFILE_SERVER_VERSION,
      });
    });

    it('advertises all three primitives', () => {
      // The thesis claim, as an assertion. A `resources` or `prompts` block is
      // only advertised when the corresponding option was passed to the
      // constructor (`dist/index.js:34783-34787`), so this is the earliest point
      // at which "the server exposes tools, resources and prompts" is decidable
      // — and it is decidable by the client, without trusting our own code.
      const capabilities = client.getServerCapabilities();

      expect(capabilities?.tools).toBeDefined();
      expect(capabilities?.resources).toBeDefined();
      expect(capabilities?.prompts).toBeDefined();
    });

    it('keeps the id it was given', () => {
      // `new MCPServer({ id })` throws in CommonJS — the slugify import in
      // `@mastra/core`'s CJS bundle is double-wrapped by `__toESM` — so the id is
      // assigned through `setId` after construction instead. This asserts the
      // workaround actually took, because the alternative is a random UUID that
      // nothing would complain about.
      const server = createTravelProfileServer(demoSources());

      expect(server.id).toBe(TRAVEL_PROFILE_SERVER_ID);
    });
  });

  describe('tools', () => {
    it('lists every tool under the ids the codebase names, and nothing else', async () => {
      const { tools } = await client.listTools();

      // Reconciled against the tuple rather than a hand-written list, which is
      // the same move `verify-mcp-server.ts` makes: the two used to be written
      // out twice and would one day have disagreed silently.
      expect(tools.map((tool) => tool.name).sort()).toEqual(
        [...TRAVEL_PROFILE_TOOL_IDS].sort(),
      );
    });

    it('takes no input for the profile read, so no caller can name a user', async () => {
      // Hard rule 4, expressed where a client can see it. An empty
      // `properties` with `additionalProperties: false` means there is no
      // argument through which a user id could be supplied — the guarantee is in
      // the advertised schema, not in a check inside `execute`.
      const { tools } = await client.listTools();
      const read = tools.find(
        (tool) => tool.name === GET_TRAVELER_PROFILE_TOOL_ID,
      );

      expect(read?.inputSchema.properties).toEqual({});
      expect(read?.inputSchema.additionalProperties).toBe(false);
    });

    it('returns the profile as structured content', async () => {
      const result = await client.callTool({
        name: GET_TRAVELER_PROFILE_TOOL_ID,
        arguments: {},
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        ok: true,
        profile: { homeCity: DEMO_PROFILE.homeCity },
      });
    });

    it('writes through, and reports which fields moved', async () => {
      const result = await client.callTool({
        name: UPDATE_PREFERENCES_TOOL_ID,
        arguments: { pace: 'packed' },
      });

      expect(result.structuredContent).toMatchObject({
        ok: true,
        updated: ['pace'],
        profile: { pace: 'packed' },
      });
    });

    it('refuses an empty patch at the protocol boundary', async () => {
      // The `.refine()` on `UpdatePreferencesRequestSchema` survives all the way
      // out to a client, which is the interesting part: `tools/call` runs
      // `tool.parameters.validate()` *before* `execute`
      // (@mastra/mcp/dist/index.js:35169), so a refusal never reaches the tool
      // body and arrives as an `isError` result rather than as our `ok: false`
      // shape. Asserted so the difference between the two failure channels stays
      // recorded rather than rediscovered.
      const result = await client.callTool({
        name: UPDATE_PREFERENCES_TOOL_ID,
        arguments: {},
      });

      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain(
        'at least one field to update',
      );
    });

    it('rejects a value outside the closed vocabulary, and names the options', async () => {
      // `strictObject` plus `z.enum` is what makes the preferences document a
      // contract rather than a suggestion, and the enum's members reach the
      // caller in the error — so a client can correct itself without reading our
      // source.
      const result = await client.callTool({
        name: UPDATE_PREFERENCES_TOOL_ID,
        arguments: { budgetTier: 'lavish' },
      });

      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('comfort');
    });

    it('rejects a key the schema does not declare', async () => {
      // Hard rule 4's second half. `get_traveler_profile` cannot express a
      // `userId` because it takes no input at all; this one cannot express it
      // because the patch schema is `strictObject` and an unknown key is
      // rejected rather than stripped. A model that tries to name a user gets an
      // error, not a silent write against somebody else's row.
      const result = await client.callTool({
        name: UPDATE_PREFERENCES_TOOL_ID,
        arguments: { pace: 'packed', userId: 'someone-else' },
      });

      expect(result.isError).toBe(true);
    });
  });

  describe('the trip tools', () => {
    it('takes no input for the trip list, so no caller can name a user', async () => {
      // The same structural claim `get_traveler_profile` makes, and it is the
      // whole of "list_past_trips returns only the caller's trips": there is no
      // argument through which another user's trips could be requested.
      const { tools } = await client.listTools();
      const list = tools.find((tool) => tool.name === LIST_PAST_TRIPS_TOOL_ID);

      expect(list?.inputSchema.properties).toEqual({});
      expect(list?.inputSchema.additionalProperties).toBe(false);
    });

    it('lists the demo trips with the URI each is readable at', async () => {
      const result = await client.callTool({
        name: LIST_PAST_TRIPS_TOOL_ID,
        arguments: {},
      });

      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toMatchObject({
        ok: true,
        trips: DEMO_TRIPS.map((trip) => ({
          id: trip.id,
          title: trip.title,
          uri: tripResourceUri(trip.id),
        })),
      });
    });

    it('saves a trip, and the new one becomes readable as a resource', async () => {
      // The end-to-end claim for the resource template: a write through
      // `tools/call` produces a row that `resources/list` enumerates and
      // `resources/read` serves. Nothing here is hard-coded — if `listResources`
      // stopped being dynamic this would fail at the read, which is exactly the
      // failure mode the template alone would have shipped.
      const result = await client.callTool({
        name: SAVE_TRIP_TOOL_ID,
        arguments: {
          title: 'Ohrid, kratko',
          itinerary: {
            destination: 'Ohrid',
            days: [{ day: 1, items: [{ title: 'Samuil’s Fortress' }] }],
          },
        },
      });

      expect(result.isError).toBeFalsy();

      const saved = result.structuredContent as { ok: boolean; uri: string };
      expect(saved.ok).toBe(true);

      const { resources } = await client.listResources();
      expect(resources.map((resource) => resource.uri)).toContain(saved.uri);

      const { contents } = await client.readResource({ uri: saved.uri });
      expect(JSON.parse(textOf(contents[0]))).toMatchObject({
        title: 'Ohrid, kratko',
        itinerary: { destination: 'Ohrid' },
      });
    });

    it('rejects a key the itinerary schema does not declare', async () => {
      // `ItinerarySchema` is `strictObject` all the way down, so an invented
      // field is an error rather than a silently dropped one — the same contract
      // `update_preferences` has, applied to a much larger document.
      const result = await client.callTool({
        name: SAVE_TRIP_TOOL_ID,
        arguments: {
          title: 'Nowhere',
          itinerary: { destination: 'Nowhere', budgetInEuros: 500 },
        },
      });

      expect(result.isError).toBe(true);
    });

    it('runs the gated write ungated over MCP, with the flag set', async () => {
      // **The pair of evidence for ADR-0003's second finding, now on two tools.**
      // `save_trip` declares `requireApproval: true`, and the write above went
      // through without any approval step, because `@mastra/mcp`'s `tools/call`
      // handler validates arguments (`dist/index.js:35169`) and calls `execute`
      // (`:35256`) without ever reading the field. `travel.agent.spec.ts`
      // asserts the other half — that the agent's copy of the same definition
      // *is* gated. Neither assertion means anything without the other.
      const { tools } = await client.listTools();

      expect(tools.map((tool) => tool.name)).toContain(SAVE_TRIP_TOOL_ID);
    });
  });

  describe('resources', () => {
    it('lists the static URIs the constants name, plus one per trip', async () => {
      const { resources } = await client.listResources();
      const uris = resources.map((resource) => resource.uri);

      expect(uris).toContain(PROFILE_RESOURCE_URI);
      expect(uris).toContain(PREFERENCES_SCHEMA_RESOURCE_URI);

      for (const trip of DEMO_TRIPS) {
        expect(uris).toContain(tripResourceUri(trip.id));
      }
    });

    it('advertises the trip template, and enumerating it is what makes it work', async () => {
      // **Both halves, because either alone is broken.** The template is served
      // by its own handler (`ListResourceTemplatesRequestSchema`,
      // `@mastra/mcp/dist/index.js:35409-35416`), which `resources/read` never
      // consults — the read path matches the URI against whatever
      // `listResources` returned (`:35366-35372`). So a server that advertised
      // only the template would publish a URI shape no client could ever read.
      const { resourceTemplates } = await client.listResourceTemplates();

      expect(resourceTemplates.map((template) => template.uriTemplate)).toEqual(
        [TRIP_RESOURCE_TEMPLATE],
      );

      // And the concrete instance really does read, which is the half a template
      // cannot give.
      const first = DEMO_TRIPS[0]!;
      const { contents } = await client.readResource({
        uri: tripResourceUri(first.id),
      });

      expect(contents[0]?.mimeType).toBe('application/json');
      expect(JSON.parse(textOf(contents[0]))).toMatchObject({
        id: first.id,
        itinerary: { destination: first.itinerary.destination },
      });
    });

    it('reads the profile as JSON, with the mime type from the listing', async () => {
      const { contents } = await client.readResource({
        uri: PROFILE_RESOURCE_URI,
      });

      // `mimeType` is copied from the `Resource` entry in `listResources`, never
      // from `getResourceContent` — so this asserts the two are declared in one
      // place rather than agreeing by luck.
      expect(contents[0]?.mimeType).toBe('application/json');
      expect(JSON.parse(textOf(contents[0]))).toMatchObject({
        homeCity: DEMO_PROFILE.homeCity,
      });
    });

    it('reads the schema resource, and it describes both shapes', async () => {
      const { contents } = await client.readResource({
        uri: PREFERENCES_SCHEMA_RESOURCE_URI,
      });

      const contract = JSON.parse(textOf(contents[0])) as {
        document?: unknown;
        patch?: unknown;
        vocabularies?: Record<string, string[]>;
      };

      expect(contract.document).toBeDefined();
      expect(contract.patch).toBeDefined();
      // Generated from the same `as const` tuples the validator uses, so a new
      // budget tier cannot appear in one and not the other.
      expect(contract.vocabularies?.budgetTier).toContain('mid');
    });

    it('rejects a trip URI that matches the template but names no trip', async () => {
      // The same assertion this file carried before stage 5, and it has become a
      // sharper one. It used to prove that an *unadvertised template* was
      // unreadable — the reason `traveler://trips/{id}` was withheld until there
      // were rows to enumerate. Now the template is advertised and this URI
      // still fails, which proves the stronger thing: matching the template is
      // not enough, because `resources/read` matches against the enumeration and
      // nothing else. A client cannot use a well-formed URI to probe for a trip
      // it was not shown.
      await expect(
        client.readResource({ uri: 'traveler://trips/does-not-exist' }),
      ).rejects.toThrow();
    });
  });

  describe('prompts', () => {
    it('lists both prompts', async () => {
      const { prompts } = await client.listPrompts();

      expect(prompts.map((prompt) => prompt.name).sort()).toEqual(
        [PLAN_TRIP_PROMPT, REFINE_ITINERARY_PROMPT].sort(),
      );
    });

    it('renders a prompt into a user message', async () => {
      const { messages } = await client.getPrompt({
        name: PLAN_TRIP_PROMPT,
        arguments: { destination: 'Rome' },
      });

      expect(messages).toHaveLength(1);
      expect(messages[0]?.role).toBe('user');
      expect(
        String((messages[0]?.content as { text?: string }).text),
      ).toContain('Rome');
    });

    it('carries optional arguments through when they are supplied', async () => {
      const { messages } = await client.getPrompt({
        name: PLAN_TRIP_PROMPT,
        arguments: { destination: 'Rome', dates: '12–16 September' },
      });

      expect(
        String((messages[0]?.content as { text?: string }).text),
      ).toContain('12–16 September');
    });

    it('renders nothing for an optional argument that was omitted', async () => {
      // The `undefined` guard in `optional()`. Without it the template
      // interpolates the string "undefined" into a message a user then reads.
      const { messages } = await client.getPrompt({
        name: REFINE_ITINERARY_PROMPT,
        arguments: { change: 'day two is too packed' },
      });

      expect(
        String((messages[0]?.content as { text?: string }).text),
      ).not.toContain('undefined');
    });

    it('refuses a prompt missing its required argument', async () => {
      // Enforced by the server from `prompt.arguments`, not by our callback —
      // which is exactly why `getPromptMessages` may assume `destination` is
      // present.
      await expect(
        client.getPrompt({ name: PLAN_TRIP_PROMPT, arguments: {} }),
      ).rejects.toThrow(/destination/i);
    });
  });
});
