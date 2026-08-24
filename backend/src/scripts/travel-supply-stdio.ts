import { createDemoSupplyBinding } from '../mcp/travel-supply/travel-supply.demo';
import { createTravelSupplyServer } from '../mcp/travel-supply/travel-supply.server';

/**
 * The `travel-supply` MCP server, over stdio.
 *
 * Run it with `npm run mcp:travel-supply`, or point a client at
 * `node dist/scripts/travel-supply-stdio.js`. The **second** entry point of this
 * shape, and it exists for the same reason the first does: so MCP Inspector and
 * any other third-party client can prove this server standards-compliant with
 * the agent switched off entirely. That a second one was written by following
 * the first is the evidence behind plan 05's claim that ADR-0003 settled a
 * reusable pattern rather than a one-off.
 *
 * **Two things it cannot do, and neither is a check inside this file.**
 *
 * It cannot suspend. `search_stays` pauses the agent's run and waits for the
 * traveller to choose; over `tools/call` there is one request and one response,
 * so the server binding returns the options instead
 * (`travel-supply.server.ts` passes `selection: 'return'`). A framework HITL
 * primitive that exists in-process and is structurally absent on the protocol
 * path is the third instance of this project's transport theme.
 *
 * It cannot gate a write. `create_booking` carries `requireApproval: true` and
 * `@mastra/mcp`'s `tools/call` handler never reads that field, so a booking made
 * through this process goes through unasked — exactly as `update_preferences`
 * and `save_trip` do on the profile server. `npm run verify:supply-server` keeps
 * that demonstration current rather than leaving it as an assertion in prose.
 *
 * **It holds no real traveller's data**, and that is a property of the import
 * graph. There is no path from here to any service, repository, Drizzle or `pg`:
 * the catalogue is a seeded simulation and the bookings live in a `Map` for the
 * life of the process. `src/mcp/__tests__/stdio-entrypoints.spec.ts` walks the
 * closure and asserts it, for this entry point and for the profile one, from the
 * same rules.
 *
 * **The seed is a constant, and it has to be.** That same closure check forbids
 * anything under `config/`, and `process-env-boundary.spec.ts` forbids reading
 * the raw environment outside it — so `DEMO_SUPPLY_SEED` is written down rather
 * than looked up. It matches `SEED`'s default, so the catalogue browsed here is
 * the one a developer sees in chat.
 *
 * **No NestJS container**, for the reasons the profile entry point records:
 * booting `AppModule` would open a database pool this process must not have, and
 * it would start pino — see the stdout note below.
 */

/**
 * stdout belongs to the protocol from here on.
 *
 * MCP over stdio frames newline-delimited JSON on stdout, so a single stray line
 * makes the client's parser fail on a message it never sent. Node's
 * `console.log`, `console.info` and `console.debug` all write there, and at
 * least one library on this path uses them: Mastra's `ConsoleLogger.info` is
 * `console.info` (`@mastra/core/dist/logger-B_aQzjbm.js:154`), and `startStdio()`
 * logs "Started MCP Server (stdio)" through it *after* the transport is
 * connected.
 *
 * Redirecting the three onto `console.error` — which writes to stderr with the
 * same formatting — fixes it for every library at once, rather than for whichever
 * one was noticed. Diagnostics stay visible; they simply arrive on the channel a
 * stdio client ignores.
 */
console.log = console.error;
console.info = console.error;
console.debug = console.error;

async function main(): Promise<void> {
  // One store behind both the booking tools and the booking resources — see
  // `createDemoSupplyBinding`, which exists so that cannot be got wrong here.
  const { source, bookings } = createDemoSupplyBinding();

  const server = createTravelSupplyServer({ source, bookings });

  // Resolves once the transport is connected; the process then stays alive
  // because the transport holds stdin open. Nothing to await afterwards, and
  // nothing to print — the next thing on stdout must be a JSON-RPC message.
  await server.startStdio();
}

main().catch((error: unknown) => {
  console.error('travel-supply MCP server failed to start');
  console.error(error);
  process.exitCode = 1;
});
