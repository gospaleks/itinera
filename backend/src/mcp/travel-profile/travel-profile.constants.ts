/**
 * Every name this project's own MCP server puts on the wire.
 *
 * The same rule as `mcp.constants.ts`: none of these is an environment variable,
 * because no deployment could be *right* to change them. A tool id, a resource
 * URI and a prompt name are protocol surface — a client that learned them
 * yesterday must find them today — and the thesis cites them verbatim.
 *
 * They live apart from the server, the tools and the resources so that a spec,
 * the agent, or the stdio entry point can name one without importing `MCPServer`
 * and its transports. That is the same reason `agent/tools/mcp-tools.ts`
 * deep-imports `../../mcp/mcp.constants` rather than the barrel.
 */

/**
 * The server's stable identifier.
 *
 * Distinct from `TRAVEL_PROFILE_SERVER_NAME` because MCP separates the two:
 * `name` is shown to a human choosing a server, `id` is what code matches on.
 * Mastra will only generate a UUID when `id` is omitted, so setting it keeps the
 * identifier the same across restarts — which matters the moment an Inspector
 * session or a client configuration refers to it.
 */
export const TRAVEL_PROFILE_SERVER_ID = 'travel-profile';

/** The display name an MCP client shows for this server. */
export const TRAVEL_PROFILE_SERVER_NAME = 'Itinera traveller profile';

/**
 * The server's own version, which is **not** the application's.
 *
 * It moves when the protocol surface below changes — a tool renamed, a resource
 * added, an argument made required — and stays still for a bug fix behind it.
 * Semver on a published contract, which is exactly what this is.
 */
export const TRAVEL_PROFILE_SERVER_VERSION = '1.0.0';

/**
 * Reads the caller's saved travel profile.
 *
 * The id is also the record key it is registered under, in both the agent's
 * tool set and the MCP server's, because Mastra derives the wire `toolName` from
 * the record key rather than from `tool.id` (CLAUDE.md §4.5.40). Registering it
 * under any other key would give the model, the stream and every
 * `mastra_ai_spans` row a different name from the one written here.
 */
export const GET_TRAVELER_PROFILE_TOOL_ID = 'get_traveler_profile';

/**
 * Writes a patch into the caller's saved preferences.
 *
 * **Exposed on the MCP server, and deliberately withheld from the agent until
 * stage 3.** `requireApproval` is an agent-runtime concept — it makes the model
 * pause and emit a `tool-call-approval` chunk — and nothing in `@mastra/mcp`'s
 * `tools/call` handler reads it. Giving this to the agent before
 * `chat.controller.ts` can surface an approval request and resume the run would
 * suspend a turn with no way for the user to answer it.
 */
export const UPDATE_PREFERENCES_TOOL_ID = 'update_preferences';

/** The caller's travel profile, as a JSON document. */
export const PROFILE_RESOURCE_URI = 'traveler://profile';

/**
 * What a client must satisfy before calling `update_preferences`.
 *
 * A second resource rather than a second copy of the first: `travel_profiles`
 * holds only the preferences document since `home_city` was dropped in migration
 * 0002, so `traveler://profile` and a hypothetical `traveler://preferences`
 * would return the same JSON under two URIs. This one returns something the
 * other cannot — the closed vocabularies and the JSON Schema of both the stored
 * document and the accepted patch.
 */
export const PREFERENCES_SCHEMA_RESOURCE_URI = 'traveler://preferences/schema';

/**
 * Every URI `resources/list` advertises.
 *
 * **`resources/read` is gated on this list.** `@mastra/mcp` re-calls
 * `listResources` on every read and rejects a URI it does not find with
 * `InvalidParams`, *before* `getResourceContent` runs
 * (`@mastra/mcp/dist/index.js:35366-35372`). So a URI absent here is unreadable
 * however good the content callback is — which is also why no
 * `traveler://trips/{id}` template is advertised yet: a template with no
 * concrete instances would be a capability that always fails. It arrives in
 * stage 5, with the `trips` table that can enumerate real rows.
 */
export const TRAVEL_PROFILE_RESOURCE_URIS = [
  PROFILE_RESOURCE_URI,
  PREFERENCES_SCHEMA_RESOURCE_URI,
] as const;

export type TravelProfileResourceUri =
  (typeof TRAVEL_PROFILE_RESOURCE_URIS)[number];

/** Opens a planning conversation for a destination, grounded in the profile. */
export const PLAN_TRIP_PROMPT = 'plan_trip';

/** Asks for a change to an itinerary the user already has. */
export const REFINE_ITINERARY_PROMPT = 'refine_itinerary';

/**
 * The prompt names, and no `version` field beside them.
 *
 * Plan 03 stage 2 asks for one. `MastraPrompt.version` exists but is
 * **deprecated in 1.15.0 and explicitly not sent over the wire**
 * (`@mastra/mcp/dist/server/types.d.ts:47-55`); the upstream advice is a
 * distinct name (`plan_trip_v2`). Shipping a field no client can observe would
 * look like versioning without being it.
 */
export const TRAVEL_PROFILE_PROMPTS = [
  PLAN_TRIP_PROMPT,
  REFINE_ITINERARY_PROMPT,
] as const;

export type TravelProfilePromptName = (typeof TRAVEL_PROFILE_PROMPTS)[number];

/**
 * The verifier `npm run verify:mcp-server` drives this server with — **pinned,
 * for the same reason `MAPBOX_PACKAGE` is.**
 *
 * It is fetched from the registry by an argument string, so neither
 * `package.json` nor `supply-chain.spec.ts` can protect it and a bare
 * `@modelcontextprotocol/inspector` would run whatever was published this
 * morning.
 *
 * **The `v1-latest` line, not `latest`, and that is the whole point of the
 * choice.** `1.0.1` depends on `@modelcontextprotocol/sdk@^1.25.2` — the same
 * SDK major and therefore the same spec revision, `2025-11-25`, that hard rule 5
 * pins this project to. A verifier on the revision it is verifying is a cleaner
 * compliance claim than one that negotiates down from `2026-07-28`.
 *
 * It must **never** become a devDependency: `@modelcontextprotocol/inspector@2.x`
 * depends on all five v2 SDK packages directly, so installing it would fail
 * `mcp-sdk-boundary.spec.ts`. Run through `npx`, the lockfile never sees either
 * line.
 *
 * Known cost, recorded rather than discovered later: npm marks the v1 line
 * deprecated and "security fixes only". Verified working against this server on
 * 2026-08-13 for `tools/list`, `resources/list`, `resources/read`,
 * `prompts/list`, `prompts/get` and `tools/call`.
 */
export const MCP_INSPECTOR_PACKAGE = '@modelcontextprotocol/inspector@1.0.1';

/**
 * How long `update_preferences` waits for an elicited confirmation.
 *
 * Elicitation is a request travelling *from* the server *to* the client, and
 * nothing in the protocol obliges a client to answer one. Without a bound, a
 * client that advertises the capability and then goes quiet holds the tool call
 * open indefinitely — the failure mode is a hung Inspector session rather than a
 * hung chat turn, because the agent path never elicits, but it is still a hang.
 *
 * Thirty seconds because the other side of this one is a human reading a form,
 * not a machine answering a request; the 8 s that bounds an HTTP call
 * (`MCP_TOOL_TIMEOUT_MS`) would be a bound on how fast somebody reads.
 */
export const ELICITATION_TIMEOUT_MS = 30_000;
