import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

// Deep imports rather than the `modules/trips/dto` barrel, and this is
// load-bearing rather than stylistic: the barrel re-exports `trip.dto.ts`, which
// value-imports the Drizzle schema for `TRIP_STATUSES`. These tool definitions
// are in the stdio entry point's import closure, which
// `__tests__/stdio-entrypoint.spec.ts` walks and requires to be free of the
// database layer, so the barrel would pull `drizzle-orm` into a subprocess that
// opens no connection.
import { CreateTripRequestSchema } from '../../modules/trips/dto/create-trip.dto';
import type { CreateTripRequest } from '../../modules/trips/dto/create-trip.dto';
import type { Itinerary } from '../../modules/trips/dto/itinerary.schema';
import { ItinerarySchema } from '../../modules/trips/dto/itinerary.schema';
import type { TripSummary } from '../../modules/trips/dto/trip.dto';
import { confirmWrite } from '../elicitation';
import { callerFrom } from '../tool-context';
import {
  LIST_PAST_TRIPS_TOOL_ID,
  SAVE_TRIP_TOOL_ID,
  tripResourceUri,
} from './travel-profile.constants';
import type { TravelTripSource } from './travel-profile.types';

/**
 * The travel-profile server's trip tools.
 *
 * Written once and bound to a `TravelTripSource` by the caller, exactly as the
 * profile tools are bound to a `TravelProfileSource`. The agent gets them
 * pointed at `TripsService`; the stdio entry point gets them pointed at an
 * in-memory demo list, in a process with no import path to the database.
 *
 * **Identity is read in one place and is never taken from input.**
 * `list_past_trips` declares an *empty* input schema, so there is no argument
 * through which a model could name somebody else's trips — the same structural
 * move `get_traveler_profile` makes. `save_trip` reuses the closed
 * `CreateTripRequestSchema` that `POST /trips` validates against, which has no
 * `userId` field and rejects unknown keys.
 *
 * **Neither tool throws**, for the reason on `profile.tools.ts`: they run inside
 * a reply that has already begun streaming, where `AllExceptionsFilter` returns
 * early on `headersSent` (CLAUDE.md §4.5.17), so an escaping exception truncates
 * the user's answer and can never become an error envelope.
 */

/** Dense, like every other tool's output on this server. */
const TripSummaryOutputSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  destination: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  dayCount: z.number(),
  /** Where a client can read this trip's full plan. */
  uri: z.string(),
});

const ListTripsOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  trips: z.array(TripSummaryOutputSchema),
});

export type ListPastTripsOutput = z.infer<typeof ListTripsOutputSchema>;

const SaveTripOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  id: z.string().nullable(),
  title: z.string().nullable(),
  uri: z.string().nullable(),
  dayCount: z.number().nullable(),
});

export type SaveTripOutput = z.infer<typeof SaveTripOutputSchema>;

const NO_CALLER =
  'No signed-in traveller could be identified, so there are no saved trips to read.';

const listFailure = (reason: string): ListPastTripsOutput => ({
  ok: false,
  reason,
  trips: [],
});

const saveFailure = (reason: string): SaveTripOutput => ({
  ok: false,
  reason,
  id: null,
  title: null,
  uri: null,
  dayCount: null,
});

/**
 * A summary as the tool reports it.
 *
 * The `uri` is added here rather than stored, because it is a *protocol* fact
 * rather than a trip fact: the same row is `traveler://trips/<id>` to an MCP
 * client and `/api/v1/trips/<id>` over HTTP, and only one of those belongs in
 * a tool result.
 */
function toToolSummary(
  trip: TripSummary,
): z.infer<typeof TripSummaryOutputSchema> {
  return {
    id: trip.id,
    title: trip.title,
    status: trip.status,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    dayCount: trip.dayCount,
    uri: tripResourceUri(trip.id),
  };
}

/** One trip as a line the model can read without parsing anything. */
function describeTrip(trip: z.infer<typeof TripSummaryOutputSchema>): string {
  const where = trip.destination ?? 'destination not recorded';
  const when =
    trip.startDate && trip.endDate
      ? `${trip.startDate} to ${trip.endDate}`
      : (trip.startDate ?? 'no dates');

  return `${trip.title} — ${where}, ${when}, ${trip.dayCount} day(s), ${trip.status}`;
}

/** The proposed plan as a human-readable summary, for the elicited confirm. */
function describeItinerary(title: string, itinerary: Itinerary): string {
  const header = `${title} — ${itinerary.destination}, ${itinerary.days.length} day(s)`;

  const days = itinerary.days.map((day) => {
    const label = day.summary ?? day.date ?? `Day ${day.day}`;

    return `  ${day.day}. ${label} (${day.items.length} item(s))`;
  });

  return [header, ...days].join('\n');
}

export function createTravelTripTools(source: TravelTripSource) {
  return {
    [LIST_PAST_TRIPS_TOOL_ID]: createTool({
      id: LIST_PAST_TRIPS_TOOL_ID,
      description:
        'List the trips the signed-in traveller has saved, newest first, with ' +
        'their destination, dates, length and status. Call it when the user ' +
        'refers to a trip they saved earlier, or asks what plans they have. It ' +
        'returns summaries, not full itineraries.',
      // Empty on purpose, and for the same reason `get_traveler_profile`'s is:
      // there is no argument a caller could supply, so "the model cannot choose
      // whose trips to list" is structural rather than a validation rule
      // (hard rule 4). The list is bounded by `TRIP_LIST_LIMIT` inside the
      // source, which is also not the model's to change.
      inputSchema: z.object({}),
      outputSchema: ListTripsOutputSchema,
      execute: async (_input, context) => {
        try {
          const trips = await source.list(callerFrom(context));

          if (!trips) {
            return listFailure(NO_CALLER);
          }

          return { ok: true, reason: null, trips: trips.map(toToolSummary) };
        } catch {
          return listFailure('The saved trips could not be read just now.');
        }
      },
      toModelOutput: (output: ListPastTripsOutput) => {
        if (!output.ok) {
          return {
            type: 'text' as const,
            value: output.reason ?? NO_CALLER,
          };
        }

        return {
          type: 'text' as const,
          value:
            output.trips.length > 0
              ? output.trips.map(describeTrip).join('\n')
              : 'The traveller has not saved any trips yet.',
        };
      },
    }),

    [SAVE_TRIP_TOOL_ID]: createTool({
      id: SAVE_TRIP_TOOL_ID,
      description:
        'Save an itinerary to the signed-in traveller’s account so they can ' +
        'reopen it later. Send the whole plan: destination, dates, and a day ' +
        'by day list of what to do. Saving does not replace an existing trip — ' +
        'each call stores a new one.',
      inputSchema: CreateTripRequestSchema,
      outputSchema: SaveTripOutputSchema,
      /**
       * The second gated tool on this server, and it cost nothing to add.
       *
       * `effectiveToolSetRequiresSequentialExecution`
       * (`@mastra/core/dist/agent-Dj30gJa3.js:22650`) already returns `true`
       * because `update_preferences` is in the resolved set, so the turn is
       * already running at `toolCallConcurrency` 1 and a second gated tool
       * changes nothing (plan 03 stage 3, departure 7). What remained was a UX
       * question, and a write that produces a durable document the user will
       * later find in a list is exactly the kind worth showing first.
       *
       * **Inert over MCP**, on the same verified evidence as
       * `update_preferences`: `@mastra/mcp`'s `tools/call` handler validates
       * arguments (`dist/index.js:35169`) and calls `execute` (`:35256`) without
       * reading this field. `confirmWrite` below is that path's own, weaker
       * answer, and the stdio server compensates by writing to a demo list.
       */
      requireApproval: true,
      execute: async (input: CreateTripRequest, context) => {
        // Already validated and already normalised by whichever of the three
        // callers got here — Mastra's `Tool.execute` wrapper, `tools/call`, or
        // `executeTool()`. The annotation is here because Mastra widens an input
        // type it cannot infer to `any`, and an `any` flowing into `source.save`
        // is what `no-unsafe-argument` exists to catch.
        const proposed: CreateTripRequest = input;

        // Parsed again only to get the *defaulted* document for the summary and
        // the day count: `ItinerarySchema` fills `startTime`, `place` and the
        // rest with nulls, and reading `.days` off the raw input would be
        // reading a shape one caller has completed and another has not.
        const itinerary = ItinerarySchema.parse(proposed.itinerary);

        const confirmed = await confirmWrite(
          context,
          'Save this trip to the traveller’s account?',
          describeItinerary(proposed.title, itinerary),
        );

        if (!confirmed) {
          return saveFailure(
            'The traveller did not confirm the trip, so nothing was saved.',
          );
        }

        try {
          const saved = await source.save(callerFrom(context), proposed);

          if (!saved) {
            return saveFailure(
              'No signed-in traveller could be identified, so nothing was saved.',
            );
          }

          return {
            ok: true,
            reason: null,
            id: saved.id,
            title: saved.title,
            uri: tripResourceUri(saved.id),
            dayCount: saved.itinerary.days.length,
          };
        } catch {
          // Same reason as the profile tools' catches, with more at stake: the
          // traveller must be told the trip was not saved rather than left to
          // infer it from a reply that stopped mid-sentence.
          return saveFailure('The trip could not be saved just now.');
        }
      },
      toModelOutput: (output: SaveTripOutput) => ({
        type: 'text' as const,
        value: output.ok
          ? `Saved "${output.title}" (${output.dayCount} day(s)).`
          : (output.reason ?? 'Nothing was saved.'),
      }),
    }),
  };
}
