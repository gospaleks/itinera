/**
 * Every name the travel-supply surface puts on the wire.
 *
 * The same rule as `travel-profile.constants.ts` and `mcp.constants.ts`: none of
 * these is an environment variable, because no deployment could be *right* to
 * change them. A tool id is protocol surface — the model reads it, the stream
 * carries it, `mastra_ai_spans` records it, and the thesis cites it verbatim.
 *
 * They live apart from the tools so that a spec, the agent's prompt builder or
 * the tool-result shield can name one without importing the tool definitions and
 * the Zod schemas behind them.
 */

/**
 * Searches simulated stays for a destination and a set of dates.
 *
 * The id is also the record key it is registered under, because Mastra derives
 * the wire `toolName` from the record key rather than from `tool.id`
 * (CLAUDE.md §4.5.40). Registering it under any other key would give the model,
 * the stream and every span a different name from the one written here.
 *
 * **This is the tool the phase turns on.** On the agent path it *suspends* the
 * run with its options and waits for the traveller to choose; over MCP it
 * returns them, because `tools/call` is one request and one response and there
 * is no channel on which a suspension could reach a remote client (plan 05
 * decision 4.4). One definition, one switch — see `SelectionMode`.
 */
export const SEARCH_STAYS_TOOL_ID = 'search_stays';

/**
 * Searches simulated things to do, filtered by day, interest and time of day.
 *
 * Returns rather than suspends in stage 2, on both bindings. Plan 05 stage 3's
 * named cut-first item is making *this* one suspend with a multi-select; stays
 * carry the selection demonstration either way, which is why the two tools are
 * asymmetric today and why neither declares an `outputSchema` (see
 * `travel-supply.tools.ts`).
 */
export const SEARCH_ACTIVITIES_TOOL_ID = 'search_activities';

/**
 * Re-quotes one option for one set of dates.
 *
 * The tool form of the re-check `search_stays` already performs internally on
 * resume. It exists separately because the two callers are different: the resume
 * path re-checks the option the traveller *picked*, while a model that comes back
 * to a conversation an hour later needs to be able to ask about an option it is
 * merely discussing.
 */
export const CHECK_AVAILABILITY_TOOL_ID = 'check_availability';

/**
 * Reserves an option for {@link HOLD_TTL_MINUTES}, so the traveller can decide
 * without the price moving underneath them.
 *
 * Plan 05 decision 4.7's *cut-first* item for stage 4, built here because the
 * memory store made it nearly free. `idempotentHint: false` is the honest
 * annotation: calling it twice makes two holds.
 */
export const HOLD_OPTION_TOOL_ID = 'hold_option';

/**
 * Turns a held or a fresh option into a booking.
 *
 * **The third approval-gated write this project ships**, after
 * `update_preferences` and `save_trip` — and, like both of them, gated by a flag
 * that `@mastra/mcp`'s `tools/call` handler never reads (ADR-0003 finding 2).
 * The flag is declared anyway, for the reason §4.6.39 records: it makes the
 * finding visible at the line it applies to, and `verify:supply-server` keeps a
 * live demonstration that the MCP path goes through ungated.
 */
export const CREATE_BOOKING_TOOL_ID = 'create_booking';

/**
 * Every tool the travel-supply surface advertises.
 *
 * One entry in stage 0, five since stage 2. It is a tuple from the start for the
 * reason `TRAVEL_PROFILE_TOOL_IDS` was introduced in plan 03 stage 5: the
 * shield's allowlist, the prompt's capability gate and the verifier all need the
 * set, and a set written out by hand in three places is one that will one day
 * disagree with itself in silence. Both of the first two consume it by spreading
 * the tuple, so these four ids joined them with **no edit** at either site.
 */
export const TRAVEL_SUPPLY_TOOL_IDS = [
  SEARCH_STAYS_TOOL_ID,
  SEARCH_ACTIVITIES_TOOL_ID,
  CHECK_AVAILABILITY_TOOL_ID,
  HOLD_OPTION_TOOL_ID,
  CREATE_BOOKING_TOOL_ID,
] as const;

export type TravelSupplyToolId = (typeof TRAVEL_SUPPLY_TOOL_IDS)[number];

/**
 * How many options a search offers.
 *
 * Four, and it is a UI number rather than a data one: the suspend payload is
 * persisted into `mastra_workflow_snapshot` and, live, into the transcript, so
 * every extra option is paid for twice. Four is also what fits a chat bubble
 * without a carousel (plan 05 stage 5 task 2).
 */
export const MAX_STAY_OPTIONS = 4;

/**
 * The kind of pause a supply tool makes when it has options to offer.
 *
 * `suspend` is the agent binding: `execute` returns `suspend(...)`, Mastra
 * emits `tool-call-suspended`, and the run waits in storage until
 * `resumeStream` continues it with the traveller's choice.
 *
 * `return` is the MCP binding: the options come back as an ordinary tool result.
 * Not a degraded copy of the same idea but a different one, and the asymmetry is
 * the point — it is the third instance of this project's transport theme, after
 * ADR-0002 and ADR-0003. A framework HITL primitive exists on the in-process
 * path and is *structurally* absent on the protocol path, exactly as
 * `requireApproval` is unread by `tools/call` (ADR-0003 finding 2).
 */
export type SelectionMode = 'suspend' | 'return';

/**
 * How many activities a search offers.
 *
 * Larger than {@link MAX_STAY_OPTIONS} because the two are bounded by different
 * things. Stays are a *choice*: four is what a person compares and what fits a
 * bubble, and the payload is persisted. Activities are a *shortlist* the model
 * composes a day out of, so a few more is genuinely more useful — and an
 * activity card is roughly half the size of a stay card, carrying no
 * availability, no note and two highlights rather than three.
 */
export const MAX_ACTIVITY_OPTIONS = 6;

/**
 * How long a hold lasts.
 *
 * Fifteen minutes, from plan 05 decision 4.7. Long enough that a traveller can
 * finish a conversation, short enough that the expiry is demonstrable in a
 * defence without waiting — and the expiry is evaluated **on read** rather than
 * by a timer, which is why no scheduler and therefore no `@nestjs/schedule`
 * dependency is needed. A hold that lapses the moment somebody looks at it is
 * indistinguishable from one that lapsed on a timer, for every purpose this
 * demonstration has.
 */
export const HOLD_TTL_MINUTES = 15;

/**
 * How many bookings the `supply://bookings/` resource list enumerates.
 *
 * The twin of `TRIP_LIST_LIMIT`, and bounded for the same reason: `listResources`
 * runs once per *read* as well as once per list (`@mastra/mcp/dist/index.js:35366-35372`),
 * so an unbounded enumeration would be paid on every single resource fetch.
 */
export const BOOKING_LIST_LIMIT = 20;

// ─── the server ────────────────────────────────────────────────────

/**
 * The second custom MCP server this project exposes.
 *
 * Set through `server.setId()` and **never** through `new MCPServer({ id })`,
 * which throws in CommonJS — the finding is recorded in full on
 * `travel-profile.server.ts` and the workaround is identical here. Already
 * slug-shaped, so the slugify that call skips costs nothing.
 */
export const TRAVEL_SUPPLY_SERVER_ID = 'travel-supply';

export const TRAVEL_SUPPLY_SERVER_NAME = 'Itinera travel supply';

/**
 * The **protocol surface's** version, not the application's.
 *
 * Starts at 1.0.0 where `travel-profile` is at 1.1.0: this is a new surface, not
 * a continuation of that one. It moves when what a client can see changes — a
 * tool, a resource, a prompt, a schema — and not when the catalogue behind it is
 * re-rolled.
 */
export const TRAVEL_SUPPLY_SERVER_VERSION = '1.0.0';

/**
 * Every destination the catalogue covers, as one document.
 *
 * Static in the sense that matters — it is always advertised — though its
 * *content* is read from the bound `SupplySource` rather than from a literal, so
 * a real provider binding would serve its own coverage here with no change to
 * the resource.
 */
export const DESTINATIONS_RESOURCE_URI = 'supply://destinations';

/**
 * The shapes and closed vocabularies the supply surface speaks in.
 *
 * The twin of `traveler://preferences/schema`, and it earns its place for the
 * same reason that one does: it is the thing a client genuinely cannot derive
 * from a result. A search answer shows *a* value of `availability`; only this
 * says that there are exactly four, what they are, and therefore which cases a
 * client has to render. Same for the three stay kinds, the eight activity
 * categories and the three times of day.
 *
 * Generated from the Zod schemas rather than written, so it cannot drift from
 * the validators that actually run.
 */
export const CATALOGUE_SCHEMA_RESOURCE_URI = 'supply://catalogue/schema';

/** Everything before the booking id in a booking resource URI. */
export const BOOKING_RESOURCE_URI_PREFIX = 'supply://bookings/';

/**
 * One booking, addressable by id.
 *
 * **The template alone would be unreadable**, and this is the second server on
 * which that has to be said. `resourceTemplates` has its own handler
 * (`ListResourceTemplatesRequestSchema`, `@mastra/mcp/dist/index.js:35409-35416`)
 * that `resources/read` never consults; the read path matches only against what
 * `listResources` last returned. So the server advertises this template *and*
 * enumerates a concrete `supply://bookings/<id>` per booking — the same pair
 * `TRIP_RESOURCE_TEMPLATE` documents, which is exactly the point of building a
 * second server: the finding was not a property of trips.
 */
export const BOOKING_RESOURCE_TEMPLATE = `${BOOKING_RESOURCE_URI_PREFIX}{id}`;

/** The URI a client reads one booking at. */
export function bookingResourceUri(bookingId: string): string {
  return `${BOOKING_RESOURCE_URI_PREFIX}${bookingId}`;
}

/**
 * The booking id in a resource URI, or `null` when the URI names something else.
 *
 * Nothing downstream trusts the result to be a real id: it goes to the store,
 * which answers `null` for a booking that does not exist. The check here is only
 * that the URI has this shape at all.
 */
export function bookingIdFromUri(uri: string): string | null {
  if (!uri.startsWith(BOOKING_RESOURCE_URI_PREFIX)) {
    return null;
  }

  const id = uri.slice(BOOKING_RESOURCE_URI_PREFIX.length);

  return id.length > 0 ? id : null;
}

/**
 * The URIs this server always advertises, whatever the source holds.
 *
 * One today. A tuple rather than a bare constant so `verify:supply-server` can
 * reconcile the advertised list against it both ways, which is what turns a
 * renamed resource into a failed check rather than a silently missing capability.
 */
export const TRAVEL_SUPPLY_RESOURCE_URIS = [
  DESTINATIONS_RESOURCE_URI,
  CATALOGUE_SCHEMA_RESOURCE_URI,
] as const;

export type TravelSupplyResourceUri =
  (typeof TRAVEL_SUPPLY_RESOURCE_URIS)[number];

/**
 * Asks the assistant to search stays and present the choice.
 *
 * The one prompt on this server, and it exists to make the *selection* pattern
 * reachable from a third-party MCP client the way `plan_trip` makes planning
 * reachable — which over MCP means "search and show me the options", since
 * `tools/call` cannot pause (decision 4.4). No `version` field, for the reason
 * `TRAVEL_PROFILE_PROMPTS` records.
 */
export const CHOOSE_STAY_PROMPT = 'choose_stay';

export const TRAVEL_SUPPLY_PROMPTS = [CHOOSE_STAY_PROMPT] as const;

export type TravelSupplyPromptName = (typeof TRAVEL_SUPPLY_PROMPTS)[number];

/**
 * The seed the stdio demo catalogue is generated from.
 *
 * **A constant rather than `config.supply.seed`, and it has to be.** The stdio
 * entry point's import closure is walked by a static spec that forbids anything
 * under `config/`, and `process-env-boundary.spec.ts` forbids reading the raw
 * environment outside that directory — so a subprocess that opens no connection
 * and boots no NestJS container has no legitimate way to reach configuration.
 * The same shape as `DEMO_PROFILE`: the demo path's data is written down, not
 * looked up.
 *
 * It matches `SEED`'s default, so a catalogue browsed in the Inspector is the
 * one a developer sees in chat.
 */
export const DEMO_SUPPLY_SEED = 42;
