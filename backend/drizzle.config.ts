import { defineConfig } from 'drizzle-kit';

// drizzle-kit runs this file on its own, outside the NestJS process, so
// ConfigModule has not loaded anything. `process.loadEnvFile` is built into
// Node 24 — `dotenv` is only a transitive dependency here and relying on one
// that nothing declares is how a working setup breaks on someone else's clone.
process.loadEnvFile();

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './src/database/migrations',
  dbCredentials: { url: databaseUrl },
  // Print the SQL and ask before doing anything destructive. Migrations are
  // reviewed by hand before they are committed (conventions §6).
  verbose: true,
  strict: true,
});
