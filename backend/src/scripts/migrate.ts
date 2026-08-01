import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

import { loadConfiguration } from '../config';

/**
 * Applies pending migrations.
 *
 * Written as a script rather than delegating to `drizzle-kit migrate` for two
 * reasons: it can target the test database from a plain npm script without
 * `cross-env`, and it runs from `dist/` alone, so the production image needs no
 * devDependencies. `drizzle-kit` is still what *generates* migrations.
 *
 *   node dist/scripts/migrate.js           → DATABASE_URL
 *   node dist/scripts/migrate.js --test    → DATABASE_URL_TEST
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

  try {
    await migrate(drizzle(pool), { migrationsFolder });
    process.stdout.write(
      `Migrations applied to the ${useTestDatabase ? 'test' : 'development'} database.\n`,
    );
  } finally {
    await pool.end();
  }
}

runMigrations().catch((error: unknown) => {
  process.stderr.write(`Migration failed: ${String(error)}\n`);
  process.exitCode = 1;
});
