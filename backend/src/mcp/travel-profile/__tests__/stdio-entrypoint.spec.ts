import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * The stdio entry point cannot reach a real traveller's data, and this proves it
 * from the import graph rather than from behaviour.
 *
 * **Why static.** stdio gives an MCP server no per-request identity — a
 * subprocess is handed environment variables once, at spawn, and no
 * `Authorization` header ever follows — and hard rule 4 forbids taking a user id
 * from the model instead. So the stdio server is bound to a demo document. A
 * behavioural test could only show that the paths it happened to run served demo
 * data; the risk is a *future* import quietly giving that process a route to
 * `UsersService` or to the database, at which point the demo binding becomes one
 * refactor away from a leak.
 *
 * Walking the closure is the only check that stays true for code not yet
 * written. Same shape as `process-env-boundary.spec.ts` and
 * `mastra-boundary.spec.ts`: no runtime, no mocks, just the source.
 *
 * It also guards the other stdio hazard, which is quieter: **stdout is the
 * protocol**. Newline-delimited JSON-RPC shares that stream, so one stray
 * `console.log` makes a client's parser fail on a message nobody sent.
 */

const SRC_ROOT = resolve(__dirname, '..', '..', '..');
const ENTRY = join(SRC_ROOT, 'scripts', 'travel-profile-stdio.ts');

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

describe('the travel-profile stdio entry point', () => {
  const closure = importClosure(ENTRY);

  it('imports the demo source and never the real one', () => {
    // The two live in separate files for exactly this assertion.
    // `travel-profile.source.ts` is where `UsersService` is named; keeping it
    // out of the closure is what makes "stdio serves no real user data"
    // structural rather than a branch inside a tool.
    expect(closure).toContain('mcp/travel-profile/travel-profile.demo.ts');
    expect(closure).not.toContain(
      'mcp/travel-profile/travel-profile.source.ts',
    );
  });

  it('has no path to the users module, the database, or NestJS', () => {
    const forbidden = closure.filter(
      (file) =>
        file.startsWith('modules/users/users.') ||
        file.startsWith('database/') ||
        file.startsWith('app.module') ||
        file.startsWith('config/'),
    );

    // `modules/users/dto/` is allowed and is present: the schemas are what the
    // demo document and the resources are built from, and nothing in `dto/`
    // opens a connection. What must stay out is the service, the repositories
    // and everything under `database/`.
    expect(forbidden).toEqual([]);
  });

  it('writes nothing to stdout except through the transport', () => {
    // `console.log` and `console.info` both write to stdout, and Mastra's own
    // `ConsoleLogger.info` is `console.info` — `startStdio()` logs through it
    // *after* the transport is connected. The entry point redirects all three
    // onto `console.error`, so the assertion is that the redirect is present and
    // that no call site slipped in above it.
    const source = stripComments(readFileSync(ENTRY, 'utf8'));

    expect(source).toContain('console.log = console.error');
    expect(source).toContain('console.info = console.error');
    expect(source).toContain('console.debug = console.error');

    // Redirect first, everything else after. A `console.log` before the
    // reassignment would still reach stdout.
    const redirect = source.indexOf('console.log = console.error');
    const firstServerCall = source.indexOf('createTravelProfileServer(');

    expect(redirect).toBeGreaterThan(-1);
    expect(redirect).toBeLessThan(firstServerCall);
  });
});
