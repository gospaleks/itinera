-- Create trips: the durable home for a generated itinerary.
--
-- Until now a plan existed only as assistant prose inside Mastra's own message
-- table, which made "the database, not the transcript, is the source of truth
-- for itineraries" (docs/plans/03-mcp-integration.md §4.4) a claim with nothing
-- behind it. It also kept two capabilities out of the travel-profile MCP server:
-- `list_past_trips` and the `traveler://trips/{id}` resource, both of which were
-- withheld in stage 2 because a capability with no rows behind it always fails.
--
-- Three shape decisions worth reading before adding a column here:
--
-- 1. **The itinerary is one jsonb document, with no `destination`, `start_date`
--    or `end_date` columns beside it.** All three are inside the document and
--    `GET /trips` derives them with jsonb operators. This is 0002's lesson
--    applied before the mistake rather than after it — a column shadowing a
--    document field is how the next reader stores the destination twice and then
--    has to decide which copy is right. `ItinerarySchema` governs the contents.
--
-- 2. **No PostGIS.** Item coordinates are plain numbers inside the document.
--    Nothing queries by distance, so a `geometry` column would be exactly the
--    second copy point 1 rejects. If a spatial query ever arrives, the column is
--    derived from this document, not stored beside it.
--
-- 3. **`status` is a real enum**, so a value the application forgot to validate
--    is rejected by PostgreSQL rather than by a Zod schema someone can bypass —
--    the same posture as `users_email_lowercase`. `TripStatusSchema` is derived
--    from the same tuple, so the two cannot drift.
--
-- The foreign key cascades, which is what lets the e2e suite's user cleanup
-- remove trips without a statement of its own — unlike Mastra's thread table,
-- which has no foreign key to `users` and needs an explicit delete.
CREATE TYPE "public"."trip_status" AS ENUM('draft', 'planned', 'completed', 'archived');--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" "trip_status" DEFAULT 'draft' NOT NULL,
	"itinerary" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trips_user_created_idx" ON "trips" USING btree ("user_id","created_at");