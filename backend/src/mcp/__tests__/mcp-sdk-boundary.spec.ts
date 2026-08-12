import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The MCP specification revision this project implements, asserted mechanically.
 *
 * **Why a test and not a comment.** CLAUDE.md hard rule 5 fixes the project to
 * MCP revision `2025-11-25` and to `@modelcontextprotocol/sdk` major `1.x`; the
 * `2026-07-28` revision and its SDK are thesis "further work". A rule like that
 * survives exactly as long as nobody runs `npm update`, because the line is not
 * crossed by editing code — it is crossed by a transitive dependency changing
 * under a caret. That is not hypothetical here. It already happened once, and
 * the version boundary is a single minor release:
 *
 * - `@mastra/mcp@1.15.0` depends on `@modelcontextprotocol/sdk@^1.29.0`.
 * - `@mastra/mcp@1.16.0` — the `latest` tag when phase 3 began — dropped that
 *   dependency for `@modelcontextprotocol/{core,client,server,server-legacy,
 *   node}@2.0.0`, the packages that implement the newer revision.
 *
 * So "install the latest" silently moves the thesis onto a specification it
 * claims not to implement, with no compile error and no failing behaviour. This
 * spec is what makes that a red test instead (docs/plans/03-mcp-integration.md
 * stage 0, risk 2).
 *
 * The assertion is against `package-lock.json` rather than `package.json`,
 * because the lockfile is what an install actually produces: a v2 package
 * arriving three levels down as somebody else's dependency is exactly the case
 * a direct-dependency check would miss.
 */

/** The v2 line, published as separate packages rather than as `sdk@2`. */
const V2_SDK_PACKAGES = [
  '@modelcontextprotocol/core',
  '@modelcontextprotocol/client',
  '@modelcontextprotocol/server',
  '@modelcontextprotocol/server-legacy',
  '@modelcontextprotocol/node',
];

interface Lockfile {
  packages: Record<string, { version?: string }>;
}

function readLockfile(): Lockfile {
  return JSON.parse(
    readFileSync(
      join(__dirname, '..', '..', '..', 'package-lock.json'),
      'utf8',
    ),
  ) as Lockfile;
}

describe('MCP SDK boundary', () => {
  const lockfile = readLockfile();
  const installed = Object.keys(lockfile.packages);

  it.each(V2_SDK_PACKAGES)('never installs %s (spec 2026-07-28)', (pkg) => {
    // Suffix match on the node_modules path, so a nested copy counts too:
    // "node_modules/@mastra/mcp/node_modules/@modelcontextprotocol/server".
    const found = installed.filter((path) =>
      path.endsWith(`node_modules/${pkg}`),
    );

    expect(found).toEqual([]);
  });

  it('resolves every @modelcontextprotocol/sdk copy to a 1.x version', () => {
    const copies = installed.filter((path) =>
      path.endsWith('node_modules/@modelcontextprotocol/sdk'),
    );

    // Not merely "none are 2.x": a tree with no SDK at all would pass that, and
    // would mean the dependency had been dropped rather than held.
    expect(copies.length).toBeGreaterThan(0);

    for (const path of copies) {
      expect(lockfile.packages[path]?.version).toMatch(/^1\./);
    }
  });
});
