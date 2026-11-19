import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { STAY_AVAILABILITY, STAY_KINDS } from '../supply.schemas';
import {
  BOOKING_RESOURCE_TEMPLATE,
  BOOKING_RESOURCE_URI_PREFIX,
  CATALOGUE_SCHEMA_RESOURCE_URI,
  CHECK_AVAILABILITY_TOOL_ID,
  CHOOSE_STAY_PROMPT,
  CREATE_BOOKING_TOOL_ID,
  DESTINATIONS_RESOURCE_URI,
  HOLD_OPTION_TOOL_ID,
  SEARCH_ACTIVITIES_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
  TRAVEL_SUPPLY_PROMPTS,
  TRAVEL_SUPPLY_SERVER_ID,
  TRAVEL_SUPPLY_SERVER_NAME,
  TRAVEL_SUPPLY_SERVER_VERSION,
  TRAVEL_SUPPLY_TOOL_IDS,
} from '../travel-supply.constants';
import { createDemoSupplyBinding } from '../travel-supply.demo';
import { createTravelSupplyServer } from '../travel-supply.server';

/**
 * The **second** custom MCP server, driven over the real protocol.
 *
 * The same construction as `travel-profile.server.spec.ts` and for the same
 * reason: calling `listResources()` directly would prove that a function returns
 * an array, not that `resources/read` works — that handler re-derives the answer
 * by calling `listResources` again and rejecting any URI missing from it,
 * *before* `getResourceContent` runs (`@mastra/mcp/dist/index.js:35366-35372`).
 * Only a request exercises the handlers.
 *
 * **Three claims here cannot be made anywhere else in this repository**, and
 * they are the reason this file is worth its length rather than being a copy:
 *
 * 1. **`search_stays` returns instead of suspending.** Over `tools/call` there
 *    is one request and one response, so the server binding is given
 *    `selection: 'return'`. If that ever regressed to `'suspend'`, the call
 *    would not error — it would *hang*, which no assertion about a return value
 *    catches. The `await` here is the check.
 * 2. **`create_booking` goes through ungated**, with `requireApproval: true`
 *    declared on it. That is the pair of evidence §4.6.39 keeps, reproduced on a
 *    second server: `requireApproval` is an agent-runtime concept and nothing in
 *    the `tools/call` handler reads it.
 * 3. **A booking becomes readable as a resource the moment it exists.** The
 *    Inspector CLI cannot show this — each `inspect()` spawns a fresh
 *    subprocess, so a write in one command is gone by the next (§4.6.67) — so a
 *    single connected session is the only place dynamic enumeration is provable.
 *
 * **Faked:** nothing about the protocol. The binding is the demo one, which is
 * what the stdio entry point runs, so this is the shipped configuration.
 */

/** The text of a resource content block, narrowed out of the text|blob union. */
const textOf = (content: { text?: string } | object | undefined): string =>
  content && 'text' in content && typeof content.text === 'string'
    ? content.text
    : '';

/**
 * A tool result's payload, from whichever half of the response carries it.
 *
 * **The asymmetry is the finding, not an inconvenience.** `tools/call` produces
 * `structuredContent` **only** for a tool that declares an `outputSchema`
 * (`@mastra/mcp/dist/index.js:35267-35297`); without one it falls back to
 * `JSON.stringify(result)` in a text block. The two searches declare none — a
 * tool that may suspend must return `undefined`, so a schema would make that
 * invariant load-bearing at a distance — so they answer a client with text that
 * happens to be JSON, while the other three answer with a typed document.
 */
function payloadOf(json: unknown): Record<string, unknown> {
  // `unknown` in rather than the obvious structural type: the SDK's
  // `CallToolResult` carries an index signature (`[x: string]: unknown`), and a
  // type with one is not assignable to a narrower object of optional fields. The
  // narrowing has to happen inside — which is also what the verifier script does.
  const result = json as {
    structuredContent?: unknown;
    content?: { text?: string }[];
  };

  if (
    result.structuredContent &&
    typeof result.structuredContent === 'object'
  ) {
    return result.structuredContent as Record<string, unknown>;
  }

  const text = result.content?.[0]?.text;

  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/**
 * A search that the seeded catalogue is known to answer.
 *
 * The check-in is a decade out, on purpose. The demo binding reads the real
 * clock — over stdio there is no other — and the catalogue refuses a check-in
 * in the past, so the `2026-09-10` this spec was written with turned six tests
 * red the day it passed, with no change to any code. A date relative to today
 * would never expire but would move the season under the catalogue every day;
 * a fixed far-future one stays in the last lead-time band
 * (`LEAD_TIME_BANDS`, 90+ days) for years, so every answer stays the same.
 */
const STAY_QUERY = {
  destination: 'Niš',
  checkIn: '2036-09-10',
  nights: 2,
  guests: 2,
};

describe('travel-supply MCP server', () => {
  let client: Client;

  beforeAll(async () => {
    const server = createTravelSupplyServer(createDemoSupplyBinding());

    // Advertises no capabilities at all — deliberately, and the same posture
    // this project's own `MCPClient` takes towards Mapbox. It is what puts
    // `create_booking` on the *degrade* branch of `confirmWrite`, which is the
    // branch a third-party CLI takes and therefore the one worth covering here.
    client = new Client({ name: 'travel-supply-spec', version: '1.0.0' });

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
        name: TRAVEL_SUPPLY_SERVER_NAME,
        version: TRAVEL_SUPPLY_SERVER_VERSION,
      });
    });

    it('advertises all three primitives', () => {
      // The thesis claim for the *second* server, as an assertion — and the
      // whole point of building it: a pattern demonstrated once is an anecdote.
      const capabilities = client.getServerCapabilities();

      expect(capabilities?.tools).toBeDefined();
      expect(capabilities?.resources).toBeDefined();
      expect(capabilities?.prompts).toBeDefined();
    });

    it('keeps the id it was given', () => {
      // `new MCPServer({ id })` throws in CommonJS, so the id is assigned
      // through `setId` afterwards. This asserts the workaround took — the
      // alternative is a random UUID that nothing would complain about. That it
      // had to be done a second time is the evidence the finding was about the
      // library rather than about the profile server.
      const server = createTravelSupplyServer(createDemoSupplyBinding());

      expect(server.id).toBe(TRAVEL_SUPPLY_SERVER_ID);
    });
  });

  describe('tools', () => {
    it('lists every tool under the ids the codebase names, and nothing else', async () => {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name).sort();

      // Reconciled against the tuple both ways: every expected name present,
      // and nothing beyond it. The same list the shield's allowlist and the
      // agent's prompt gate read, so all three move together or none does.
      expect(names).toEqual([...TRAVEL_SUPPLY_TOOL_IDS].sort());
    });

    it('forwards the behavioural annotations to the client', async () => {
      // **Plan 05 §5's `[verify at install]` on annotations, discharged on the
      // wire.** `MCPServer` copies `tool.mcp.annotations` onto the advertised
      // spec (`@mastra/mcp/dist/index.js:35139-35140`) — read out of the bundle
      // first, asserted here second, because a field that silently stopped
      // being forwarded would cost a client its whole risk vocabulary with
      // nothing failing.
      const { tools } = await client.listTools();
      const byName = new Map(tools.map((tool) => [tool.name, tool]));

      expect(byName.get(SEARCH_STAYS_TOOL_ID)?.annotations).toMatchObject({
        readOnlyHint: true,
        openWorldHint: false,
      });

      // The two that carry the spec's *warning* vocabulary, and the two whose
      // values would be a lie if copied from the searches: a hold is not
      // idempotent because calling it twice makes two holds, and a booking is
      // "destructive" in the spec's sense of an irreversible commitment.
      expect(byName.get(HOLD_OPTION_TOOL_ID)?.annotations).toMatchObject({
        readOnlyHint: false,
        idempotentHint: false,
      });
      expect(byName.get(CREATE_BOOKING_TOOL_ID)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: true,
      });
    });

    it('returns options from a search instead of suspending', async () => {
      // **The claim that cannot be made by inspection.** A regression to
      // `selection: 'suspend'` here would not throw — the call would never
      // settle, because `tools/call` has no channel a suspension could travel
      // on. Awaiting it *is* the assertion; Jest's timeout is the failure mode.
      const result = await client.callTool({
        name: SEARCH_STAYS_TOOL_ID,
        arguments: STAY_QUERY,
      });

      const payload = payloadOf(result);

      expect(payload.ok).toBe(true);
      expect(Array.isArray(payload.options)).toBe(true);
      expect((payload.options as unknown[]).length).toBeGreaterThan(0);
    });

    it('answers a search it cannot serve with a reason rather than an error', async () => {
      // The never-throw invariant, from the client's side. An unknown city is
      // an ordinary answer, not a fault: `isError` must be false and the tool
      // must supply a sentence the caller can say out loud.
      const result = await client.callTool({
        name: SEARCH_STAYS_TOOL_ID,
        arguments: { ...STAY_QUERY, destination: 'Atlantis' },
      });

      expect(result.isError).toBeFalsy();

      const payload = payloadOf(result);

      expect(payload.ok).toBe(false);
      expect(typeof payload.reason).toBe('string');
    });

    it('returns a shortlist of activities', async () => {
      const result = await client.callTool({
        name: SEARCH_ACTIVITIES_TOOL_ID,
        arguments: { destination: 'Niš' },
      });

      const payload = payloadOf(result);

      expect(payload.ok).toBe(true);
      expect((payload.options as unknown[]).length).toBeGreaterThan(0);
    });

    it('rejects an argument the schema does not allow', async () => {
      // `strictObject` at the boundary, enforced by the server before `execute`
      // is reached (`dist/index.js:35169`). `userId` specifically, because that
      // is hard rule 4 expressed as a schema: naming another traveller is
      // unexpressible here rather than filtered later.
      const result = await client.callTool({
        name: SEARCH_STAYS_TOOL_ID,
        arguments: { ...STAY_QUERY, userId: 'someone-else' },
      });

      expect(result.isError).toBe(true);
    });

    it('re-checks one option at the price the search quoted', async () => {
      const search = payloadOf(
        await client.callTool({
          name: SEARCH_STAYS_TOOL_ID,
          arguments: STAY_QUERY,
        }),
      );

      const option = (search.options as { id: string; total: number }[])[0]!;

      const checked = payloadOf(
        await client.callTool({
          name: CHECK_AVAILABILITY_TOOL_ID,
          arguments: {
            optionId: option.id,
            checkIn: STAY_QUERY.checkIn,
            nights: STAY_QUERY.nights,
          },
        }),
      );

      expect(checked.ok).toBe(true);
      // The re-resolution guarantee, end to end over the protocol: the option id
      // is the only channel a destination survives a round trip through, and the
      // lead-time band is quantised to whole UTC days, so the number cannot move
      // between two calls in the same session.
      expect((checked.option as { total: number }).total).toBe(option.total);
    });

    it('tells a caller apart an id that names nothing', async () => {
      const checked = payloadOf(
        await client.callTool({
          name: CHECK_AVAILABILITY_TOOL_ID,
          arguments: {
            optionId: 'stay_atlantis_99',
            checkIn: STAY_QUERY.checkIn,
            nights: 1,
          },
        }),
      );

      expect(checked.ok).toBe(false);
      expect(checked.option).toBeNull();
    });
  });

  describe('the write path', () => {
    /** A fresh session, so the booking assertions do not depend on each other. */
    async function connected() {
      const binding = createDemoSupplyBinding();
      const server = createTravelSupplyServer(binding);
      const fresh = new Client({ name: 'supply-write-spec', version: '1.0.0' });
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

      await Promise.all([
        fresh.connect(clientTransport),
        server.getServer().connect(serverTransport),
      ]);

      const search = payloadOf(
        await fresh.callTool({
          name: SEARCH_STAYS_TOOL_ID,
          arguments: STAY_QUERY,
        }),
      );

      const options = search.options as {
        id: string;
        availability: string;
      }[];

      // Only an available option can be reserved, so the fixture picks one
      // rather than assuming the first is — the catalogue deliberately flags one
      // of the four.
      const option = options.find((row) => row.availability === 'available');

      if (!option) {
        throw new Error('the fixture query returned no bookable option');
      }

      return { client: fresh, optionId: option.id };
    }

    it('books through an ungated write tool that declares requireApproval', async () => {
      // **The pair of evidence, on a second server.** `create_booking` carries
      // `requireApproval: true`; `@mastra/mcp`'s `tools/call` handler validates
      // arguments and calls `execute` (`dist/index.js:35169`, `:35256`) and
      // never reads the field. So this booking is made without anybody being
      // asked — which is exactly what ADR-0003 finding 2 says, and what the
      // in-process approval gate exists to supply instead.
      //
      // The other half of the pair is `travel.agent.spec.ts`, which asserts the
      // agent's copy of this same tool *is* gated.
      const { client: fresh, optionId } = await connected();

      const booked = payloadOf(
        await fresh.callTool({
          name: CREATE_BOOKING_TOOL_ID,
          arguments: {
            optionId,
            checkIn: STAY_QUERY.checkIn,
            nights: STAY_QUERY.nights,
            guests: STAY_QUERY.guests,
          },
        }),
      );

      expect(booked.ok).toBe(true);
      expect((booked.booking as { status: string }).status).toBe('confirmed');

      await fresh.close();
    });

    it('confirms an existing hold rather than booking a second time', async () => {
      const { client: fresh, optionId } = await connected();
      const args = {
        optionId,
        checkIn: STAY_QUERY.checkIn,
        nights: STAY_QUERY.nights,
        guests: STAY_QUERY.guests,
      };

      const heldResult = payloadOf(
        await fresh.callTool({ name: HOLD_OPTION_TOOL_ID, arguments: args }),
      );
      const held = heldResult.booking as { id: string; status: string };

      expect(held.status).toBe('held');

      const booked = payloadOf(
        await fresh.callTool({ name: CREATE_BOOKING_TOOL_ID, arguments: args }),
      );

      // The same row, moved — not a second one. Booking over a live hold is why
      // `hold_option` exists at all: the traveller keeps the price they were
      // quoted.
      const booking = booked.booking as { id: string; status: string };

      expect(booking.id).toBe(held.id);
      expect(booking.status).toBe('confirmed');

      await fresh.close();
    });

    it('reserves nothing for an option id that names nothing', async () => {
      const { client: fresh } = await connected();

      const attempted = payloadOf(
        await fresh.callTool({
          name: CREATE_BOOKING_TOOL_ID,
          arguments: {
            optionId: 'stay_atlantis_99',
            checkIn: STAY_QUERY.checkIn,
            nights: 1,
            guests: 1,
          },
        }),
      );

      expect(attempted.ok).toBe(false);
      expect(attempted.booking).toBeNull();

      await fresh.close();
    });
  });

  describe('resources', () => {
    it('advertises the destinations resource and reads it', async () => {
      const { resources } = await client.listResources();

      expect(resources.map((resource) => resource.uri)).toEqual(
        expect.arrayContaining([
          DESTINATIONS_RESOURCE_URI,
          CATALOGUE_SCHEMA_RESOURCE_URI,
        ]),
      );

      const read = await client.readResource({
        uri: DESTINATIONS_RESOURCE_URI,
      });
      const document = JSON.parse(textOf(read.contents[0])) as {
        destinations: { id: string; name: string }[];
      };

      expect(document.destinations.length).toBeGreaterThan(0);
      // Read through `SupplySource.listDestinations`, never from the data file,
      // so a real provider bound here would serve its own coverage unchanged —
      // and so nothing outside the simulation's one door imports the simulation.
      expect(typeof document.destinations[0]?.id).toBe('string');
      expect(typeof document.destinations[0]?.name).toBe('string');
    });

    it('serves a schema document with the closed vocabularies', async () => {
      const read = await client.readResource({
        uri: CATALOGUE_SCHEMA_RESOURCE_URI,
      });
      const document = JSON.parse(textOf(read.contents[0])) as {
        vocabularies: { availability: string[]; stayKind: string[] };
      };

      // The part a client genuinely cannot derive from a result: a search shows
      // *a* value of `availability`, and only this says there are exactly four
      // and what they are — which is what tells a client how many cases it has
      // to render. Generated from the Zod schemas, so it cannot drift from the
      // validators that actually run.
      expect(document.vocabularies.availability).toEqual([
        ...STAY_AVAILABILITY,
      ]);
      expect(document.vocabularies.stayKind).toEqual([...STAY_KINDS]);
    });

    it('advertises the booking template on its own handler', async () => {
      // `resourceTemplates` is served by `ListResourceTemplatesRequestSchema`
      // (`dist/index.js:35409-35416`), a *different* handler from the one the
      // read path consults — which is the whole reason the next test exists.
      const { resourceTemplates } = await client.listResourceTemplates();

      expect(
        resourceTemplates.map((template) => template.uriTemplate),
      ).toContain(BOOKING_RESOURCE_TEMPLATE);
    });

    it('enumerates a booking as a concrete URI once it exists, and reads it', async () => {
      // **The finding, on a second server: a template alone is unreadable.**
      // `resources/read` matches the requested URI against whatever
      // `listResources` last returned and answers `InvalidParams` otherwise,
      // before `getResourceContent` runs. So the server must enumerate one
      // concrete `supply://bookings/<id>` per booking as well as advertising the
      // shape — and this is the only place in the repository that can prove it,
      // because the Inspector CLI spawns a fresh subprocess per command and
      // loses the write.
      const binding = createDemoSupplyBinding();
      const server = createTravelSupplyServer(binding);
      const fresh = new Client({
        name: 'supply-resource-spec',
        version: '1.0.0',
      });
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();

      await Promise.all([
        fresh.connect(clientTransport),
        server.getServer().connect(serverTransport),
      ]);

      const before = await fresh.listResources();

      expect(
        before.resources.filter((resource) =>
          resource.uri.startsWith(BOOKING_RESOURCE_URI_PREFIX),
        ),
      ).toHaveLength(0);

      const search = payloadOf(
        await fresh.callTool({
          name: SEARCH_STAYS_TOOL_ID,
          arguments: STAY_QUERY,
        }),
      );
      const option = (
        search.options as { id: string; availability: string }[]
      ).find((row) => row.availability === 'available')!;

      const booked = payloadOf(
        await fresh.callTool({
          name: CREATE_BOOKING_TOOL_ID,
          arguments: {
            optionId: option.id,
            checkIn: STAY_QUERY.checkIn,
            nights: STAY_QUERY.nights,
            guests: STAY_QUERY.guests,
          },
        }),
      );
      const bookingId = (booked.booking as { id: string }).id;

      const after = await fresh.listResources();
      const bookingUris = after.resources
        .map((resource) => resource.uri)
        .filter((uri) => uri.startsWith(BOOKING_RESOURCE_URI_PREFIX));

      expect(bookingUris).toHaveLength(1);

      const read = await fresh.readResource({ uri: bookingUris[0]! });
      const document = JSON.parse(textOf(read.contents[0])) as {
        id: string;
        status: string;
      };

      expect(document.id).toBe(bookingId);
      expect(document.status).toBe('confirmed');

      await fresh.close();
    });

    it('refuses to read a booking URI it never enumerated', async () => {
      // The read gate, from the client's side: this fails at the protocol level
      // rather than returning an error document, because `listResources` never
      // named it.
      await expect(
        client.readResource({
          uri: `${BOOKING_RESOURCE_URI_PREFIX}does-not-exist`,
        }),
      ).rejects.toThrow();
    });
  });

  describe('prompts', () => {
    it('lists the prompt under the name the codebase uses', async () => {
      const { prompts } = await client.listPrompts();

      expect(prompts.map((prompt) => prompt.name)).toEqual([
        ...TRAVEL_SUPPLY_PROMPTS,
      ]);
    });

    it('fills the template and asks for a choice rather than a pick', async () => {
      const { messages } = await client.getPrompt({
        name: CHOOSE_STAY_PROMPT,
        arguments: { destination: 'Lisbon', budget: '€90 a night' },
      });

      const text = textOf(messages[0]?.content);

      expect(text).toContain('Lisbon');
      expect(text).toContain('€90 a night');
      // The instruction that carries the phase's subject over a transport that
      // cannot pause: what the agent gets as a *mechanism*, a third-party client
      // gets as guidance.
      expect(text).toMatch(/let me pick|do not choose for me/i);
      // And the honesty half, which must survive however the arguments are
      // filled in.
      expect(text).toMatch(/simulated/i);
    });

    it('omits an argument that was not supplied', async () => {
      const { messages } = await client.getPrompt({
        name: CHOOSE_STAY_PROMPT,
        arguments: { destination: 'Prague' },
      });

      // `undefined` must render as nothing rather than as the string
      // "undefined", which is what a naive template interpolation produces and
      // what a person then reads.
      expect(textOf(messages[0]?.content)).not.toContain('undefined');
    });

    it('rejects a call that omits the required argument', async () => {
      // The server validates required arguments against `prompt.arguments`
      // itself (`dist/index.js:35485-35491`), before `getPromptMessages` runs.
      await expect(
        client.getPrompt({ name: CHOOSE_STAY_PROMPT, arguments: {} }),
      ).rejects.toThrow();
    });
  });
});
