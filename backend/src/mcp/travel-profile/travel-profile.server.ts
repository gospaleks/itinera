import { MCPServer } from '@mastra/mcp';

import { createTravelProfilePrompts } from './profile.prompts';
import { createTravelProfileResources } from './profile.resources';
import { createTravelProfileTools } from './profile.tools';
import { createTravelTripTools } from './trip.tools';
import {
  TRAVEL_PROFILE_SERVER_ID,
  TRAVEL_PROFILE_SERVER_NAME,
  TRAVEL_PROFILE_SERVER_VERSION,
} from './travel-profile.constants';
import type {
  TravelProfileSource,
  TravelTripSource,
} from './travel-profile.types';

/**
 * Everything the server reads and writes.
 *
 * An object rather than two positionals since stage 5, for the reason
 * `TravelAgentModels` became one: two parameters of unrelated interface types
 * are a transposition waiting to happen, and both are `Promise`-returning
 * objects that a mistake would not reveal until an Inspector session served the
 * wrong thing.
 */
export interface TravelProfileServerSources {
  profile: TravelProfileSource;
  trips: TravelTripSource;
}

/**
 * This project's own MCP server: tools, resources and prompts on one surface.
 *
 * **Kept out of `index.ts` on purpose.** Importing this module pulls in
 * `MCPServer` and every transport it can start, which is why the constants, the
 * types, the tools and the demo source are each importable without it — the same
 * reason `agent/tools/mcp-tools.ts` deep-imports `../../mcp/mcp.constants`
 * rather than the barrel. The agent needs the *tools*; only the stdio entry
 * point and the compliance specs need the server.
 *
 * **It is deliberately not registered on the Mastra instance**, which plan 03
 * stage 2 asks for. Three reasons, in order of weight:
 *
 * 1. Registration attaches no transport and mounts no route — `new Mastra({
 *    mcpServers })` stores the object and nothing else
 *    (`@mastra/core/dist/mastra-Qdk2LI3v.js:845`) — and it cannot mount one here,
 *    because ADR-0002 removed `MastraModule`.
 * 2. The plan's stated purpose for it, "so the agent consumes its tools with
 *    full `requestContext`", is not what registration does. `Agent({ tools })`
 *    is what gives the agent tools, and that is the path taken.
 * 3. A registered server built on the real source would place an **ungated write
 *    tool** in the runtime: `requireApproval` is an agent-runtime concept and
 *    nothing in `@mastra/mcp`'s `tools/call` handler reads it. A hazard with no
 *    consumer is worse than an absence.
 *
 * Registration becomes meaningful in stage 7, where `startHTTP()` gives the
 * server a transport and first-party JWT middleware gives it per-request
 * identity. ADR-0003 records the sequencing.
 */
export function createTravelProfileServer(
  sources: TravelProfileServerSources,
): MCPServer {
  const server = new MCPServer({
    // `id` is deliberately **not** passed here, and is set below instead. See
    // the note under this factory: passing it crashes every CommonJS consumer,
    // which is all of them in this repository.
    name: TRAVEL_PROFILE_SERVER_NAME,
    version: TRAVEL_PROFILE_SERVER_VERSION,
    description:
      'The traveller’s saved travel profile and their saved trips: preferences ' +
      'to read and update, the schema they obey, itineraries to list, save and ' +
      'read back, and prompt templates for planning around all of it.',
    /**
     * Advertised to clients that ask, and *not* injected into this project's own
     * agent — `buildMapboxServer` sets `forwardInstructions: false` on the
     * consuming side for exactly this class of string, since server-supplied
     * instructions are the cheapest tool-poisoning vector there is.
     */
    instructions:
      'Read the profile before assuming a preference. Send only the fields ' +
      'that change when updating it; a scalar is cleared with null and a list ' +
      'with an empty array. Saved trips are listed as summaries; read one at ' +
      'traveler://trips/{id} for the full day by day plan.',
    tools: {
      ...createTravelProfileTools(sources.profile),
      ...createTravelTripTools(sources.trips),
    },
    resources: createTravelProfileResources(sources.profile, sources.trips),
    prompts: createTravelProfilePrompts(),
  });

  // The id, set through the public setter rather than through the constructor.
  //
  // **`new MCPServer({ id })` throws in CommonJS, and this backend is
  // CommonJS.** `MCPServerBase`'s constructor slugifies a supplied id
  // (`@mastra/core/dist/mcp/index.cjs:121`), and the CJS bundle reaches the
  // slugify function through `__toESM(require('@sindresorhus/slugify'), 1)`.
  // That package is ESM-only; `require()` already hands back an
  // `__esModule`-flagged namespace whose `.default` is the function, and
  // `__toESM` wraps it a second time — so `.default` becomes the namespace and
  // the function ends up at `.default.default`. The call is
  // `(0, slugify.default)(config.id)`, which throws
  // `TypeError: (0 , _sindresorhus_slugify.default) is not a function` before
  // the server is ever constructed. Reproduced against the installed 1.57.0, not
  // inferred; it is the same class of ESM interop problem
  // `jest.esm-interop.js` documents.
  //
  // `setId` takes the other branch: it assigns directly and slugifies nothing.
  // It is a no-op when the constructor already set an id, so omitting `id` above
  // is what makes this line effective — and `TRAVEL_PROFILE_SERVER_ID` is
  // already slug-shaped, so nothing is lost by skipping the slugify that would
  // have run.
  server.setId(TRAVEL_PROFILE_SERVER_ID);

  return server;
}
