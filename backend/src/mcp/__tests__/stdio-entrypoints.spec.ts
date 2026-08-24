import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Neither stdio entry point can reach a real traveller's data, and this proves
 * it from the import graph rather than from behaviour.
 *
 * **Why static.** stdio gives an MCP server no per-request identity — a
 * subprocess is handed environment variables once, at spawn, and no
 * `Authorization` header ever follows — and hard rule 4 forbids taking a user id
 * from the model instead. So each stdio server is bound to something that holds
 * no real user's data. A behavioural test could only show that the paths it
 * happened to run served demo data; the risk is a *future* import quietly giving
 * one of these processes a route to a service or to the database, at which point
 * the binding becomes one refactor away from a leak.
 *
 * Walking the closure is the only check that stays true for code not yet
 * written. Same shape as `process-env-boundary.spec.ts` and
 * `mastra-boundary.spec.ts`: no runtime, no mocks, just the source.
 *
 * It also guards the other stdio hazard, which is quieter: **stdout is the
 * protocol**. Newline-delimited JSON-RPC shares that stream, so one stray
 * `console.log` makes a client's parser fail on a message nobody sent.
 *
 * **It moved here from `travel-profile/__tests__/` in plan 05 stage 2**, when
 * `travel-supply` became the second entry point. Everything except the
 * per-server expectations was already a pure function of the entry path, and the
 * shared rule — no service, repository, module, controller, `database/`,
 * `app.module` or `config/` — was written in stage 5 to survive exactly this: a
 * guard stated against the modules that exist is a guard that expires (§4.6.60).
 * Leaving it under one server's directory would have made that server's tests
 * the authority on the other's.
 */

const SRC_ROOT = resolve(__dirname, '..', '..');

/** `import … from './x'` and `export … from './x'`, relative specifiers only. */
const RELATIVE_IMPORT = /(?:from|import)\s+['"](\.[^'"]+)['"]/g;

/**
 * `import type … from` and `export type … from`, which emit no `require`.
 *
 * Removing them is not a convenience, it is what makes this scan agree with the
 * program that actually runs. `modules/users/dto/user.dto.ts` names
 * `../users.repository` — and through it `database/`, `drizzle.provider` and
 * `config/` — but only as `import type { User }`, so TypeScript elides it and
 * the compiled `dist/modules/users/dto/user.dto.js` requires nothing but
 * `nestjs-zod` and `zod`. Counting it would fail this spec over a dependency
 * that does not exist at runtime.
 *
 * The approximation errs safe: an all-inline-type list
 * (`import { type User } from …`) is also elided but is *not* skipped here, so
 * the worst case is a spurious failure somebody then investigates — never a
 * real database path waved through.
 */
const TYPE_ONLY_IMPORT =
  /\b(?:import|export)\s+type\s+[^;]*?from\s*['"][^'"]+['"]/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function stripTypeOnlyImports(source: string): string {
  return source.replace(TYPE_ONLY_IMPORT, '');
}

/** Resolves a relative specifier to a `.ts` file, following the `index.ts` convention. */
function resolveModule(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier);

  for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Every first-party module the entry point pulls in, transitively.
 *
 * Bare specifiers (`@mastra/mcp`, `zod`) are deliberately not followed: this is
 * a statement about what *this repository* wires together, and `node_modules` is
 * neither ours to constrain nor small enough to walk.
 */
function importClosure(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];

  while (queue.length > 0) {
    const file = queue.pop()!;

    if (seen.has(file)) {
      continue;
    }

    seen.add(file);

    const source = stripTypeOnlyImports(
      stripComments(readFileSync(file, 'utf8')),
    );

    for (const [, specifier] of source.matchAll(RELATIVE_IMPORT)) {
      if (!specifier) {
        continue;
      }

      const resolved = resolveModule(file, specifier);

      if (resolved) {
        queue.push(resolved);
      }
    }
  }

  return [...seen].map((file) => relative(SRC_ROOT, file).replace(/\\/g, '/'));
}

interface EntryPoint {
  /** The script under `src/scripts/`. */
  script: string;
  /** The call the stdout redirect must precede. */
  serverCall: string;
  /** Modules that must be there — the binding this server is supposed to have. */
  required: string[];
  /** Modules that must not be — the ones that would make it a leak. */
  forbidden: string[];
}

const ENTRY_POINTS: EntryPoint[] = [
  {
    script: 'travel-profile-stdio.ts',
    serverCall: 'createTravelProfileServer(',
    // The demo sources and the real ones live in separate files for exactly
    // this assertion. `travel-profile.source.ts` is where `UsersService` and
    // `TripsService` are named; keeping it out of the closure is what makes
    // "stdio serves no real user data" structural rather than a branch inside a
    // tool. The demo trips *are* required, because a server advertising
    // `traveler://trips/{id}` with nothing to enumerate would publish a
    // capability that fails on every read.
    required: [
      'mcp/travel-profile/travel-profile.demo.ts',
      'modules/trips/dto/itinerary.schema.ts',
    ],
    forbidden: [
      'mcp/travel-profile/travel-profile.source.ts',
      'modules/trips/trips.service.ts',
      'modules/trips/trips.repository.ts',
      'database/schema/trips.ts',
    ],
  },
  {
    script: 'travel-supply-stdio.ts',
    serverCall: 'createTravelSupplyServer(',
    // The supply server's binding is a seeded catalogue plus an in-memory
    // booking store. The catalogue half needs no demo/real split — a catalogue
    // holds no per-user data — but the *bookings* half does, and that is where
    // ADR-0003's split actually applies here.
    required: [
      'mcp/travel-supply/travel-supply.demo.ts',
      'mcp/travel-supply/memory-booking-store.ts',
      'mcp/travel-supply/simulated-supply-source.ts',
    ],
    // `user-booking-store.ts` does not exist yet — stage 4 adds it, over the
    // `bookings` table and `BookingsService`. Naming it now is deliberate: the
    // day it lands, this line is what stops it being wired into a subprocess
    // that opens no connection and has no user.
    forbidden: [
      'mcp/travel-supply/user-booking-store.ts',
      'modules/users/users.service.ts',
      'modules/trips/trips.service.ts',
    ],
  },
];

describe.each(ENTRY_POINTS)(
  'the $script entry point',
  ({ script, serverCall, required, forbidden }) => {
    const entry = join(SRC_ROOT, 'scripts', script);
    const closure = importClosure(entry);

    it('exists and pulls something in', () => {
      // A guard on the guard: a renamed script would otherwise make every rule
      // below pass over a one-file closure and report that nothing is wrong.
      expect(existsSync(entry)).toBe(true);
      expect(closure.length).toBeGreaterThan(1);
    });

    it('imports the binding it is supposed to have', () => {
      for (const file of required) {
        expect(closure).toContain(file);
      }
    });

    it('has no path to the modules that would make it a leak', () => {
      for (const file of forbidden) {
        expect(closure).not.toContain(file);
      }
    });

    it('has no path to any module service, the database, or NestJS', () => {
      // **Matched by file *role*, not by module name.** The filter used to name
      // `modules/users/users.` — correct while `users` was the only module a
      // server could reach, and it would silently have waved
      // `modules/trips/trips.service.ts` through the moment `save_trip`
      // arrived. A rule stated as "no service, repository, module or controller
      // from any feature module" cannot rot when a fourth module appears, which
      // is the whole point of a static guard.
      //
      // `config/` is in the list, and it is why both entry points hard-code
      // what they need — `DEMO_PROFILE` on one side, `DEMO_SUPPLY_SEED` on the
      // other. A subprocess that opens no connection and boots no container has
      // no legitimate way to reach validated configuration, and
      // `process-env-boundary.spec.ts` closes the other door.
      const violations = closure.filter(
        (file) =>
          /^modules\/[^/]+\/[^/]+\.(service|repository|module|controller)\.ts$/.test(
            file,
          ) ||
          file.startsWith('database/') ||
          file.startsWith('app.module') ||
          file.startsWith('config/'),
      );

      // `modules/*/dto/` is allowed and is present in both: the schemas are what
      // the demo documents, the tool input schemas and the resources are built
      // from, and nothing in a `dto/` folder opens a connection.
      //
      // `modules/trips/dto/trip.dto.ts` is the near miss worth naming: it *does*
      // value-import the Drizzle schema, for `TRIP_STATUSES`. That is why
      // `trip.tools.ts`, `travel-profile.demo.ts` and `supply.schemas.ts` all
      // deep-import a specific file rather than a `dto` barrel — a barrel would
      // re-export `trip.dto` and pull `database/schema/trips.ts` in, which this
      // filter would then catch.
      expect(violations).toEqual([]);
    });

    it('writes nothing to stdout except through the transport', () => {
      // `console.log` and `console.info` both write to stdout, and Mastra's own
      // `ConsoleLogger.info` is `console.info` — `startStdio()` logs through it
      // *after* the transport is connected. Each entry point redirects all
      // three onto `console.error`, so the assertion is that the redirect is
      // present and that no call site slipped in above it.
      const source = stripComments(readFileSync(entry, 'utf8'));

      expect(source).toContain('console.log = console.error');
      expect(source).toContain('console.info = console.error');
      expect(source).toContain('console.debug = console.error');

      // Redirect first, everything else after. A `console.log` before the
      // reassignment would still reach stdout.
      const redirect = source.indexOf('console.log = console.error');
      const firstServerCall = source.indexOf(serverCall);

      expect(firstServerCall).toBeGreaterThan(-1);
      expect(redirect).toBeGreaterThan(-1);
      expect(redirect).toBeLessThan(firstServerCall);
    });
  },
);
