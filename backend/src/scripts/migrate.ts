import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

import { createMastraStorage } from '../agent/config/storage.config';
import { loadConfiguration } from '../config';

/**
 * Applies pending migrations, then creates Mastra's own tables.
 *
 * Written as a script rather than delegating to `drizzle-kit migrate` for two
 * reasons: it can target the test database from a plain npm script without
 * `cross-env`, and it runs from `dist/` alone, so the production image needs no
 * devDependencies. `drizzle-kit` is still what *generates* migrations.
 *
 *   node dist/scripts/migrate.js           → DATABASE_URL
 *   node dist/scripts/migrate.js --test    → DATABASE_URL_TEST
 *
 * The two halves stay separate: Drizzle owns the application tables, Mastra
 * owns everything prefixed `mastra_` and builds it from its own schema
 * (docs/adr/0002-first-party-agent-http-surface.md). This script does not
 * migrate Mastra, it only asks it to initialise here rather than inside the
 * first request — or, worse, inside the first *test*. Creating ~36 tables took
 * long enough to blow the e2e suite's 30s timeout when it happened lazily.
 */
async function runMigrations(): Promise<void> {
  const useTestDatabase = process.argv.includes('--test');
  const config = loadConfiguration();

  const url = useTestDatabase ? config.database.testUrl : config.database.url;

  if (!url) {
    throw new Error(
      'DATABASE_URL_TEST is not set; refusing to migrate the development ' +
        'database when --test was requested.',
    );
  }

  // The .sql files are copied into dist/ by the `assets` entry in
  // nest-cli.json — `nest build` compiles TypeScript only, and without that the
  // migrator would find an empty folder and report success having done nothing.
  const migrationsFolder = resolve(__dirname, '../database/migrations');

  const pool = new Pool({ connectionString: url });

  const target = useTestDatabase ? 'test' : 'development';

  try {
    await migrate(drizzle(pool), { migrationsFolder });
    process.stdout.write(`Migrations applied to the ${target} database.\n`);
  } finally {
    await pool.end();
  }

  // Idempotent: on every run after the first this is a handful of existence
  // checks. It opens its own pool because Mastra manages that lifecycle, and
  // closes it here so the script can exit.
  const storage = createMastraStorage(url);

  try {
    await storage.init();
    process.stdout.write(`Mastra tables ready in the ${target} database.\n`);
  } finally {
    await storage.close();
  }
}

runMigrations().catch((error: unknown) => {
  process.stderr.write(`Migration failed: ${String(error)}\n`);
  process.exitCode = 1;
});
