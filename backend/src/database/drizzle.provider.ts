import { Logger, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import { loadConfiguration } from '../config';
import * as schema from './schema';

export const DRIZZLE = Symbol('DRIZZLE');
export const DATABASE_POOL = Symbol('DATABASE_POOL');

/** The Drizzle client, typed against every table in the schema. */
export type DrizzleDatabase = NodePgDatabase<typeof schema>;

/** The client handed to the callback of `db.transaction(...)`. */
export type DrizzleTransaction = Parameters<
  Parameters<DrizzleDatabase['transaction']>[0]
>[0];

/**
 * Whatever a query can run on: the pooled client, or a transaction.
 *
 * Repository methods take one of these as an optional trailing parameter and
 * default to the injected client, so a caller that already holds a transaction
 * can compose several repositories into one atomic unit. Redeeming a single-use
 * token and performing the action it authorises must commit or roll back
 * together (docs/03-backend-conventions.md §6), and that spans two repositories.
 */
export type DrizzleExecutor = DrizzleDatabase | DrizzleTransaction;

export const databasePoolProvider: Provider = {
  provide: DATABASE_POOL,
  // ConfigService is injected to force ordering, not for its value: it cannot
  // exist until ConfigModule has merged .env into process.env.
  inject: [ConfigService],
  useFactory: (): Pool => {
    // main.ts installs pino as the application logger, so this routes there.
    const logger = new Logger('DatabasePool');
    const config = loadConfiguration();

    // Under NODE_ENV=test the suite truncates tables, so it must reach the
    // separate test database and never the development one. env.schema.ts
    // requires DATABASE_URL_TEST in that case; this guard is what makes the
    // requirement visible to the type system too.
    const url = config.app.isTest
      ? config.database.testUrl
      : config.database.url;

    if (!url) {
      throw new Error(
        'DATABASE_URL_TEST must be set when NODE_ENV=test — refusing to fall ' +
          'back to the development database.',
      );
    }

    const pool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      // Bounded so a stopped database fails the readiness probe promptly
      // instead of leaving it hanging.
      connectionTimeoutMillis: 5_000,
    });

    // Required, not optional. node-postgres emits 'error' on *idle* clients
    // when the connection drops — a database restart, a network partition, a
    // failover. Node treats an 'error' event with no listener as unhandled and
    // terminates the process, so without this the API dies the moment the
    // database blinks, instead of staying up and reporting the outage through
    // the readiness probe. Verified: `docker compose stop db` killed the
    // process before this listener existed.
    pool.on('error', (error: Error) => {
      logger.error(`database.pool.error: ${error.message}`, error.stack);
    });

    return pool;
  },
};

export const drizzleProvider: Provider = {
  provide: DRIZZLE,
  inject: [DATABASE_POOL],
  useFactory: (pool: Pool): DrizzleDatabase => drizzle(pool, { schema }),
};
