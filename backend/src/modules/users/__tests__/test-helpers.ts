import { Test, type TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { LoggerModule } from 'nestjs-pino';

import { AppConfigModule, loadConfiguration } from '../../../config';
import { buildLoggerOptions } from '../../../config/logger.config';
import { DRIZZLE, DatabaseModule, schema } from '../../../database';
import type { DrizzleDatabase } from '../../../database';
import { UsersModule } from '../users.module';

const { users } = schema;

/**
 * A running `UsersModule` wired to the real test database.
 *
 * Not mocked, for the same reason the auth specs are not
 * (docs/03-backend-conventions.md §10): the transaction in `createWithProfile`
 * and the rollback on a duplicate email are properties of PostgreSQL, and a fake
 * repository would only assert that the fake behaves as written.
 */
export interface UsersTestContext {
  module: TestingModule;
  db: DrizzleDatabase;
  /** A unique, lower-case address — `users_email_lowercase` is a CHECK constraint. */
  uniqueEmail(): string;
  /** Registers a user for deletion in `close()`. */
  track(userId: string): void;
  close(): Promise<void>;
}

let sequence = 0;

export async function createUsersTestContext(): Promise<UsersTestContext> {
  const module = await Test.createTestingModule({
    imports: [
      AppConfigModule,
      LoggerModule.forRoot(buildLoggerOptions(loadConfiguration())),
      DatabaseModule,
      UsersModule,
    ],
  }).compile();

  await module.init();

  const db = module.get<DrizzleDatabase>(DRIZZLE);
  const created: string[] = [];

  return {
    module,
    db,

    uniqueEmail() {
      sequence += 1;
      return `users-spec-${process.pid}-${sequence}-${Date.now()}@example.test`;
    },

    track(userId: string) {
      created.push(userId);
    },

    async close() {
      // Deleting the users is enough: the profile and both token tables
      // reference them with `on delete cascade`. Targeted deletes rather than
      // TRUNCATE, so a spec run cannot take out rows it did not create.
      for (const id of created) {
        await db.delete(users).where(eq(users.id, id));
      }

      await module.close();
    },
  };
}
