import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Mastra owns every table prefixed `mastra_` and creates them itself on first
 * init; Drizzle manages the application tables and nothing else
 * (docs/plans/02-agent-core.md §4.1, docs/02-tech-stack.md §3.1). A Drizzle
 * migration touching a `mastra_` table would put one table under two
 * migration systems, which is how schemas diverge silently.
 *
 * Scans generated artefacts (SQL + snapshots) and the schema sources, so the
 * boundary holds whether a violation is hand-written or generated.
 */

const DATABASE_ROOT = join(__dirname, '..');

function listFilesRecursively(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFilesRecursively(full) : [full];
  });
}

describe('Drizzle / Mastra table boundary', () => {
  it.each([
    ['migrations', join(DATABASE_ROOT, 'migrations')],
    ['schema definitions', join(DATABASE_ROOT, 'schema')],
  ])('no %s reference a mastra_ table', (_label, dir) => {
    const offenders = listFilesRecursively(dir).filter((file) =>
      /mastra_/i.test(readFileSync(file, 'utf8')),
    );

    expect(offenders).toEqual([]);
  });
});
