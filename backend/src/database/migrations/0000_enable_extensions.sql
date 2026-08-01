-- Enable the two extensions the application depends on.
--
-- These are enabled by a migration rather than baked into the database image, so
-- the requirement lives in version control and the schema reproduces on any
-- PostgreSQL that has them available. See docs/01-architecture.md §7.
--
-- Hand-written, and it must run before any generated migration. It was created
-- with `drizzle-kit generate --custom`, which also writes the meta/_journal.json
-- entry — a .sql file dropped into this folder without that entry is silently
-- never applied.
--
-- Nothing in phase 1 uses either extension yet. They are enabled now because
-- phase 3 adds a geometry column to travel_profiles and a vector column for
-- semantic recall of past trips, and enabling an extension on a database that
-- already holds data is a change to live infrastructure rather than part of
-- initial setup.

CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector;
