import {
  createDemoProfileSource,
  createDemoTripSource,
} from '../mcp/travel-profile/travel-profile.demo';
import { createTravelProfileServer } from '../mcp/travel-profile/travel-profile.server';

/**
 * The `travel-profile` MCP server, over stdio.
 *
 * Run it with `npm run mcp:travel-profile`, or point a client at
 * `node dist/scripts/travel-profile-stdio.js`. It exists so MCP Inspector and
 * any other third-party client can prove this server standards-compliant with
 * the agent switched off entirely — which is what the thesis's "all three
 * primitives" claim rests on.
 *
 * **It serves the demo profile and the demo trips, and cannot serve anything
 * else.** stdio has no per-request identity: a subprocess receives environment
 * variables once, at spawn, and no `Authorization` header ever follows. Hard
 * rule 4 forbids taking a user id from the model instead, so there is no honest
 * way for this process to know whose profile or whose trips to read — and both
 * write tools reach it ungated, because `requireApproval` is an agent-runtime
 * concept that `@mastra/mcp`'s `tools/call` handler never reads.
 *
 * That is enforced by what this file imports, not by a check inside it. There is
 * no path from here to `UsersService`, `TripsService`, Drizzle or `pg`, which is
 * why both demo sources live in a module of their own;
 * `src/mcp/travel-profile/__tests__/stdio-entrypoint.spec.ts` asserts the
 * closure statically.
 *
 * **No NestJS container, and that is not only about speed.** Booting `AppModule`
 * would open a database pool this process must not have, and it would start
 * pino — see the stdout note below.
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
  const server = createTravelProfileServer({
    profile: createDemoProfileSource(),
    trips: createDemoTripSource(),
  });

  // Resolves once the transport is connected; the process then stays alive
  // because the transport holds stdin open. Nothing to await afterwards, and
  // nothing to print — the next thing on stdout must be a JSON-RPC message.
  await server.startStdio();
}

main().catch((error: unknown) => {
  console.error('travel-profile MCP server failed to start');
  console.error(error);
  process.exitCode = 1;
});
