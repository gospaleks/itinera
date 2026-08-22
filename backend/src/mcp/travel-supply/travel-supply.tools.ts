import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import type { SupplyContext, SupplySource } from './supply-source';
import {
  SearchStaysInputSchema,
  StaySelectionResumeSchema,
  StaySelectionSuspendSchema,
  StayOptionCardSchema,
  toStayCard,
} from './supply.schemas';
import type {
  SearchStaysInput,
  StayOptionCard,
  StaySelectionResume,
  StaySelectionSuspend,
} from './supply.schemas';
import {
  MAX_STAY_OPTIONS,
  SEARCH_STAYS_TOOL_ID,
  type SelectionMode,
} from './travel-supply.constants';

/**
 * The travel-supply tools.
 *
 * Written once and bound to a `SupplySource` by the caller, exactly as the
 * profile and trip tools are bound to theirs. What differs here is a **second**
 * parameter, and it is the honest way to ship one tool that means the same thing
 * on two transports that cannot both pause:
 *
 * - `selection: 'suspend'` — the agent's binding. `execute` calls
 *   `context.agent.suspend(...)`, Mastra emits `tool-call-suspended`, persists a
 *   run snapshot, and the turn waits until `resumeStream` continues it with the
 *   traveller's choice.
 * - `selection: 'return'` — the MCP binding. The options come back as an
 *   ordinary tool result, because `tools/call` is one request and one response
 *   and there is no channel on which a suspension could reach a remote client
 *   (plan 05 decision 4.4, on the same evidence as ADR-0003 finding 2).
 *
 * **This tool never throws**, for the reason on `trip.tools.ts`: it runs inside a
 * reply that has already begun streaming, where `AllExceptionsFilter` returns
 * early on `headersSent` (CLAUDE.md §4.5.17), so an escaping exception truncates
 * the traveller's answer and can never become an error envelope.
 *
 * **And it declares no `outputSchema`, which is now a choice rather than a
 * workaround.** Mastra issue #10439 — output validation failing when a tool
 * suspends — is fixed in 1.57.0, but conditionally:
 * `skiptOutputValidation = !!(typeof output === "undefined" && suspendData)`
 * (`@mastra/core/dist/tool-qGw4ZhYO.js:671-679`), so the bypass holds only while
 * the tool returns `undefined` after suspending. Declaring a schema would make
 * that invariant load-bearing at a distance — a later edit that returned a
 * partial object on the suspend path would fail validation rather than fail
 * visibly. The shapes are validated inside `execute` instead, where the failure
 * is local.
 */

/** The tool's own result shape. Not declared as `outputSchema` — see above. */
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

const NOTHING_FOUND =
  'No places were found for those dates. Suggest different dates, a longer ' +
  'stay, or a nearby town.';

const LOOKUP_FAILED =
  'The accommodation catalogue could not be reached just now.';

const GONE =
  'That option is no longer available. Offer the remaining ones or search again.';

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

export interface TravelSupplyToolOptions {
  selection: SelectionMode;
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
          return {
            type: 'text' as const,
            value: result.reason ?? NOTHING_FOUND,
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
  };

  /**
   * The second half of a suspended call.
   *
   * Re-checks the option rather than trusting the payload, because a traveller
   * may have taken a minute to decide and the point of a simulation with real
   * dynamics is that an answer can go stale. A gone option is reported as
   * `ok: false` with a reason, never as a throw and never as a silent
   * substitution.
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

      if (!option) {
        return failure(GONE);
      }

      const card = toStayCard(option);

      return { ok: true, reason: null, options: [card], selected: card };
    } catch {
      return failure(LOOKUP_FAILED);
    }
  }
}
