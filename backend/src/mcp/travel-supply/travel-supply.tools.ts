import { createTool, type ToolExecutionContext } from '@mastra/core/tools';
import { z } from 'zod';

import { confirmWrite } from '../elicitation';
import { callerFrom } from '../tool-context';
import { toBooking } from './booking-store';
import type { SupplyContext, SupplySource } from './supply-source';
import {
  ActivityOptionCardSchema,
  BookingSchema,
  CheckAvailabilityInputSchema,
  ReserveOptionInputSchema,
  ReserveOptionWithTripInputSchema,
  SearchActivitiesInputSchema,
  SearchStaysInputSchema,
  StaySelectionResumeSchema,
  StaySelectionSuspendSchema,
  StayOptionCardSchema,
  toActivityCard,
  toStayCard,
} from './supply.schemas';
import type {
  ActivityOptionCard,
  CheckAvailabilityInput,
  ReserveOptionInput,
  ReserveOptionWithTripInput,
  SearchActivitiesInput,
  SearchStaysInput,
  StayOptionCard,
  StaySelectionResume,
  StaySelectionSuspend,
} from './supply.schemas';
import {
  CHECK_AVAILABILITY_TOOL_ID,
  CREATE_BOOKING_TOOL_ID,
  HOLD_OPTION_TOOL_ID,
  HOLD_TTL_MINUTES,
  MAX_ACTIVITY_OPTIONS,
  MAX_STAY_OPTIONS,
  SEARCH_ACTIVITIES_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
  type SelectionMode,
} from './travel-supply.constants';

/**
 * The travel-supply tools: two searches, a re-check, a hold and a booking.
 *
 * Written once and bound to a `SupplySource` by the caller, exactly as the
 * profile and trip tools are bound to theirs. What differs here is a **second**
 * parameter, and it is the honest way to ship one tool that means the same thing
 * on two transports that cannot both pause:
 *
 * - `selection: 'suspend'` — the agent's binding. `search_stays` calls
 *   `context.agent.suspend(...)`, Mastra emits `tool-call-suspended`, persists a
 *   run snapshot, and the turn waits until `resumeStream` continues it with the
 *   traveller's choice.
 * - `selection: 'return'` — the MCP binding. The options come back as an
 *   ordinary tool result, because `tools/call` is one request and one response
 *   and there is no channel on which a suspension could reach a remote client
 *   (plan 05 decision 4.4, on the same evidence as ADR-0003 finding 2).
 *
 * The other four tools are the same on both bindings; only the search pauses,
 * and only on one of them.
 *
 * **No tool here throws**, for the reason on `trip.tools.ts`: it runs inside a
 * reply that has already begun streaming, where `AllExceptionsFilter` returns
 * early on `headersSent` (CLAUDE.md §4.5.17), so an escaping exception truncates
 * the traveller's answer and can never become an error envelope. Every failure
 * is `ok: false` with a `reason` the agent can say out loud.
 *
 * **The two searches declare no `outputSchema`, which is a choice rather than a
 * workaround.** Mastra issue #10439 — output validation failing when a tool
 * suspends — is fixed in 1.57.0, but conditionally:
 * `skiptOutputValidation = !!(typeof output === "undefined" && suspendData)`
 * (`@mastra/core/dist/tool-qGw4ZhYO.js:671-679`), so the bypass holds only while
 * the tool returns `undefined` after suspending. Declaring a schema would make
 * that invariant load-bearing at a distance — a later edit that returned a
 * partial object on the suspend path would fail validation rather than fail
 * visibly. The shapes are validated inside `execute` instead, where the failure
 * is local. The three tools that cannot suspend do declare one; the rule and its
 * consequence over MCP are on {@link AvailabilityOutputSchema}.
 */

/** `search_stays`'s own result shape. Not declared as `outputSchema` — see above. */
const SearchStaysOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  /** Populated on the `return` binding, and on a resume with the chosen option. */
  options: z.array(StayOptionCardSchema),
  /** The one the traveller picked, once they have. */
  selected: StayOptionCardSchema.nullable(),
});

export type SearchStaysOutput = z.infer<typeof SearchStaysOutputSchema>;

const failure = (reason: string): SearchStaysOutput => ({
  ok: false,
  reason,
  options: [],
  selected: null,
});

/**
 * What the four non-suspending tools answer with.
 *
 * **These three declare an `outputSchema` and the two searches do not**, and the
 * rule behind that is worth stating once: *a tool that may suspend declares no
 * `outputSchema`.* Mastra skips output validation for a suspending tool only
 * while it returns `undefined` (see the note at the top of this file), so a
 * schema on such a tool makes an invariant load-bearing at a distance.
 * `search_activities` is included in "may suspend" even though it does not yet:
 * making it multi-select is plan 05 stage 3's named cut-first item, and adding a
 * schema now would have to be undone then.
 *
 * There is a second, immediate consequence over MCP, read out of the bundle
 * rather than guessed: `tools/call` produces `structuredContent` **only** for a
 * tool with an `outputSchema` (`@mastra/mcp/dist/index.js:35267-35297`), and
 * falls back to `JSON.stringify(result)` in a text block otherwise. So these
 * four answer a third-party client with a typed document while the searches
 * answer with text that happens to be JSON — which is what
 * `verify:supply-server` has to read them as.
 */
const AvailabilityOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  option: StayOptionCardSchema.nullable(),
});

export type CheckAvailabilityOutput = z.infer<typeof AvailabilityOutputSchema>;

const ReservationOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  booking: BookingSchema.nullable(),
});

export type ReserveOptionOutput = z.infer<typeof ReservationOutputSchema>;

const SearchActivitiesOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  options: z.array(ActivityOptionCardSchema),
});

export type SearchActivitiesOutput = z.infer<
  typeof SearchActivitiesOutputSchema
>;

const NOTHING_FOUND =
  'No places were found for those dates. Suggest different dates, a longer ' +
  'stay, or a nearby town.';

const NO_ACTIVITIES =
  'Nothing was found there for that day. Suggest another day, or drop one of ' +
  'the filters.';

const LOOKUP_FAILED =
  'The accommodation catalogue could not be reached just now.';

const GONE =
  'That option is no longer available. Offer the remaining ones or search again.';

const UNKNOWN_OPTION =
  'That option id is not one from a search in this conversation. Search again ' +
  'and use an id from the results.';

/**
 * Deliberately does not name a cause.
 *
 * The source collapses three situations into one `null` — an id that names
 * nothing, an option that is not `available`, and a binding with no booking
 * store at all — and the tool cannot tell them apart without a second lookup.
 * So the sentence says what is true (nothing was reserved) and what to do next,
 * rather than guessing between "sold out" and "that id is wrong". An agent given
 * a confident wrong cause repeats it to the traveller verbatim.
 */
const NOT_RESERVED =
  'Nothing was reserved: that option is not available for those dates. Check ' +
  'it with check_availability, or offer another. Do not tell the traveller it ' +
  'was reserved.';

const DECLINED = 'The traveller declined, so nothing was reserved.';

/**
 * Named precisely, unlike {@link NOT_RESERVED}, because here the cause *is*
 * known.
 *
 * The whole reason the tool checks the trip itself rather than leaving it to the
 * store: a `null` from the store would collapse this into "that option is not
 * available", and the agent would tell the traveller their room was gone when in
 * fact their trip id was wrong. Nothing is reserved either way — the difference
 * is whether the sentence the agent says is true.
 */
const UNKNOWN_TRIP =
  'Nothing was reserved: that trip id is not one of the traveller’s saved ' +
  'trips. Check list_past_trips, or reserve without a trip.';

/**
 * The context a source call is made with.
 *
 * Built here rather than injected, because the two fields that vary — the clock
 * and the currency — are properties of *this call*, and a source built once at
 * boot cannot know either. `credentials` stays undefined until a real provider
 * needs it.
 */
function supplyContextFor(clock: () => Date, currency: string): SupplyContext {
  return { now: clock(), currency };
}

/** One option as a line the model can read without parsing anything. */
function describeOption(option: StayOptionCard): string {
  const flag = option.note ? ` — ${option.note}` : '';

  return (
    `${option.id}: ${option.name} (${option.kind}, ${option.neighbourhood}), ` +
    `${option.pricePerNight} ${option.currency}/night, ` +
    `${option.total} total, rated ${option.rating}${flag}`
  );
}

/**
 * How a `tripId` is proved to belong to the caller, on the binding that can.
 *
 * **Its presence does two things at once, and that is why it is one option
 * rather than two.** Supply it and `create_booking`'s input schema gains
 * `tripId` *and* the tool checks ownership before writing; leave it out — the
 * MCP binding — and the field is not in the schema, so the question cannot be
 * asked. The capability and the ability to honour it arrive together, which is
 * the only shape that cannot drift into accepting an input it ignores.
 *
 * The check happens **twice** on the agent path and the two do different jobs.
 * This one exists so the tool can give the agent a precise reason to say out
 * loud — "that is not one of your trips" rather than the deliberately vague
 * `NOT_RESERVED`. `BookingsService` re-checks because it is the thing that
 * writes the row, and a service whose guarantee lived in its caller would not be
 * a guarantee. Same shape as `SuspendedRunsService`'s `requireOwned` plus the
 * `resourceId` filter.
 */
export interface TripLinkVerifier {
  verify(userId: string, tripId: string): Promise<boolean>;
}

export interface TravelSupplyToolOptions {
  selection: SelectionMode;
  /**
   * Enables the trip link on `create_booking`. Absent on the MCP binding.
   *
   * See {@link TripLinkVerifier} — absence is not a degraded mode, it is the
   * honest one for a transport with no caller.
   */
  tripLink?: TripLinkVerifier;
  /**
   * The clock the simulation compares dates against.
   *
   * A parameter rather than `new Date()` for the reason on `SupplyContext.now`:
   * a seeded catalogue whose specs depend on today's date is not deterministic,
   * and a demo that cannot be frozen cannot be rehearsed.
   */
  clock?: () => Date;
  /** ISO 4217 the catalogue quotes in. Not a conversion — see `SupplyContext`. */
  currency?: string;
}

export function createTravelSupplyTools(
  source: SupplySource,
  {
    selection,
    tripLink,
    clock = () => new Date(),
    currency = 'EUR',
  }: TravelSupplyToolOptions,
) {
  return {
    [SEARCH_STAYS_TOOL_ID]: createTool({
      id: SEARCH_STAYS_TOOL_ID,
      description:
        'Search places to stay for a destination and a set of dates. Returns a ' +
        'small set of options with prices, neighbourhoods and ratings. The ' +
        'traveller picks one — do not choose for them, and do not call this ' +
        'again until they have answered. Availability and prices are simulated.',
      inputSchema: SearchStaysInputSchema,
      suspendSchema: StaySelectionSuspendSchema,
      resumeSchema: StaySelectionResumeSchema,
      // Advertised over MCP, ignored in-process. `readOnlyHint` is honest here
      // in a way it will not be for `create_booking`: a search changes nothing,
      // and `openWorldHint: false` says the catalogue is closed and fully
      // defined — which for a simulation is literally true.
      mcp: {
        annotations: {
          title: 'Search stays',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      /**
       * **Neither parameter is annotated, and that is deliberate.** Mastra
       * infers the execution context from `suspendSchema` and `resumeSchema`,
       * so `context.agent.suspend` arrives typed to the payload and
       * `context.agent.resumeData` to the answer. Annotating `context` as a bare
       * `ToolExecutionContext` widens both to `unknown` and the assignment then
       * fails on the whole function — an error whose message names the context
       * and not the annotation that caused it.
       */
      execute: async (input, context) => {
        // Nested under `agent`, not top-level. The runtime builds the options
        // flat and the `Tool` constructor normalises them before `execute` is
        // reached (`@mastra/core/dist/tool-qGw4ZhYO.js:614-631`); the typed
        // public surface, and Mastra's own built-in tools, use the nested form.
        const agent = context?.agent;

        const supply = supplyContextFor(clock, currency);

        // ── the traveller has answered ────────────────────────────────
        //
        // Re-parsed rather than trusted, even though Mastra has already
        // validated it against `resumeSchema`: this is also the branch a
        // *first* call takes when `resumeData` is absent, so the parse is what
        // distinguishes the two halves rather than a second check of the same
        // thing.
        const resumed = StaySelectionResumeSchema.safeParse(agent?.resumeData);

        if (resumed.success) {
          return resumeWithChoice(resumed.data, input, supply);
        }

        // ── first pass: find the options ─────────────────────────────
        let cards: StayOptionCard[];

        try {
          const found = await source.searchStays(supply, input);

          cards = found.slice(0, MAX_STAY_OPTIONS).map(toStayCard);
        } catch {
          return failure(LOOKUP_FAILED);
        }

        if (cards.length === 0) {
          return failure(NOTHING_FOUND);
        }

        const payload: StaySelectionSuspend = {
          kind: 'stay',
          options: cards,
          query: {
            destination: input.destination,
            checkIn: input.checkIn,
            nights: input.nights,
            guests: input.guests,
          },
          prompt: `Choose where to stay in ${input.destination}.`,
        };

        // ── pause, if this binding and this run can ──────────────────
        //
        // `suspend` is absent on the MCP path by construction and absent again
        // whenever a tool is executed outside an agent run. Both degrade to
        // returning the options, which is what Mastra's own `askUserTool` does
        // in the same situation — an unanswerable pause is worse than a list.
        if (selection === 'suspend' && agent?.suspend) {
          await agent.suspend(payload);

          // **`undefined`, and that is required rather than incidental.**
          // Mastra skips output validation only when a suspending tool returns
          // nothing —
          // `skiptOutputValidation = !!(typeof output === "undefined" && suspendData)`
          // (`@mastra/core/dist/tool-qGw4ZhYO.js:671-679`). Returning anything
          // here, `null` included, re-enables it, which is what makes this
          // return statement load-bearing the moment an `outputSchema` is added.
          return undefined;
        }

        return { ok: true, reason: null, options: cards, selected: null };
      },
      /**
       * `unknown` in, because there is no `outputSchema` for Mastra to infer
       * from — see the note at the top of this file for why there is not.
       * Narrowed with the tool's own schema rather than cast, so a shape this
       * function cannot read degrades to a sentence instead of throwing inside
       * a reply that has already begun streaming.
       */
      toModelOutput: (output: unknown) => {
        // A suspended call produces no output at all; the model is not called
        // again until the run resumes, so there is nothing to describe.
        const parsed = SearchStaysOutputSchema.safeParse(output);

        if (!parsed.success) {
          return { type: 'text' as const, value: 'Waiting for the traveller.' };
        }

        const result = parsed.data;

        if (!result.ok) {
          const reason = result.reason ?? NOTHING_FOUND;

          // **The reason alone is a dead end when there are alternatives.**
          // This function is the entirety of what the model reads from this
          // tool, so options the renderer drops are options the agent cannot
          // offer — and `GONE` explicitly instructs it to offer them. Only the
          // resume path populates this, since a first-pass failure genuinely
          // has nothing to list.
          return {
            type: 'text' as const,
            value:
              result.options.length === 0
                ? reason
                : [reason, ...result.options.map(describeOption)].join('\n'),
          };
        }

        if (result.selected) {
          return {
            type: 'text' as const,
            value: `The traveller chose ${describeOption(result.selected)}`,
          };
        }

        return {
          type: 'text' as const,
          value: [
            'Options, for the traveller to choose between:',
            ...result.options.map(describeOption),
          ].join('\n'),
        };
      },
    }),

    [SEARCH_ACTIVITIES_TOOL_ID]: createTool({
      id: SEARCH_ACTIVITIES_TOOL_ID,
      description:
        'Search things to do in a destination — food, culture, history, ' +
        'nature, nightlife, art, shopping or sport. Filter by the day, by what ' +
        'the traveller is interested in, and by time of day. Returns a ' +
        'shortlist to build a day out of. Prices and opening days are simulated.',
      inputSchema: SearchActivitiesInputSchema,
      // No `outputSchema` — see `AvailabilityOutputSchema` above. Making this
      // one suspend with a multi-select is stage 3's cut-first item, and a
      // schema added now would have to come back off then.
      mcp: {
        annotations: {
          title: 'Search activities',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      execute: async (input: SearchActivitiesInput) => {
        const supply = supplyContextFor(clock, currency);

        let cards: ActivityOptionCard[];

        try {
          const found = await source.searchActivities(supply, input);

          cards = found.slice(0, MAX_ACTIVITY_OPTIONS).map(toActivityCard);
        } catch {
          return activityFailure(LOOKUP_FAILED);
        }

        return cards.length === 0
          ? activityFailure(NO_ACTIVITIES)
          : { ok: true, reason: null, options: cards };
      },
      toModelOutput: (output: unknown) => {
        const parsed = SearchActivitiesOutputSchema.safeParse(output);

        if (!parsed.success || !parsed.data.ok) {
          return {
            type: 'text' as const,
            value: parsed.success
              ? (parsed.data.reason ?? NO_ACTIVITIES)
              : NO_ACTIVITIES,
          };
        }

        return {
          type: 'text' as const,
          value: parsed.data.options.map(describeActivity).join('\n'),
        };
      },
    }),

    [CHECK_AVAILABILITY_TOOL_ID]: createTool({
      id: CHECK_AVAILABILITY_TOOL_ID,
      description:
        'Re-check one option from an earlier search: whether it is still ' +
        'available for those dates and what it costs now. Use it before ' +
        'reserving anything, and when a conversation has been going a while.',
      inputSchema: CheckAvailabilityInputSchema,
      outputSchema: AvailabilityOutputSchema,
      mcp: {
        annotations: {
          title: 'Check availability',
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      execute: async (input: CheckAvailabilityInput) => {
        const supply = supplyContextFor(clock, currency);

        try {
          const option = await source.checkAvailability(supply, input);

          // `null` and a sold-out option are different answers and are reported
          // differently: one means the id names nothing, the other means the
          // traveller's choice has gone. Collapsing them would leave the agent
          // telling somebody their room is sold out because a digit was wrong.
          return option === null
            ? availabilityFailure(UNKNOWN_OPTION)
            : { ok: true, reason: null, option: toStayCard(option) };
        } catch {
          return availabilityFailure(LOOKUP_FAILED);
        }
      },
      toModelOutput: (output: CheckAvailabilityOutput) =>
        output.ok && output.option
          ? {
              type: 'text' as const,
              value: describeOption(output.option),
            }
          : { type: 'text' as const, value: output.reason ?? LOOKUP_FAILED },
    }),

    [HOLD_OPTION_TOOL_ID]: createTool({
      id: HOLD_OPTION_TOOL_ID,
      description:
        `Reserve an option for ${HOLD_TTL_MINUTES} minutes so its price cannot ` +
        'move while the traveller decides. It does not book anything. Use it ' +
        'once they have chosen but are not ready to commit.',
      inputSchema: ReserveOptionInputSchema,
      outputSchema: ReservationOutputSchema,
      mcp: {
        annotations: {
          title: 'Hold an option',
          readOnlyHint: false,
          destructiveHint: false,
          // Two calls make two holds, so this is the one tool on the server
          // where the honest answer is `false`.
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      execute: async (input: ReserveOptionInput, context) =>
        reserve(context, input, 'hold'),
      toModelOutput: (output: ReserveOptionOutput) =>
        describeReservation(output),
    }),

    [CREATE_BOOKING_TOOL_ID]: createTool({
      id: CREATE_BOOKING_TOOL_ID,
      description:
        'Book the option the traveller chose, confirming an existing hold when ' +
        'there is one. The booking is recorded in their account; nothing is ' +
        'reserved with any real supplier. The traveller is shown the details ' +
        'for confirmation before it is written, so propose it once rather than ' +
        'asking first, and do not say it is booked until the tool says so.',
      // The one place the two bindings advertise different inputs. With a
      // verifier the model may file the booking against a saved trip; without
      // one — over MCP, where there is no caller and therefore no trips — the
      // field does not exist. See `ReserveOptionWithTripInputSchema`.
      inputSchema: tripLink
        ? ReserveOptionWithTripInputSchema
        : ReserveOptionInputSchema,
      outputSchema: ReservationOutputSchema,
      /**
       * **Real on the agent path, inert over MCP — declared once, deliberately.**
       *
       * `@mastra/mcp`'s `tools/call` handler validates arguments and calls
       * `execute` (`dist/index.js:35169`, `:35256`); nothing in it reads this
       * field. So the third approval-gated write this project ships is ungated
       * the moment it is reached over the protocol, exactly as
       * `update_preferences` and `save_trip` are (ADR-0003 finding 2, §4.6.39).
       * Declaring it anyway is what makes the finding visible at the line it
       * applies to, and `verify:supply-server` keeps a live demonstration of it.
       *
       * It costs nothing further: the agent's tool set has forced
       * `toolCallConcurrency` to 1 since `update_preferences` shipped, so the
       * first gated tool pays the systemic cost and each one after it is free
       * (§4.6.62).
       */
      requireApproval: true,
      mcp: {
        annotations: {
          title: 'Book an option',
          readOnlyHint: false,
          // The spec's "destructive" covers irreversible commitments, which is
          // what a booking is even when the row it writes could be deleted.
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      execute: async (input: ReserveOptionInput, context) =>
        reserve(context, input, 'book'),
      toModelOutput: (output: ReserveOptionOutput) =>
        describeReservation(output),
    }),
  };

  /** One activity as a line the model can read without parsing anything. */
  function describeActivity(option: ActivityOptionCard): string {
    const price =
      option.price === 0 ? 'free' : `${option.price} ${option.currency}`;

    return (
      `${option.id}: ${option.name} (${option.category}, ${option.neighbourhood}), ` +
      `${price}, ${option.durationMinutes} min, ${option.timeOfDay}, ` +
      `${option.indoor ? 'indoor' : 'outdoor'}, rated ${option.rating}`
    );
  }

  /** A reservation as a sentence, or the reason there is not one. */
  function describeReservation(output: ReserveOptionOutput) {
    if (!output.ok || !output.booking) {
      return {
        type: 'text' as const,
        value: output.reason ?? NOT_RESERVED,
      };
    }

    const booking = output.booking;
    const until =
      booking.status === 'held' && booking.expiresAt
        ? `, held until ${booking.expiresAt}`
        : '';

    return {
      type: 'text' as const,
      value:
        `${booking.status}: ${booking.option.name}, ${booking.nights} nights ` +
        `from ${booking.checkIn} for ${booking.guests}, ` +
        `${booking.total} ${booking.currency} total (booking ${booking.id})${until}`,
    };
  }

  // **Declarations, not `const` arrows, and that is load-bearing here.**
  // Everything below the `return` above is only reachable because function
  // declarations hoist; a `const` in this position is never initialised at all,
  // since the `return` exits before it. The first draft used arrows and every
  // failure path threw `Cannot access 'reservationFailure' before
  // initialization` — which the never-throw invariant then turned into an
  // `isError` result rather than an exception, so it was invisible on the happy
  // path and only showed up on the specs that exercise a failure.
  function availabilityFailure(reason: string): CheckAvailabilityOutput {
    return { ok: false, reason, option: null };
  }

  function activityFailure(reason: string): SearchActivitiesOutput {
    return { ok: false, reason, options: [] };
  }

  function reservationFailure(reason: string): ReserveOptionOutput {
    return { ok: false, reason, booking: null };
  }

  /**
   * The body both write tools share.
   *
   * They differ in one word — which source method they call — and in nothing
   * else: the same identity read, the same elicited confirmation, the same three
   * ways to fail. Two copies of this would be two chances to drop the
   * `confirmWrite` or to reach for `input.userId`, which is exactly why
   * `callerFrom` exists as one function rather than as a line in nine bodies.
   */
  async function reserve(
    context: ToolExecutionContext,
    input: ReserveOptionInput | ReserveOptionWithTripInput,
    action: 'hold' | 'book',
  ): Promise<ReserveOptionOutput> {
    const supply = supplyContextFor(clock, currency);

    const caller = callerFrom(context);
    const tripId = 'tripId' in input ? (input.tripId ?? null) : null;

    // Checked before anything is written and before the traveller is asked, so
    // a wrong trip id costs a sentence rather than a confirmation dialog for a
    // booking that will be filed nowhere. `BookingsService` checks again when it
    // writes — see `TripLinkVerifier` for why both exist.
    if (tripId !== null) {
      const owned =
        tripLink !== undefined &&
        caller !== undefined &&
        (await tripLink.verify(caller, tripId).catch(() => false));

      if (!owned) {
        return reservationFailure(UNKNOWN_TRIP);
      }
    }

    // Asked before anything is written, and only when there is a client that
    // can be asked. On the agent path there is no `context.mcp` at all and this
    // returns `true` immediately — HITL there is `requireApproval`, which has
    // already run by the time `execute` is reached.
    const confirmed = await confirmWrite(
      context,
      action === 'hold'
        ? `Hold this option for ${HOLD_TTL_MINUTES} minutes?`
        : 'Book this option?',
      `${input.optionId}, ${input.nights} nights from ${input.checkIn} for ${input.guests}.`,
      action === 'hold' ? 'Place the hold' : 'Make the booking',
    );

    if (!confirmed) {
      return reservationFailure(DECLINED);
    }

    try {
      const request = {
        optionId: input.optionId,
        checkIn: input.checkIn,
        nights: input.nights,
        guests: input.guests,
        ...(tripId === null ? {} : { tripId }),
      };

      const reservation =
        action === 'hold'
          ? await source.hold(caller, supply, request)
          : await source.book(caller, supply, request);

      // `null` covers three situations the source deliberately does not
      // distinguish — see `NOT_RESERVED` for why the reason does not guess
      // between them.
      return reservation === null
        ? reservationFailure(NOT_RESERVED)
        : { ok: true, reason: null, booking: toBooking(reservation) };
    } catch {
      return reservationFailure(LOOKUP_FAILED);
    }
  }

  /**
   * The second half of a suspended call.
   *
   * Re-checks the option rather than trusting the payload, because a traveller
   * may have taken a minute to decide and the point of a simulation with real
   * dynamics is that an answer can go stale. A gone option is reported as
   * `ok: false` with a reason, never as a throw and never as a silent
   * substitution.
   *
   * **`null` is not the only way an option can be gone, and reading it as
   * though it were is the trap this branch was written into.**
   * `checkAvailability` answers `null` only for an id it cannot resolve; for
   * one it *can*, it returns the option re-quoted — and that includes an option
   * whose `availability` has since become `sold_out` or `minimum_stay`
   * (`simulated-supply-source.ts`, `quoteOption`). So the test is on the
   * availability and not on the presence, or a sold-out room is accepted as the
   * traveller's confirmed choice and handed on to `create_booking`.
   *
   * `over_budget` is deliberately in the same rejected set even though it is a
   * property of the *question* rather than of the option: `checkAvailability`
   * carries no budget and so can never produce it, which makes
   * `!== 'available'` exhaustive without the reader having to know that.
   */
  async function resumeWithChoice(
    choice: StaySelectionResume,
    input: SearchStaysInput,
    supply: SupplyContext,
  ): Promise<SearchStaysOutput> {
    try {
      const option = await source.checkAvailability(supply, {
        optionId: choice.selectedOptionId,
        checkIn: input.checkIn,
        nights: input.nights,
      });

      if (option === null || option.availability !== 'available') {
        return gone(choice.selectedOptionId, input, supply);
      }

      const card = toStayCard(option);

      return { ok: true, reason: null, options: [card], selected: card };
    } catch {
      return failure(LOOKUP_FAILED);
    }
  }

  /**
   * The traveller's choice is not bookable, and what there is instead.
   *
   * A bare reason is a dead end: the prompt tells the agent to "offer the
   * remaining ones", and on a resume it has none to offer. `execute` is
   * re-entered with the **original** input and nothing but `agent.resumeData`
   * — the suspend payload is not handed back — so the alternatives cannot be
   * remembered and have to be found again. Against a seeded in-process
   * catalogue that costs nothing; against a real provider it is one more call,
   * which is the right trade for not stranding the conversation.
   *
   * A failing re-search still reports the choice as gone, because it *is* gone.
   * Losing the alternatives is the lesser half of the answer, and swapping in
   * `LOOKUP_FAILED` here would tell the traveller the catalogue is down when
   * what actually happened is that their room went.
   */
  async function gone(
    chosenId: string,
    input: SearchStaysInput,
    supply: SupplyContext,
  ): Promise<SearchStaysOutput> {
    try {
      const found = await source.searchStays(supply, input);

      return {
        ok: false,
        reason: GONE,
        options: found
          .filter((option) => option.id !== chosenId)
          .slice(0, MAX_STAY_OPTIONS)
          .map(toStayCard),
        selected: null,
      };
    } catch {
      return failure(GONE);
    }
  }
}
