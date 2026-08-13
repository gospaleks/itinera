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
 * How long to wait before trying a server that just failed to connect.
 *
 * Without it, a Mapbox outage would add a failed connect attempt — and its
 * timeout — to the front of *every* chat turn for as long as it lasted, turning
 * a degraded feature into a degraded product.
 */
export const MCP_RETRY_COOLDOWN_MS = 60_000;
