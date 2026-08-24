import { z } from 'zod';

import { createDemoProfileSource } from '../../mcp/travel-profile/travel-profile.demo';
import { createDemoTripSource } from '../../mcp/travel-profile/travel-profile.demo';
import { emptyPreferences } from '../../modules/users';
import { createTravelAgent } from '../agents/travel.agent';

/**
 * Every tool this agent offers must survive being sent to a function-calling
 * API, and one of them did not.
 *
 * **What happened.** `save_trip` joined the toolset in phase 3 stage 5 with an
 * itinerary schema whose `schemaVersion` was a `z.literal(1)`. That is
 * `{ type: 'number', const: 1 }` in JSON Schema, which the AI SDK renders as
 * `enum: [1]` in a Gemini function declaration — and Gemini rejects a non-string
 * enum member with a **400 on the request itself**:
 *
 * > Invalid value at 'tools[0].function_declarations[5].parameters
 * > .properties[1].value.properties[0].value.enum[0]' (TYPE_STRING), 1
 *
 * Tool declarations are sent on every turn whether or not a tool is used, so
 * from that stage onwards *no* turn against the real model could complete —
 * not just saving a trip. It went unnoticed for a whole stage because every
 * spec in this suite drives a mock model, which validates nothing, and because
 * the stage's own verification was MCP Inspector, which checks a tool against
 * the MCP schema rather than against a provider's narrower subset.
 *
 * **So this spec exists to make the class of failure loud rather than the one
 * instance of it.** It is not "is `schemaVersion` gone" — that would pass
 * forever and catch nothing new. It walks every tool the agent actually offers
 * and fails on any construct known to be unportable, which is what a spec has
 * to do to be worth more than the bug that prompted it.
 *
 * It cannot prove a schema is acceptable to every provider; a provider's
 * accepted subset is not published as a machine-readable thing. It encodes the
 * one rule this project has paid to learn.
 */

const agent = createTravelAgent(
  {
    chat: 'google/gemini-3.6-flash',
    title: 'google/gemini-3.5-flash-lite',
    classifier: 'google/gemini-3.5-flash-lite',
  },
  {
    loadPreferences: () => Promise.resolve(emptyPreferences()),
    // No MCP server: a third party's schema is not ours to fix, and the point
    // here is the tools this repository writes.
    loadMcpTools: () => Promise.resolve({}),
    profileSource: createDemoProfileSource(),
    tripSource: createDemoTripSource(),
    // **A source is passed so the supply tools are in the walk**, and that is
    // the whole reason this line exists: `supplySource` is optional, so an
    // agent built without one has no `search_stays` and this file would report
    // that every schema is portable while never having looked at the newest
    // one. The source answers nothing — what it returns is irrelevant here,
    // only that the tools exist to be inspected.
    supplySource: {
      listDestinations: () => Promise.resolve([]),
      searchStays: () => Promise.resolve([]),
      searchActivities: () => Promise.resolve([]),
      checkAvailability: () => Promise.resolve(null),
      hold: () => Promise.resolve(null),
      book: () => Promise.resolve(null),
    },
  },
);

/**
 * Every `enum` / `const` value anywhere in a JSON Schema, with its path.
 *
 * Recursive because the offending field was three levels down — inside
 * `itinerary`, inside `save_trip`'s parameters — and a check that only looked
 * at top-level properties would have passed while the agent was unusable.
 */
function enumValues(
  node: unknown,
  path = '',
): { path: string; value: unknown }[] {
  if (Array.isArray(node)) {
    return node.flatMap((entry, index) =>
      enumValues(entry, `${path}[${index}]`),
    );
  }

  if (typeof node !== 'object' || node === null) {
    return [];
  }

  const found: { path: string; value: unknown }[] = [];

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const here = path ? `${path}.${key}` : key;

    if (key === 'const') {
      found.push({ path: here, value });
    } else if (key === 'enum' && Array.isArray(value)) {
      value.forEach((entry, index) =>
        found.push({ path: `${here}[${index}]`, value: entry }),
      );
    } else {
      found.push(...enumValues(value, here));
    }
  }

  return found;
}

describe('the agent’s tool schemas, as a function-calling API receives them', () => {
  it('offers the tools this test claims to check', async () => {
    // A guard on the guard. If `listTools` ever returned nothing — a refactor,
    // a renamed field — every assertion below would pass over an empty list
    // and report that nothing is wrong.
    //
    // **Raised from 7 to 11 in plan 05 stage 2**, when the supply surface went
    // from one tool to five. It is a floor rather than an exact count, so it
    // does not have to be edited for every new tool — but it does have to be
    // raised when a *whole surface* lands, or the guard stops describing the
    // suite it guards: at 7 it would have gone on passing with the four new
    // schemas silently unchecked, which is precisely the state that let a
    // `z.literal(1)` reach Gemini and break every turn for a stage (§4.6.69).
    const tools = await agent.listTools();

    expect(Object.keys(tools).length).toBeGreaterThanOrEqual(11);
  });

  it('uses no non-string enum or const value anywhere in an input schema', async () => {
    const tools = await agent.listTools();
    const offenders: string[] = [];

    for (const [name, tool] of Object.entries(tools)) {
      const schema = (tool as { inputSchema?: unknown }).inputSchema;

      if (!schema || !(schema instanceof z.ZodType)) {
        continue;
      }

      // `io: 'input'` because that is the direction a tool argument travels,
      // and because an output-shaped conversion resolves defaults differently.
      const json = z.toJSONSchema(schema, { io: 'input' });

      for (const { path, value } of enumValues(json)) {
        if (typeof value !== 'string') {
          offenders.push(`${name}: ${path} = ${JSON.stringify(value)}`);
        }
      }
    }

    // Named rather than counted, so a failure says which tool and which field
    // instead of leaving the next person to reproduce a provider 400 to find
    // out.
    expect(offenders).toEqual([]);
  });
});
