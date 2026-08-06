import { PostgresStore } from '@mastra/pg';

import type { AppConfiguration } from '../../config';

/**
 * Builds the storage Mastra persists into: threads, messages, and traces, all
 * in the same PostgreSQL instance the application already runs on.
 *
 * Boundary rule (docs/plans/02-agent-core.md §4.1): Mastra owns every table
 * prefixed `mastra_` and creates them itself on first init; Drizzle migrations
 * must never reference them. They live in the default `public` schema next to
 * the application tables deliberately — the prefix is the boundary, and one
 * schema keeps `db:studio` and ad-hoc inspection simple.
 *
 * The store opens its own pool rather than sharing `DATABASE_POOL`: Mastra
 * runs DDL on first init and manages its pool's lifecycle, and tying that to
 * the Drizzle pool would couple two shutdown paths for the price of a few
 * extra connections.
 */
export function createMastraStorage(config: AppConfiguration): PostgresStore {
  // Same selection rule as drizzle.provider.ts: under NODE_ENV=test the suite
  // must reach itinera_test and never the development database.
  const connectionString = config.app.isTest
    ? config.database.testUrl
    : config.database.url;

  if (!connectionString) {
    throw new Error(
      'DATABASE_URL_TEST must be set when NODE_ENV=test — refusing to fall ' +
        'back to the development database.',
    );
  }

  return new PostgresStore({
    id: 'itinera',
    connectionString,
  });
}
