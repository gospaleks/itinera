import { MCPServer } from '@mastra/mcp';

import type { BookingStore } from './booking-store';
import type { SupplyContext, SupplySource } from './supply-source';
import { createTravelSupplyPrompts } from './supply.prompts';
import { createTravelSupplyResources } from './supply.resources';
import {
  TRAVEL_SUPPLY_SERVER_ID,
  TRAVEL_SUPPLY_SERVER_NAME,
  TRAVEL_SUPPLY_SERVER_VERSION,
} from './travel-supply.constants';
import { createTravelSupplyTools } from './travel-supply.tools';

/**
 * The **second** custom MCP server this project exposes: tools, resources and
 * prompts on one surface, over the simulated catalogue.
 *
 * **Why a second server is a result rather than more of the same.** ADR-0003
 * settled a pattern — tool definitions written once and parameterised by a
 * source, so the agent binds them to real data in-process while the stdio entry
 * point binds them to something with no import path to a service or a database.
 * A pattern demonstrated once is an anecdote. This server is the same pattern
 * applied to an unrelated domain, and the two findings that shaped the first one
 * turn out not to have been about profiles at all: `new MCPServer({ id })` still
 * throws in CommonJS, and a resource template still publishes nothing readable
 * unless `listResources` enumerates it.
 *
 * **What is different here, and it is the phase's subject.** `search_stays`
 * means the same thing on both bindings and can only *pause* on one of them:
 * over `tools/call` there is one request and one response, so
 * `createTravelSupplyTools` is given `selection: 'return'` here and the options
 * come back as an ordinary result. That is the third instance of this project's
 * transport asymmetry, after ADR-0002 and ADR-0003 — and `create_booking`
 * carries the older half of the same theme, since its `requireApproval: true` is
 * simply unread by the `tools/call` handler.
 *
 * **Kept out of `index.ts` on purpose**, exactly as `createTravelProfileServer`
 * is: importing this module pulls in `MCPServer` and every transport it can
 * start, and the agent — the largest consumer of this directory — needs only the
 * tools. The stdio entry point and the compliance spec import it from here
 * directly.
 *
 * **And not registered on the Mastra instance**, for the three reasons
 * `travel-profile.server.ts` records in full. The third one applies with more
 * force here: registration would place an ungated *booking* tool in the runtime
 * with no consumer.
 */
export interface TravelSupplyServerSources {
  /** The catalogue. Shared with the agent, because a catalogue is not per-user. */
  source: SupplySource;
  /**
   * Where holds and bookings go — **the per-user half, and the reason this is a
   * separate parameter.**
   *
   * ADR-0003's demo/real split applies here rather than to the catalogue: the
   * stdio entry point passes `createMemoryBookingStore()`, and stage 4's agent
   * binding passes a store over the `bookings` table. An object rather than two
   * positionals, for the reason `TravelProfileServerSources` became one — two
   * parameters of unrelated interface types are a transposition that nothing
   * reveals until an Inspector session serves the wrong thing.
   *
   * **It must be the same store `source` was built with.** The tools reach it
   * through `SupplySource.hold`/`book`, because reserving is an act on the
   * catalogue's own option; the *resources* read it directly, because
   * `supply://bookings/` is per-user and `SupplySource` deliberately is not.
   * Passing two different stores would advertise an empty booking list beside a
   * `create_booking` that works. `createDemoSupplySource()` builds both from one
   * store precisely so no caller has to remember this.
   */
  bookings: BookingStore;
  /**
   * Injected, and defaulted only at the very edge.
   *
   * A hold's expiry is evaluated against this, so a spec can freeze it and watch
   * a hold lapse without waiting fifteen minutes.
   */
  clock?: () => Date;
  /** ISO 4217 the catalogue quotes in. Quoted, never converted. */
  currency?: string;
}

export function createTravelSupplyServer({
  source,
  bookings,
  clock = () => new Date(),
  currency = 'EUR',
}: TravelSupplyServerSources): MCPServer {
  const context = (): SupplyContext => ({ now: clock(), currency });

  const server = new MCPServer({
    // `id` is deliberately **not** passed here, and is set below instead.
    // `new MCPServer({ id })` throws in CommonJS, and this backend is CommonJS:
    // `MCPServerBase` slugifies a supplied id through a double-wrapped ESM-only
    // package, so the function ends up at `.default.default` and the call is a
    // `TypeError` before the server is ever constructed. The evidence, with line
    // numbers, is on `travel-profile.server.ts`; it is restated here only as a
    // warning, because the obvious "tidy-up" is to pass the id like any other
    // option and nothing in the types says why that fails.
    name: TRAVEL_SUPPLY_SERVER_NAME,
    version: TRAVEL_SUPPLY_SERVER_VERSION,
    description:
      'A simulated catalogue of places to stay and things to do across ten ' +
      'European cities: search with prices, availability and ratings, re-check ' +
      'an option, hold it, and book it.',
    /**
     * Advertised to clients that ask, and **never** injected into this project's
     * own agent.
     *
     * A server's `instructions` string is rendered by `@mastra/core` into the
     * system prompt as a `## Guidance from MCP server "<name>"` section, for any
     * server whose definition sets `forwardInstructions: true` — which is the
     * cheapest tool-poisoning vector there is, and which every definition in
     * `mcp.config.ts` explicitly declines (`docs/05-security-model.md`).
     *
     * The first sentence is the one that matters: a client that reads this and
     * nothing else still knows the numbers are invented.
     */
    instructions:
      'Every price, rating and availability here is simulated: nothing is ' +
      'reserved with any real supplier and no figure should be presented as a ' +
      'real offer. Search first, then show the traveller the options — ' +
      'including any that are sold out or over budget — and let them choose. ' +
      'Re-check an option with check_availability before reserving it.',
    tools: createTravelSupplyTools(source, {
      // The MCP binding. `tools/call` is one request and one response, so a
      // suspension has no channel to reach a remote client on; the options come
      // back as an ordinary result instead. `verify:supply-server` asserts that
      // the call *returns* rather than hanging, which is the only way to prove
      // this from outside the process.
      selection: 'return',
      clock,
      currency,
    }),
    resources: createTravelSupplyResources({
      source,
      bookings,
      clock,
      context,
    }),
    prompts: createTravelSupplyPrompts(),
  });

  // Through the public setter, which assigns directly and slugifies nothing. It
  // is a no-op when the constructor already set an id, so omitting `id` above is
  // what makes this line effective.
  server.setId(TRAVEL_SUPPLY_SERVER_ID);

  return server;
}
