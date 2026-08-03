import { Test, type TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { LoggerModule } from 'nestjs-pino';

import { AppConfigModule, loadConfiguration } from '../../../config';
import { buildLoggerOptions } from '../../../config/logger.config';
import { DatabaseModule, DRIZZLE, schema } from '../../../database';
import type { DrizzleDatabase } from '../../../database';
import { AuthModule } from '../auth.module';

const { users } = schema;

/**
 * A running `AuthModule` wired to the real test database.
 *
 * The database is not mocked (docs/03-backend-conventions.md §10): rotation and
 * single-use enforcement are properties of the SQL, so a fake repository would
 * only assert that the fake behaves as written. `jest` sets `NODE_ENV=test`,
 * which is what makes `drizzle.provider.ts` open `DATABASE_URL_TEST` and not the
 * development database.
 */
export interface AuthTestContext {
  module: TestingModule;
  db: DrizzleDatabase;
  /** Creates a user and registers it for deletion in `close()`. */
  createUser(): Promise<{ id: string; email: string }>;
  /** A unique, lower-case address — `users_email_lowercase` is a CHECK constraint. */
  uniqueEmail(): string;
  /** Registers a user created by other means (a service under test) for deletion. */
  track(userId: string): void;
  close(): Promise<void>;
}

let sequence = 0;

export async function createAuthTestContext(): Promise<AuthTestContext> {
  const module = await Test.createTestingModule({
    imports: [
      AppConfigModule,
      // The services inject `PinoLogger`, which only exists once the (global)
      // logger module is registered. The same options as `AppModule` uses, so
      // the level is `silent` under NODE_ENV=test and specs stay quiet.
      LoggerModule.forRoot(buildLoggerOptions(loadConfiguration())),
      DatabaseModule,
      AuthModule,
    ],
  }).compile();

  // Lifecycle hooks do not run on a compiled module until it is initialised,
  // and `PasswordService` computes its dummy hash in one.
  await module.init();

  const db = module.get<DrizzleDatabase>(DRIZZLE);
  const created: string[] = [];

  // Lower-case, because `users_email_lowercase` is a CHECK constraint and not a
  // convention. Unique per call so parallel spec files cannot collide on
  // `users_email_uq`.
  const uniqueEmail = (): string => {
    sequence += 1;
    return `auth-spec-${process.pid}-${sequence}-${Date.now()}@example.test`;
  };

  return {
    module,
    db,
    uniqueEmail,

    track(userId: string) {
      created.push(userId);
    },

    async createUser() {
      const email = uniqueEmail();

      const [row] = await db
        .insert(users)
        .values({ email, displayName: 'Auth Spec User' })
        .returning({ id: users.id, email: users.email });

      if (!row) {
        throw new Error('failed to insert the test user');
      }

      created.push(row.id);
      return row;
    },

    async close() {
      // Deleting the users is enough: every token table references them with
      // `on delete cascade`. Targeted deletes rather than TRUNCATE, so a spec
      // run cannot take out rows it did not create.
      for (const id of created) {
        await db.delete(users).where(eq(users.id, id));
      }

      await module.close();
    },
  };
}
