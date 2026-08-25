-- Create bookings: the durable record of what the agent reserved.
--
-- The third approval-gated write this project ships, and the second with a table
-- of its own. Nothing creates a row here over REST — `create_booking` suspends
-- the run for a human and only an approved call writes, exactly as `save_trip`
-- is the single path a trip takes into existence (CLAUDE.md §4.8.70). There is
-- no POST /bookings, and that absence is the reason the gate means anything.
--
-- Four shape decisions worth reading before adding a column here:
--
-- 1. **`option_snapshot` is the whole option document, and it is the point
--    rather than a convenience.** The catalogue is seeded and reproducible, so
--    it can be re-rolled under a different SEED or replaced by a real provider
--    outright — plan 05 decision 4.1 is that the supply must be *reversible*. A
--    booking storing only `option_id` would become unreadable the moment the
--    catalogue moved. `option_id` is kept beside it anyway, because that is what
--    the active-hold lookup matches on: an index key, not a second copy.
--
-- 2. **No `option_name`, `destination` or `price_per_night` columns.** They are
--    inside the snapshot. This is 0002_drop_home_city's lesson applied before
--    the mistake rather than after it, and it is now a convention
--    (docs/03-backend-conventions.md §6).
--
-- 3. **`expires_at` is a timestamp, not a timer.** Nothing sweeps this table. A
--    hold lapses the moment somebody reads it, evaluated against a caller-passed
--    clock inside SELECT … FOR UPDATE (plan 05 decision 4.7). PostgreSQL has no
--    row TTL, a sweeper would need a scheduler dependency with no other consumer
--    (hard rule 1) plus multi-instance locking this deployment will never need,
--    and a hold that lapses when observed is indistinguishable from one that
--    lapsed on a timer for every purpose this demonstration has.
--
-- 4. **`status` is a real enum**, so a value the application forgot to validate
--    is rejected by PostgreSQL rather than by a Zod schema someone can bypass —
--    the same posture as `users_email_lowercase` and `trip_status`.
--    `BOOKING_STATUSES` is the tuple both this enum and the supply surface's
--    Zod schema derive from. `cancelled` appears here for the first time: the
--    supply types have carried three statuses since stage 2 and withheld the
--    fourth deliberately, because an enum member with no writer is speculative
--    structure. DELETE /bookings/{id} is that writer and arrives with it.
--
-- There is deliberately **no `kind` column**. Plan 05 stage 4's DDL has
-- `kind enum(stay|activity)`, but a reservation carries a StayOption and the
-- simulated source prices one through `quoteOption` — activities are not
-- bookable and nothing in this phase makes them so. A one-value enum fails
-- exactly the test that kept `cancelled` out until today.
--
-- The two foreign keys differ on purpose. `user_id` cascades, so the e2e suite's
-- user cleanup removes bookings without a statement of its own. `trip_id` is
-- SET NULL, because a booking outlives the plan it was made for: deleting the
-- itinerary you were going to follow does not un-book the room.
CREATE TYPE "public"."booking_status" AS ENUM('held', 'confirmed', 'expired', 'cancelled');--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"trip_id" uuid,
	"option_id" text NOT NULL,
	"option_snapshot" jsonb NOT NULL,
	"check_in" date NOT NULL,
	"nights" integer NOT NULL,
	"guests" integer NOT NULL,
	"total_amount" integer NOT NULL,
	"currency" text NOT NULL,
	"status" "booking_status" NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_user_created_idx" ON "bookings" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "bookings_user_option_idx" ON "bookings" USING btree ("user_id","option_id");