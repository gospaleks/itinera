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
 * Every tool the travel-supply surface advertises.
 *
 * One entry in stage 0. It is a tuple from the start for the reason
 * `TRAVEL_PROFILE_TOOL_IDS` was introduced in plan 03 stage 5: the shield's
 * allowlist, the prompt's capability gate and (later) the verifier all need the
 * set, and a set written out by hand in three places is one that will one day
 * disagree with itself in silence.
 */
export const TRAVEL_SUPPLY_TOOL_IDS = [SEARCH_STAYS_TOOL_ID] as const;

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
