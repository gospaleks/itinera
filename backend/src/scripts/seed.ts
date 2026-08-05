import { NestFactory } from '@nestjs/core';
import { eq } from 'drizzle-orm';

import { loadConfiguration } from '../config';
import { DRIZZLE, schema, type DrizzleDatabase } from '../database';
import { AppModule } from '../app.module';
import { PasswordService } from '../modules/auth/password.service';
import { UsersService } from '../modules/users';

const { users } = schema;

/**
 * The two accounts every development session and every demo starts from.
 *
 * One verified, one not, because the only thing the frontend branches on in
 * phase 1 is `emailVerified` — the soft banner. Reproducing that state by
 * registering and then clicking through a Mailpit link takes a minute and has to
 * be repeated after every `docker compose down -v`.
 *
 * The password is the same for both and is written here in the clear on purpose:
 * these accounts exist only in a local database, the script refuses to run
 * against production, and a seed whose credentials are a secret is a seed nobody
 * can use. It satisfies the 12-character minimum without being memorable enough
 * to be typed into anything real by accident.
 */
const SEED_PASSWORD = 'itinera-dev-password';

const SEED_USERS = [
  {
    email: 'verified@itinera.test',
    displayName: 'Verified Voyager',
    emailVerified: true,
  },
  {
    email: 'unverified@itinera.test',
    displayName: 'Unverified Wanderer',
    emailVerified: false,
  },
] as const;

/**
 * Seeds development data.
 *
 *   npm run db:seed
 *
 * Idempotent: an account that already exists is left exactly as it is rather
 * than reset. Re-running must not silently revoke the sessions or undo the
 * profile edits of whoever was mid-demo — and `.test` is a reserved TLD, so
 * these addresses can never collide with a real inbox (RFC 2606).
 */
async function seed(): Promise<void> {
  const config = loadConfiguration();

  if (config.app.isProduction) {
    throw new Error('Refusing to seed with NODE_ENV=production.');
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });

  try {
    const usersService = app.get(UsersService);
    const passwords = app.get(PasswordService);
    const db = app.get<DrizzleDatabase>(DRIZZLE);

    // Hashed once and shared. argon2 is deliberately slow, and there is no
    // security value in two accounts nobody attacks having distinct hashes.
    const passwordHash = await passwords.hash(SEED_PASSWORD);

    for (const seedUser of SEED_USERS) {
      const existing = await usersService.findByEmail(seedUser.email);

      if (existing) {
        process.stdout.write(`exists  ${seedUser.email}\n`);
        continue;
      }

      const created = await usersService.createWithProfile({
        email: seedUser.email,
        passwordHash,
        displayName: seedUser.displayName,
      });

      if (seedUser.emailVerified) {
        // Written directly rather than through `markEmailVerified`, which logs a
        // domain event — nothing happened to this account that a log reader
        // should have to interpret.
        await db
          .update(users)
          .set({ emailVerified: true })
          .where(eq(users.id, created.id));
      }

      process.stdout.write(
        `created ${seedUser.email}  (${seedUser.emailVerified ? 'verified' : 'unverified'})\n`,
      );
    }

    process.stdout.write(`\nPassword for both: ${SEED_PASSWORD}\n`);
  } finally {
    await app.close();
  }
}

seed().catch((error: unknown) => {
  process.stderr.write(`Seed failed: ${String(error)}\n`);
  process.exitCode = 1;
});
