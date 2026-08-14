/**
 * Everything about *which* MCP servers this project reaches and how hard it is
 * allowed to lean on them.
 *
 * **None of these is an environment variable, and that is the same decision
 * `throttle.constants.ts` records** (docs/03-backend-conventions.md §7.1): a
 * value is configuration when a deployment could be *right* to change it. An
 * operator could not be right to widen the per-turn spend cap on a runaway
 * agent loop, to un-pin the version of a subprocess this repository downloads
 * at runtime, or to add a tool the prompt does not describe. The thesis also
 * cites these numbers, and a number the thesis cites cannot live in a file that
 * is git-ignored.
 *
 * The one genuine variable — the Mapbox token — is in `env.schema.ts`, where a
 * credential belongs.
 */

/**
 * The key the Mapbox server is registered under, and therefore the prefix on
 * every tool it contributes.
 *
 * `MCPClient.listTools()` returns keys shaped `${serverName}_${toolName}`, and
 * Mastra derives the wire `toolName` from the record key rather than from the
 * tool's own id (CLAUDE.md §4.5.40). So this string is not a label: it is the
 * first half of what the model, the stream and every `mastra_ai_spans` row will
 * call these tools.
 */
export const MAPBOX_SERVER_NAME = 'mapbox';

/**
 * The subprocess `npx` is told to run — **pinned, deliberately**.
 *
 * This is the one dependency in the project that `package.json` never sees, so
 * neither hard rule 1 nor `supply-chain.spec.ts` can protect it: it is fetched
 * from the registry at first connect, by an argument string. A bare
 * `npx -y @mapbox/mcp-server` would run whatever was published that morning,
 * inside a repository that pins every Mastra package exact *because* of a
 * supply-chain incident (docs/02-tech-stack.md §2.2). Pinning here restores the
 * property the lockfile gives everything else.
 *
 * Bumping it is a decision with the same weight as bumping a lockfile entry:
 * re-run `npm run verify:mapbox` afterwards, because the advertised tool names
 * are part of this package's surface and `MAPBOX_TOOLS` below is matched
 * against them.
 */
export const MAPBOX_PACKAGE = '@mapbox/mcp-server@0.14.0';

/**
 * The Mapbox tools the agent is given, out of the ~29 the server advertises.
 *
 * **An allowlist, not a convenience.** Every tool's description is serialised
 * into the prompt on *every* turn, so the set is a running token cost and a
 * running invitation: a model handed twenty ways to answer a question will not
 * reliably pick the two that are right. Seventeen of the excluded tools are
 * offline Turf.js geometry helpers (`buffer_tool`, `convex_tool`,
 * `simplify_tool`, …) which no travel capability this project claims depends
 * on, and which would dominate the prompt by sheer count.
 *
 * The four kept are the ones that answer questions a traveller actually asks:
 * where is this place, how do I get between these places, what can I reach in
 * half an hour, and in what order should I visit these stops.
 *
 * Named exclusions worth not re-litigating:
 * - `render_map_tool` speaks the **MCP Apps** protocol and renders an HTML
 *   panel in a host that supports it. This project's client is an AI SDK v6 UI
 *   message stream; there is no such host, in phase 3 or phase 4.
 * - `static_map_image_tool` returns a base64 PNG. It would be persisted into
 *   `mastra_messages` and replayed into the model's context on every later turn
 *   of the conversation, and nothing can render it yet.
 * - `map_matching_tool` needs GPS traces this application never has.
 * - `optimization_tool` solves a travelling-salesman ordering that
 *   `matrix_tool` plus the model covers well enough at this scale.
 * - `reverse_geocode_tool`, `place_details_tool`, `category_search_tool` are
 *   reasonable later additions, left out of the first cut on purpose so the
 *   token baseline stage 4 measures starts small.
 *
 * `McpService` warns when an entry here is not advertised by the server, so
 * mistyping one fails loudly rather than silently shrinking the agent.
 */
export const MAPBOX_TOOLS = [
  /** POI, address and place search. Replaced the older forward-geocode + POI pair. */
  'search_and_geocode_tool',
  /** 2–25 waypoints, driving/walking/cycling. */
  'directions_tool',
  /** What is reachable within N minutes — the "morning near the hotel" question. */
  'isochrone_tool',
  /** Travel times between candidate stops, for ordering a day. */
  'matrix_tool',
] as const;

export type MapboxToolName = (typeof MAPBOX_TOOLS)[number];

/**
 * The key the Frankfurter server is registered under, and therefore the prefix
 * on the tool it contributes: `frankfurter_convert`.
 *
 * **Not `convert_currency_mcp`, which plan 03 stage 4 task 1 suggests.** The
 * record key is not a label — it is the wire `toolName`, the name in the
 * transcript and the `name` column of every `mastra_ai_spans` row (§4.5.40) —
 * and `selectAllowedTools` matches on `${serverName}_${toolName}` precisely so
 * that nothing silently renames a tool. Re-keying to invent a prettier name
 * would break that property for cosmetics, and it would also detach the tool
 * from the server that serves it, which is the one thing the measurement needs
 * to be able to see.
 */
export const FRANKFURTER_SERVER_NAME = 'frankfurter';

/**
 * The official Frankfurter MCP server, hosted.
 *
 * `lineofflight/frankfurter-mcp`, a thin stateless proxy over Frankfurter **v2**
 * — the same upstream and the same API version the native `convert_currency`
 * tool calls directly (`src/agent/tools/frankfurter.ts`). That identity is the
 * entire basis of the stage 4 experiment: holding the upstream service constant
 * leaves transport as the only variable.
 *
 * **The unofficial `anirbanbasu/frankfurtermcp` must not be substituted.** It
 * defaults to wrapping v1, which serves ~31 ECB currencies, **excludes RSD**,
 * and drops an unsupported code silently with a 200. A v1 twin would not be a
 * twin: it would compare two different services and lose the dinar, which is the
 * currency this project exists to plan around.
 *
 * Transport is **Streamable HTTP on `POST /`**, verified 2026-08-14: a `GET /`
 * answers 405. Older material describes SSE; plan 03 §5 flags this as
 * `[API DRIFT]` and the flag is correct. `@mastra/mcp` negotiates Streamable
 * HTTP first and falls back to SSE, so a future reversal degrades rather than
 * breaks.
 */
export const FRANKFURTER_URL = 'https://mcp.frankfurter.dev/';

/**
 * The one Frankfurter tool taken, out of the three advertised.
 *
 * `convert` is the twin of `convert_currency` and the only one the experiment
 * compares. `get_rates` and `list_currencies` are prompt cost with no native
 * counterpart, and a measurement of "the MCP twin's token overhead" that
 * quietly priced two unrelated tools alongside it would not be measuring what
 * it claims.
 *
 * **Three, not the four plan 03 §5 lists.** Measured on 2026-08-14 with
 * `npm run eval:mcp -- --probe`: the live server advertises `convert` (~53
 * tokens of description), `get_rates` (~20) and `list_currencies` (~27) —
 * ~100 tokens in total. **`list_providers` is not advertised at all**, so the
 * plan's tool list is stale in the same way its "Mapbox has 9 tools" figure
 * was, and for the same reason: it came from documentation rather than from the
 * server.
 */
export const FRANKFURTER_TOOLS = ['convert'] as const;

export type FrankfurterToolName = (typeof FRANKFURTER_TOOLS)[number];

/**
 * What each MCP server is called in a sentence shown to a user.
 *
 * **This exists because the wrapper used to say "map" unconditionally.** Every
 * user-visible string in `wrapMcpTools` — the progress labels, the budget
 * refusal, and the sentences `classifyMcpError` produces — was written when
 * Mapbox was the only server, so a failed currency conversion would have told
 * the user that the *map* service could not answer.
 *
 * The Frankfurter label is deliberately the same string the native
 * `convert_currency` tool already passes to `describeUpstreamFailure`. So the
 * two arms of the stage 4 comparison fail in identical words, and a user cannot
 * tell from the wording which transport was in play — which is both the right
 * product behaviour and one of the things the experiment reports.
 */
export const MCP_SERVICE_LABELS: Record<string, string> = {
  [MAPBOX_SERVER_NAME]: 'map',
  [FRANKFURTER_SERVER_NAME]: 'exchange rate',
};

/** The service label for a namespaced tool key, or a neutral fallback. */
export function serviceLabelFor(serverName: string): string {
  return MCP_SERVICE_LABELS[serverName] ?? 'external';
}

/**
 * The server half of a namespaced tool key.
 *
 * `MCPClient` keys tools `${serverName}_${toolName}`, and server names here
 * contain no underscore, so the first segment is the server. Kept as a function
 * rather than inlined because three call sites depend on the convention and it
 * is the sort of thing that gets re-derived slightly differently each time.
 */
export function serverNameOf(toolKey: string): string {
  const separator = toolKey.indexOf('_');

  return separator === -1 ? toolKey : toolKey.slice(0, separator);
}

/**
 * How long the first connect may take.
 *
 * Generous because it covers `npx` resolving and, on a cold machine,
 * *downloading* the server package before a single byte of MCP is spoken. It is
 * not the budget for a tool call — see `MCP_TOOL_TIMEOUT_MS`, and the note
 * there about why one number could not serve both.
 */
export const MCP_CONNECT_TIMEOUT_MS = 60_000;

/**
 * How long one MCP tool call may take, enforced by us.
 *
 * The same 8 seconds as `TOOL_HTTP_TIMEOUT_MS`, and for the same reason: the
 * bound is what a person will sit through while a reply is visibly streaming,
 * not what the upstream would like.
 *
 * **This has to be ours because `@mastra/mcp` uses one number for both jobs.**
 * The client's `timeout` is passed to `client.connect()` *and* to every
 * `callTool`, so a value large enough for a cold `npx` download would leave a
 * hung Mapbox call holding a user's reply open for a minute. `wrapMcpTools`
 * therefore imposes this deadline per call via `AbortSignal`.
 */
export const MCP_TOOL_TIMEOUT_MS = 8_000;

/**
 * How many MCP tool calls one conversational turn may make.
 *
 * Mapbox has **no hard spending cap** — confirmed, and the reason plan 03
 * carries it as risk 4 — so nothing upstream stops a looping agent. This is the
 * stop.
 *
 * The arithmetic: a genuinely demanding turn ("three days across Niš, Belgrade
 * and Novi Sad") wants roughly three geocodes and two directions, so six leaves
 * headroom without leaving a loop room to run. `THROTTLE_CHAT` already caps a
 * caller at 10 turns per minute, which bounds the worst case at 60 Mapbox calls
 * per minute per IP; against the 100,000/month free geocoding allowance, a
 * full-budget turn could be spent ~16,600 times a month.
 *
 * One budget covers *all* Mapbox tools in a turn rather than one budget each,
 * which is the only version that actually bounds anything when the model
 * reaches for three different tools in one step.
 *
 * **What this deliberately does not model:** Mapbox bills geocoding,
 * directions, matrix and isochrone as separate SKUs with separate allowances.
 * This is a loop bound, not a price list.
 */
export const MAPBOX_CALLS_PER_TURN = 6;

/**
 * How many calls one turn may make to the Frankfurter server.
 *
 * Higher than Mapbox's because the thing being bounded is different. Mapbox has
 * no hard spending cap and bills per call, so its number is a spend guard.
 * Frankfurter is free and keyless, publishes soft fair-use limits only, and
 * serves a daily reference rate — so the bound here is a loop guard and nothing
 * more: enough for a multi-currency budget ("EUR, USD and CHF into dinars, plus
 * last summer's rate") without leaving a looping agent room to run.
 */
export const FRANKFURTER_CALLS_PER_TURN = 10;

/**
 * The per-turn call budget for a server, by name.
 *
 * **Per server, not per client, and that is a correction.** The budget used to
 * be one number for every MCP tool in a turn, keyed on the turn's
 * `RequestContext` alone — so with two servers registered a currency conversion
 * would have consumed a map-lookup slot, and a chatty conversion loop could have
 * silently starved the tool the user was actually waiting on. The two servers
 * have unrelated cost models (see above), so one shared number could not have
 * been right for both.
 */
export const MCP_CALLS_PER_TURN: Record<string, number> = {
  [MAPBOX_SERVER_NAME]: MAPBOX_CALLS_PER_TURN,
  [FRANKFURTER_SERVER_NAME]: FRANKFURTER_CALLS_PER_TURN,
};

/** The per-turn budget for a server, defaulting to the tightest one configured. */
export function callBudgetFor(serverName: string): number {
  return MCP_CALLS_PER_TURN[serverName] ?? MAPBOX_CALLS_PER_TURN;
}

/**
 * How long to wait before trying a server that just failed to connect.
 *
 * Without it, a Mapbox outage would add a failed connect attempt — and its
 * timeout — to the front of *every* chat turn for as long as it lasted, turning
 * a degraded feature into a degraded product.
 */
export const MCP_RETRY_COOLDOWN_MS = 60_000;
