# Plan 03 — MCP Integration

**Document path:** `docs/plans/03-mcp-integration.md`
**Project:** Itinera (bachelor's thesis practical component, Faculty of Electronic Engineering, University of Niš — "Agentski AI sistem zasnovan na velikim jezičkim modelima i Model Context Protocol-u za inteligentno planiranje putovanja", supervisor prof. dr Dragan Stojanović)
**Status:** **Complete** — stages 0–6 built, stage 7 (optional) closed as further work
**Author:** Lead engineer
**Last updated:** 16 August 2026

---

## 1. Purpose

Phase 3 delivers the thesis's central contribution: a working, standards-compliant Model Context Protocol integration around the Phase 2 agent core. Travel planning is the vehicle; MCP is the subject. By the end of this phase the Itinera agent must (a) consume at least one **external** MCP server, (b) expose at least one **custom** MCP server that demonstrates all three MCP primitives (tools, resources, prompts), (c) implement a human-in-the-loop (HITL) approval-gated write path, and (d) produce a defensible empirical comparison of a native REST tool against the *same* upstream service reached over MCP.

This plan is written to be defended orally. Every non-obvious decision below carries a one-paragraph rationale, every external-API fact is flagged where current (August 2026) reality diverges from older documentation, and everything deferred is deferred explicitly with a reason. The register matches Plan 02: precise, evidence-first, honest about what is only *described* versus *implemented*.

## 2. Status & prerequisites

**Phase 2 (Agent Core) is COMPLETE.** Established, load-bearing facts this plan builds on:

- Authenticated multi-session streaming chat under first-party NestJS controllers at `/api/v1/agent`. `POST /agent/chat` streams an AI SDK v6 UI message stream; thread CRUD enforces ownership over Mastra Memory threads with `resourceId = userId`.
- Closed, versioned Zod preferences schema in `travel_profiles.preferences` (jsonb) with dynamic-instructions profile injection.
- Two native tools: `get_weather_forecast` (Open-Meteo geocoding + forecast) and `convert_currency` (Frankfurter **v2** API — v1 disqualified because it lacks RSD and silently drops unsupported codes).
- Three-layer scope guardrail: system prompt + Flash-Lite classifier input processor with tripwire abort + fixed refusals injected by a `TransformStream` (`withFixedRefusal`) in the controller (input processors receive no writer).
- Observability persisting to `mastra_ai_spans` in Postgres; `peekUpstreamFailure` maps provider 429 → `MODEL_UNAVAILABLE`/503; `TitlesService` writes titles via `updateThread`.
- Suite: 218 unit + 121 e2e = 339 specs green. Guardrail eval: 29/30 = 96.7% on a 30-case labelled set.

**Critical architectural constraint — ADR-0002 stands.** `@mastra/nestjs` was removed and must never return: its `prefix` option mounts nothing, it never sets `MASTRA_RESOURCE_ID_KEY` from the authenticated user, and it exposes ~30 route groups including `POST /workspaces/:id/fs/write`. **Consequence for Phase 3:** the MCP transport routes a `MastraModule` would have provided (`POST /api/mcp/:serverId/mcp` Streamable HTTP, SSE routes) **do not exist** in this project. Identity enters the agent runtime through exactly one function: `createAgentRequestContext(user)`, which builds a `RequestContext` carrying `MASTRA_RESOURCE_ID_KEY` from the JWT-verified `RequestUser`. **Hard rule 4: `userId` NEVER comes from the LLM; no tool may accept `userId` as model-supplied input.** Tools read identity from `requestContext`.

**Locked versions (do not change):**

| Component | Version | Notes |
|---|---|---|
| NestJS / Express / Node | 11 / Express 5 / Node 24 | TypeScript, CommonJS backend; no root `package.json` |
| PostgreSQL / PostGIS / pgvector | 18 / 3.6 / 0.8.5 | Drizzle ORM |
| Validation | Zod 4 + nestjs-zod | |
| Mastra | `@mastra/core@1.57.0`, `@mastra/memory@1.26.0`, `@mastra/pg@1.19.0`, `@mastra/ai-sdk@1.7.2`, `@mastra/observability@1.16.5` | pinned EXACT |
| AI SDK | `ai@6.0.244` | AI SDK v6 contract |
| Model | `AGENT_MODEL` = `google/gemini-3.6-flash`; `AGENT_MODEL_LITE` = `google/gemini-3.5-flash-lite` | Gemini free tier via Mastra Model Router; `OPENROUTER_API_KEY` optional. Unified in stage 0 — the lite string is the one the guardrail eval was measured on |
| **MCP spec** | **revision 2025-11-25** | HARD RULE |
| **MCP SDK** | **`@modelcontextprotocol/sdk` major `^1.x`** | HARD RULE |

**New dependencies to be added in Phase 3 (Stage 0):**

- `@mastra/mcp` — pin to the version whose `@mastra/core` peer range accepts `1.57.0` (latest is `1.15.0` at time of writing; **[API DRIFT / verify at install]** the exact `peerDependencies` string for `@mastra/mcp@1.15.0` must be confirmed with `npm view @mastra/mcp@1.15.0 peerDependencies` before pinning — Mastra historically uses narrow peer windows, and core/mcp version numbers diverge because they version independently. Note: `@mastra/core@1.57.0` is confirmed to exist and be the current `latest`; the mcp/core numeric gap is normal, not evidence of incompatibility, but the range string is authoritative and must be read).
- `@modelcontextprotocol/sdk` at `^1.x` — a transitive dependency of `@mastra/mcp`, but pinned explicitly so a `^2.x` line (2026-07-28 spec, published as the separate `@modelcontextprotocol/server` / `@modelcontextprotocol/client` packages) can never be hoisted in. **This is a hard rule; the v2 SDK line and the 2026-07-28 revision are thesis "further work" only.**

> **[RESOLVED at install, 2026-08-12 — read this before running any `npm install` touching MCP.]** The peer range was verified and is **wide**: `{ '@mastra/core': '>=1.0.0-0 <2.0.0-0' }`, so it accepts `1.57.0` and the concern above is closed. The real constraint appeared elsewhere. **`@mastra/mcp@1.16.0` was published in the meantime and depends on `@modelcontextprotocol/{core,client,server,server-legacy,node}@2.0.0` directly** — not hoisted, declared — so installing `latest` adopts spec revision 2026-07-28 and breaks the hard rule with no error of any kind. Pinned versions are therefore **`@mastra/mcp@1.15.0`** (the last release on the v1 SDK line) and **`@modelcontextprotocol/sdk@1.30.0`**, both exact, with `src/mcp/__tests__/mcp-sdk-boundary.spec.ts` failing the suite if a v2 package reaches the lockfile at any depth. `docs/02-tech-stack.md` §2.3.

## 3. Scope

### 3.1 Deliverables (numbered)

1. **MCP client foundation** — a `McpModule` wrapping `@mastra/mcp`'s `MCPClient`, injectable into the agent, with a transport seam so tests never touch the network.
2. **External MCP server consumption — Mapbox** — the agent consumes the official `@mapbox/mcp-server` (geocoding, POI/Search Box search, directions, matrix, isochrone, static map, map matching, optimization) via `MCPClient` (stdio via `npx` in dev; hosted Streamable HTTP endpoint as an alternative).
3. **Custom `travel-profile-mcp` server** — a Mastra `MCPServer` exposing **tools** (`get_traveler_profile`, `update_preferences`), **resources** (`traveler://…` URIs), and **prompts** (`plan_trip`, `refine_itinerary`). Registered in-process on the Mastra instance for the agent, and exposable over **stdio** for MCP Inspector / interop demos.
4. **Approval-gated `update_preferences` write path (HITL)** — `requireApproval: true` on the tool, surfaced through the AI SDK v6 UI message stream and resumed from the first-party controller.
5. **Native-vs-MCP measurement (primary experiment)** — the Frankfurter MCP twin (`https://mcp.frankfurter.dev/`) reached over MCP versus the Phase 2 native `convert_currency` REST tool, holding the upstream service constant so transport is the only variable. Data source: `mastra_ai_spans` — **for the token and span-type halves**; latency is taken at the tool boundary instead, for the reasons in ADR-0004. The twin is registered by the measurement harness and is deliberately **not** part of the shipped toolset (stage 4 departure 1).
6. **`trips` table + `TripsModule`** — durable structured itinerary output; the database (not the transcript) is the source of truth. **Delivered, Stage 5**, with two writers: `POST /trips` and the approval-gated `save_trip` tool, plus `list_past_trips` and the `traveler://trips/{id}` resource the custom server had deferred.
7. **Security demonstration prep** — a prompt-injection seed in simulated supply data and a tool-poisoning discussion, positioned for the Phase 6 defence demo.

### 3.2 Explicitly deferred (out of Phase 3 — see §9)

- Streamable HTTP *exposure* of the custom server as a first-party NestJS route (stretch Stage 7; otherwise "further work").
- Full browser-surfaced MCP **elicitation** during live agent chat (protocol-level elicitation is demonstrated via Inspector; the live UI wiring is stretch/further work — see Decision 4.5).
- MCP **authorization** (OAuth per spec 2025-11-25), **tasks** (experimental), and **sampling** — *described* in the thesis, not implemented.
- The v2 SDK / 2026-07-28 spec revision.

## 4. Decisions settled by this plan

### 4.1 stdio-first transport sequencing for the custom server (→ ADR-0003)

The custom `travel-profile-mcp` server is registered **in-process** on the Mastra instance (so the agent consumes its tools directly with full `requestContext`) and is **additionally exposable over stdio** for MCP Inspector and third-party interop demos. Streamable HTTP exposure is a later optional stage or "further work." **Rationale:** exposing the custom server over HTTP drags in the entire MCP authorization layer (OAuth, Protected Resource Metadata, bearer-token validation) from spec 2025-11-25, and it forces a per-connection identity design across a process boundary. stdio gives us a standards-compliant, Inspector-provable server today with none of that surface area, and the in-process registration gives the agent user-scoped tools that read identity safely. This is not a plumbing limitation — Mastra's `MCPServer.startHTTP({ url, httpPath, req, res })` plugs into a Node `req`/`res` pair cheaply — it is a deliberate deferral of the *authorization + identity* cost. This sequencing (stdio now, HTTP later-or-never) is recorded as **ADR-0003**.

### 4.2 Identity path for MCP tools (the hard part)

The verified constraint: **stdio provides no per-request identity.** A stdio subprocess receives environment variables *once, at spawn time*; it has no `Authorization` header and no per-request auth channel. Mastra confirms this asymmetry — MCP tool auth (`context.mcp.extra.authInfo`) is populated only over **HTTP-based transports**, where middleware sets `req.auth`. A single stdio connection shared across all users therefore **cannot** safely carry per-request `userId`, and passing `userId` as a tool argument is forbidden by hard rule 4.

**Adopted design:** user-scoped tools (`get_traveler_profile`, `update_preferences`) run as ordinary Mastra `createTool` tools consumed by the **in-process** agent, and read identity from `context.requestContext.get(MASTRA_RESOURCE_ID_KEY)` — the same `RequestContext` that `createAgentRequestContext(user)` already builds from the JWT. The verified tool signature is `execute: async (inputData, context) => { context.requestContext?.get('…') }` (input first, execution context second; `requestContext`, `abortSignal`, and `mcp` live on the context object). The stdio exposure of the *same* server is used **only** for Inspector/interop demonstrations of protocol compliance; in that mode the tools operate against a demo/seed resource and never serve real per-user data. This is the honest MVP answer: the identity-carrying path is in-process; the stdio path is a compliance showcase. (If Streamable HTTP exposure is later built, per-request identity arrives as `context.mcp.extra.authInfo` set by first-party auth middleware before `startHTTP()`, and mapped through `mapAuthInfoToUser` — but that is Stage 7 / further work.)

The in-process + stdio dual-consumption pattern is documented by Mastra: the same `createTool` tool object is passed both to `Agent({ tools })` and to `MCPServer({ tools })`, and the server is registered on `new Mastra({ mcpServers: { … } })`; the reference note is explicit that "if you only need to use your tools or agents directly within your Mastra application, you don't necessarily need to create an MCP server. This API is specifically for exposing your Mastra tools and agents to *external* MCP clients." **[verify at install]** No single doc page shows one running process that literally calls `startStdio()` *and* serves the in-process agent simultaneously; the "same tool, both paths" pattern is documented, but the "stdio + in-process agent in one process" combination should be smoke-tested at build time.

### 4.3 Frankfurter twin as the primary experiment

The native-vs-MCP measurement uses the Frankfurter MCP twin as the primary experiment because it is the only place in the system where the **identical upstream service** is reachable both ways: the Phase 2 native `convert_currency` tool calls Frankfurter's REST v2 directly, and the official Frankfurter MCP server (`https://mcp.frankfurter.dev/`) is a thin, stateless proxy over the *same* Frankfurter v2 blended rates. Holding the upstream constant isolates transport (native tool call vs MCP round-trip) and tool-description token overhead as the only variables, which is exactly the comparison the thesis needs to make defensibly. Mapbox cannot serve this role (no native twin exists in the codebase). **RSD coverage is preserved:** the official `lineofflight/frankfurter-mcp` wraps Frankfurter **v2**, which includes RSD, matching the native tool. (A different, unofficial Python server, `anirbanbasu/frankfurtermcp`, defaults to wrapping v1 — it is explicitly **not** used, because a v1 twin would lack RSD and break the parity of the comparison.)

### 4.4 `trips` / `TripsModule` is IN Phase 3 (but is the first thing to slip)

The original phase table placed `trips` in Phase 3, and it stays there — minimally. **Rationale:** the `plan_trip` prompt and the `refine_itinerary` flow need a durable object to operate on, and "the DB, not the transcript, is the source of truth for itineraries" is a thesis claim that requires a real table to substantiate. A minimal `trips` table (owner FK to users, jsonb itinerary payload, status, timestamps) plus a `TripsModule` with one agent-driven write path is enough to make that claim true. **Honest hedge:** if the HITL and measurement stages (4 and 3) overrun the part-time budget, `trips` (Stage 5) is the first deliverable to move to Phase 5, because it is the least MCP-specific of the seven and the thesis contribution is MCP, not itinerary persistence.

### 4.5 Elicitation is demonstrated at protocol level, deferred as a live-chat feature

`@mastra/mcp` 1.x **does** support elicitation on both sides: `MCPClient` exposes `elicitation.onRequest(serverName, handler)` (returning `accept`/`decline`/`cancel`), and `MCPServer` tools can call `context.mcp.elicitation.sendRequest({ message, requestedSchema })`. So elicitation is *verified as supported*. However, elicitation is **session-aware only over HTTP/SSE transports** and travels on the MCP connection out-of-band from the AI SDK v6 UI message stream that the first-party controller pipes to the browser; surfacing an elicitation form to the end-user *during live agent chat* would require its own bridge between the `MCPClient` elicitation handler and the live HTTP response. **Decision:** demonstrate elicitation at the protocol level (a custom-server tool that calls `sendRequest`, proven with MCP Inspector, which surfaces the request interactively), and use Mastra's native **approval** primitive (`requireApproval`) for the user-facing HITL path in chat, because approval maps cleanly onto AI SDK v6 approval stream parts. The live-chat elicitation bridge is stretch/further work. This is honest: elicitation is *implemented and demonstrable*, but the *user-facing HITL* in the running app is delivered via approval.

### 4.6 HITL uses Mastra `requireApproval` mapped to AI SDK v6 approval stream parts

`update_preferences` is marked `requireApproval: true`. When the model calls it, Mastra pauses before `execute` and emits a `tool-call-approval` chunk; the controller surfaces this to the browser as an AI SDK v6 approval part (`tool-approval-request` in the AI SDK v6 stream protocol; the client acknowledges via `addToolApprovalResponse` / a `respondToApproval` prop), and resumes via `agent.approveToolCall({ runId })` / `declineToolCall({ runId, reason })`. **Rationale:** this is the framework-native, model-independent gate (the LLM cannot choose to skip it), it requires only a storage provider for the resume snapshot (already present — Postgres), and it survives restarts via `listSuspendedRuns({ threadId, resourceId })`. It is a textbook, defensible instantiation of the thesis's HITL theme.

## 5. Key API facts verified (August 2026)

Everything below was checked against current npm/official docs, not old blog posts. `[API DRIFT]` flags where reality differs from older material; `[verify at install]` flags anything not confirmable without the installed package.

**`@mastra/mcp` (MCPClient):**
- Latest `1.15.0`. `MCPClient({ id?, servers, timeout? })`. Transport auto-detected: `command` ⇒ stdio; `url` ⇒ **tries Streamable HTTP first, falls back to legacy SSE**. `[API DRIFT]` older `@mastra/mcp` docs used `getTools()`/`getToolsets()`; current 1.x methods are **`listTools()`** (static, pass to `Agent({ tools })`), **`listToolsets()`** (dynamic per-user, pass to `agent.stream(prompt, { toolsets })`), plus `listToolsWithErrors()` and cacheable `listToolDefinitions()`/`toolsFromDefinitions()`. The deprecated `MastraMCPClient` / `MCPConfiguration` classes were **removed** in the v1 upgrade — use `MCPClient` only. Connections are lazy (opened on first `listTools()`).
- stdio server config: `{ command, args, env, inheritDefaultEnv?, timeout? }`. **[API DRIFT / security]** stdio subprocesses do **not** inherit the full parent env — only a curated whitelist (`HOME`, `PATH`, `SHELL`, `USER`, … on POSIX) plus explicit `env`. Secrets (e.g., `MAPBOX_ACCESS_TOKEN`) must be passed explicitly in `env`; `inheritDefaultEnv: false` restricts the subprocess to only the listed vars.
- HTTP server config: `{ url, requestInit?, eventSourceInit?, fetch?, authProvider?, ~~allowedHosts?~~, requireToolApproval? }`. A custom `fetch(url, init, requestContext)` receives a third `requestContext` arg for per-request auth forwarding. **[Corrected, Stage 4]** `allowedHosts` has **zero occurrences** in `@mastra/mcp@1.15.0` — the same class of drift as `inheritDefaultEnv` on the stdio arm. The option that does exist and matters is **`connectTimeout`** (HTTP-only, default **3 000 ms**), distinct from the client-wide `timeout`: it is the window in which Streamable HTTP is tried before falling back to SSE, so it sits inside any cold-call latency figure.
- `requireToolApproval: boolean | (fn)` on a server definition gates *external* MCP tools through the same HITL flow.
- `.resources` (`list`, `templates`, `read`, `subscribe`, `onUpdated`), `.prompts` (`list`, `get`), `.elicitation.onRequest`, `.progress.onUpdate`, `.tools.onListChanged` properties all present in 1.x.
- OAuth: `MCPOAuthClientProvider` + `authProvider` (for consuming *protected* remote servers — relevant only if we consume Mapbox's hosted OAuth endpoint; see below).

**`@mastra/mcp` (MCPServer):**
- `MCPServer({ id, name, version, tools, agents?, workflows?, resources?, prompts?, ... })`. Accepts Mastra `createTool` tools directly. Register on the Mastra instance via `new Mastra({ mcpServers: { travelProfileMcp } })`.
- Transports: `startStdio()`, `startHTTP({ url, httpPath, req, res, options })` (Streamable HTTP, plugs into a Node `req`/`res` pair), `startSSE()`/`startHonoSSE()`. So mounting a server inside an existing HTTP handler is genuinely low-cost at the SDK level — the cost is the *authorization + identity* design, not the plumbing (see Decision 4.1).
- Resources via `MCPServerResources = { listResources, getResourceContent, resourceTemplates? }`; prompts via `MCPServerPrompts = { listPrompts, getPromptMessages }` (supports `version`).
- Tool identity access **[verified]**: `context?.mcp?.extra` (direct MCP call) or `context?.requestContext?.get('mcp.extra')` (via in-process agent); universal accessor `context?.mcp?.extra ?? context?.requestContext?.get('mcp.extra')`, then `.authInfo`. **`authInfo` is populated only over HTTP transports** (from `req.auth` set by middleware, or via `mapAuthInfoToUser`). stdio has no per-request auth.
- Elicitation: `context.mcp.elicitation.sendRequest({ message, requestedSchema })` — **session-aware over HTTP/SSE; does not work in stateless serverless mode** (elicitation, resource subscriptions, and out-of-request notifications all require session state).

**`@modelcontextprotocol/sdk`:**
- Stay on **`^1.x`** (hard rule). The 1.x line exposes `StreamableHTTPServerTransport` / `StdioServerTransport`; mounting Streamable HTTP inside Express is a documented, small pattern (session map keyed by `mcp-session-id`, `isInitializeRequest` for new sessions). **[API DRIFT]** the v2 line (published as `@modelcontextprotocol/server` and `@modelcontextprotocol/client`, implementing the 2026-07-28 spec, with thin framework middleware packages for Express/Fastify/Hono/Node) is **out of scope** and must be excluded from the dependency tree. `RequestHandlerExtra.authInfo` is the SDK-level auth channel; Mastra surfaces it as `context.mcp.extra.authInfo`. `[verify at install]` exact latest 1.x patch.

**Mapbox MCP server:**
- Package `@mapbox/mcp-server` (npm). stdio: `npx -y @mapbox/mcp-server` with `MAPBOX_ACCESS_TOKEN` in env. Hosted Streamable HTTP endpoint: **`https://mcp.mapbox.com/mcp`** — currently supports **Streamable HTTP transport** and **requires an OAuth browser flow** on first connect. This matters: consuming the hosted endpoint pulls in OAuth, so **dev uses stdio with a token** by default. (Separate hosted variants exist: DevKit at `mcp-devkit.mapbox.com/mcp`, Docs at `mcp-docs.mapbox.com/mcp` — not used here.)
- Tools: the Docker MCP Catalog (hub.docker.com/mcp/server/mapbox) lists the Mapbox MCP server as **"9 Tools" — "geocoding, POI search, routing, travel time matrices, isochrones, and static map generation."** Forward + reverse geocoding use the Mapbox **Geocoding V6 API** (per the `@mapbox/mcp-server` docs: "Performs reverse geocoding using the Mapbox geocoding V6 API"). **[API DRIFT]** the Search Box Text Search tool "consolidates the functionality that was previously provided by the ForwardGeocodeTool and PoiSearchTool (from earlier versions of this MCP server) into a single tool." Directions supports 2–25 waypoints and driving/walking/cycling profiles; a category-list resource is also exposed.
- Free tier (usage-based, per-SKU, no flat plan): **100,000 free geocoding requests/month and 50,000 free web map loads/month**, per apicostcalc.com (verified 2026-07-15, sourced to Mapbox's official pricing page: "a real free monthly tier — e.g. 50,000 map loads and 100,000 geocoding requests per month"); directions carries its own generous per-SKU free allowance. **No hard spending cap** — confirmed by checkthat.ai (Mapbox Pricing 2026): "add rate limiting and spending controls immediately, as Mapbox lacks hard spending caps that automatically prevent runaway costs." The agent must therefore cap Mapbox calls per turn.
- Fallback if unavailable: Open-Meteo geocoding (already integrated in Phase 2) covers place→coordinate resolution for a degraded demo; POI/routing would be stubbed with seeded data.

**Frankfurter MCP server (the twin):**
- Official `lineofflight/frankfurter-mcp`, hosted at **`https://mcp.frankfurter.dev/`**, transport **Streamable HTTP** (`POST /`) — **[API DRIFT]** older material described SSE; the current official server is Streamable HTTP. Self-hostable via npm/Docker (`PORT`, `FRANKFURTER_API_URL`).
- Tools: `convert` (primary; returns a `{ amount, currency }` money object rounded to the target's minor units), `get_rates`, `list_currencies`, ~~`list_providers`~~. Thin **stateless** proxy over Frankfurter **v2** blended reference rates ⇒ **includes RSD**, matching the native tool. Daily reference rates, no API key, soft fair-use limits. **[Corrected, Stage 4 — measured, 2026-08-14]** the live server advertises **three** tools, not four: `list_providers` is not advertised. `convert` sends its money object as **text**, not as `structuredContent`, so `@mastra/mcp`'s `structuredContent` branch never fires for this server and a consumer parses `content[0].text` itself. The "soft fair-use limits" are real and progressive rather than a 429: repeated failing requests are answered in ~130 ms at first and then stalled for 13–25 s (departure 8).

**MCP spec 2025-11-25 — what the thesis can claim:**
- **Demonstrated (implemented):** tools, resources, prompts (all three primitives on the custom server); stdio transport; Streamable HTTP transport (consumed from ~~Mapbox/~~**Frankfurter**); HITL approval; elicitation at protocol level (Inspector-proven). **[Corrected, Stage 4]** this line was *false* until stage 4 — Mapbox runs over stdio and risk 3 closed by never needing its hosted OAuth endpoint, so nothing in this project had spoken Streamable HTTP. Frankfurter is the first, and it is what makes the claim true.
- **Described (not implemented):** OAuth authorization (OpenID Connect Discovery, Client ID Metadata Documents, incremental scope consent via `WWW-Authenticate`, Protected Resource Metadata), experimental **Tasks**, **Sampling** (incl. sampling-with-tools, SEP-1577). Elicitation *as a live-chat feature*.
- Streamable HTTP session semantics: sessions keyed by `mcp-session-id`; stateless/serverless mode disables sessions and therefore elicitation/subscriptions.

**MCP Inspector:**
- `npx @modelcontextprotocol/inspector`. Per the official MCP Inspector README (github.com/modelcontextprotocol/inspector): the tool runs an "MCP Inspector (MCPI) client UI (default port 6274) and an MCP Proxy (MCPP) server (default port 6277)… derived from the T9 dialpad mapping of MCPI and MCPP"; the proxy prints a one-time session token on start (auth token requirement stems from CVE-2025-49596). The current 2.0 line adds `--cli` (CI mode) and `--tui` (interactive terminal UI); **[verify at install]** exact Node engine requirement in the v1→v2 migration guide (the 2.0 release shipped a Node engine bump). CLI mode for CI: `npx @modelcontextprotocol/inspector --cli <cmd> --method tools/list` (and `--tool-name` / `--tool-arg`), with pass/fail exit codes. Connects over stdio (spawns the server as a subprocess), SSE, and Streamable HTTP. This is how the DoD "server proven standard-compliant independent of the agent" is satisfied.

## 6. Stages

Test strategy is constant across stages and matches the project's constraints: **no `jest.mock` anywhere**; injected `fetch`/transport seams; mock models via `MastraModelOverrides`; e2e via `createTestApp` against **real PostgreSQL**; MCP servers in tests **must not require network** — a stdio subprocess of *our own* server is fine, but Mapbox/Frankfurter remote calls must be behind a seam or covered by manual verification runs (as Stage 6 of Phase 2 did). Eval/measurement scripts live **outside** `npm test` (e.g., `npm run eval:mcp`, mirroring `npm run eval:scope`). Jest runs via `node --experimental-vm-modules`.

---

### Stage 0 — Cleanup pass + dependencies

**Goal.** Clear accumulated debt that would otherwise contaminate the thesis, and install the MCP toolchain cleanly.

**Tasks.**
1. **Unify the model-name inconsistency.** Plan 02 §5 says `google/gemini-2.5-flash-lite`; the Stage 6 eval header says `gemini-3.5-flash-lite`. The thesis will cite the **eval model**, so pick that as the single truth and fix the stale reference (and the code/config constant it maps to). Record which was chosen.
2. **Sharpen `docs/01-architecture.md` §3.3 ownership paragraph.** Make explicit that the reserved resource key enforces ownership only on the agent/chat path; direct Memory calls (list/rename/delete/history) rely solely on our own ownership check (per corrected facts §4.5.18/25).
3. **Fix stale `docs/04-api-contract.md` §6.1 example** (`"agents": []  // empty until stage 2` — Stage 2 is done).
4. **Wire `AGENT_MODEL_FALLBACK`.** It is currently dead config (validated and mapped but consumed nowhere). Wire it into Mastra's fallback chain (`model: [{ model, maxRetries }, …]`); it matters for defence-demo 429 resilience.
5. **Decide behaviour for the empty untitled thread left by a refused first turn.** Options: delete the thread on refusal, or lazily reap empty untitled threads on next list. Pick one, document it, add a test.
6. **Document the `mastra_threads` → users gap.** Note in the data-model docs that `mastra_threads` has no FK to `users` (orphan threads on account deletion); record the intended cleanup strategy (cascade job or application-level reap).
7. **Install & pin MCP deps** (§2): `@mastra/mcp` (confirm peer range vs `@mastra/core@1.57.0`), explicit `@modelcontextprotocol/sdk@^1.x`. Add a guard test/CI check that fails if a `@modelcontextprotocol/server`/`client` (v2) package appears in the lockfile.

**Files.** `docs/01-architecture.md`, `docs/04-api-contract.md`, `docs/plans/02-agent-core.md` (or the eval header), agent model config module, thread service, `backend/package.json`, a new lockfile-guard spec.

**Settles for later stages.** A clean, single source of truth for the eval model; a live fallback chain; the pinned MCP toolchain every later stage imports.

> **Departures from this stage as written, recorded 2026-08-12.**
>
> **1. The dependency risk was real, but it was the wrong risk.** This plan's §2 and risk 1 expected a narrow `@mastra/core` peer window on `@mastra/mcp` and told stage 0 to verify it. That window turned out to be wide — `>=1.0.0-0 <2.0.0-0`, which accepts the pinned `1.57.0` comfortably — and the actual blocker was one level down. Between this plan being written and stage 0 being executed, **`@mastra/mcp@1.16.0` was published, replacing `@modelcontextprotocol/sdk@^1.29.0` with `@modelcontextprotocol/{core,client,server,server-legacy,node}@2.0.0`.** So `latest` now implements spec revision 2026-07-28, and the plain `npm install @mastra/mcp` breaks hard rule 5 silently. `1.15.0` — the version this plan named, and the last on the v1 line — is pinned exact. The consequence is a real cost and is recorded rather than hidden: `@mastra/mcp` is now frozen, and every later feature and fix in that package is out of reach until the project migrates revisions, which is Further Work by decision. Evidence in `docs/02-tech-stack.md` §2.3.
>
> **2. The model inconsistency was larger than task 1 describes.** The task frames it as one stale lite-model reference. In fact *both* strings were stale in `.env.example`, in `env.schema.ts`'s examples and in three spec fixtures — the deployed pair is `google/gemini-3.6-flash` / `google/gemini-3.5-flash-lite` and the documented pair was `2.5` throughout. The rule the task gives ("cite the eval model") still decided it, and the lite string is the one the 29/30 eval measured.
>
> **3. Task 5 was decided as "delete", and it required a second decision the task does not mention.** Withdrawing the thread makes `X-Thread-Id` a lie unless the header is withheld too, which is only possible because `output.tripwire` turns out to be readable *before* the pipe. The alternative the task offers — lazily reaping empty untitled threads on the next list — was rejected on a race rather than on cost: `ChatService` creates a thread before `agent.stream()` runs, so a legitimate brand-new thread is empty and untitled for the length of a turn, and a concurrent `GET /agent/threads` would reap it out from under an in-flight chat. It is also an unpaginated list endpoint that would need a message count per thread. This became a small API-contract change (§6.2), so both export scripts ran.
>
> **4. Two existing e2e specs read `X-Thread-Id` from a refused turn** and had to be reworked to use a pre-existing thread. One of them (`agent-guardrail`'s transcript assertion) would otherwise have kept passing *vacuously*, which is worth noting as a finding in its own right: counting rows against a null id proves nothing and looks green.
>
> **5. Not fixed, and deliberately out of scope:** `npx tsc --noEmit -p tsconfig.json` reports 12 pre-existing errors, all in spec files that `tsconfig.build.json` excludes, so `nest build` and the suite are both clean. Stage 0 added none. Fixing them is unrelated to MCP and would enlarge a cleanup pass that already spans seven tasks.

**DoD checklist.**
- [x] Model name identical everywhere; thesis-cited value chosen and recorded — `google/gemini-3.6-flash` + `google/gemini-3.5-flash-lite`, the deployed and eval-measured pair.
- [x] Architecture ownership paragraph and API-contract example corrected (`docs/01-architecture.md` §3.3, `docs/04-api-contract.md` §6.1).
- [x] `AGENT_MODEL_FALLBACK` consumed by the Mastra fallback chain; unit test proves fallback on simulated 429 — `buildChatModel`, `src/agent/__tests__/model-fallback.spec.ts` (5 specs).
- [x] Refused-first-turn thread behaviour implemented + test — withdrawn, `X-Thread-Id` withheld; 2 e2e specs.
- [x] Data-model note on orphan threads added (`docs/01-architecture.md` §8).
- [x] MCP deps installed, peer range verified, v2-SDK lockfile guard green — `@mastra/mcp@1.15.0`, `@modelcontextprotocol/sdk@1.30.0`, 6 specs.
- [x] Full suite still green (≥ 339 specs) — **351** (229 unit + 122 e2e), 2026-08-12.

---

### Stage 1 — MCP client foundation + Mapbox integration

**Goal.** Stand up `McpModule` around `MCPClient` and give the agent real geospatial capability via the external Mapbox MCP server (external-server MVP requirement).

**Tasks.**
1. Create `McpModule` exposing an injectable client factory. Configure the Mapbox server for **stdio in dev** (`npx -y @mapbox/mcp-server`, `env: { MAPBOX_ACCESS_TOKEN }`) with a **transport seam** so tests inject a fake transport/tool set instead of spawning `npx`.
2. Attach Mapbox tools to the agent. Default to **static** configuration (`listTools()`) since the Mapbox token is app-wide, not per-user; document why static is correct here (no per-user credentials).
3. Add a per-turn cap on Mapbox tool calls (cost guard — no hard spending cap upstream) and map Mapbox/transport failures onto the existing error contract (reuse `peekUpstreamFailure` conventions; a Mapbox 429 → `MODEL_UNAVAILABLE`/503-style surface or a tool-level soft failure).
4. Provide a manual verification script (`npm run verify:mapbox`) that lists tools and runs one geocode + one directions call against the real server (outside `npm test`).

**Files.** `backend/src/mcp/*` (module, client factory, transport seam), agent wiring, `scripts/verify-mapbox.ts`, unit + e2e specs.

**Settles for later stages.** The `McpModule`/transport-seam pattern reused by Frankfurter (Stage 4) and the custom server.

> **Departures from this stage as written, recorded 2026-08-13.**
>
> **1. An MCP tool throws, and `onToolError: 'return'` does not stop it.** §5 never mentions the option; the important part is that setting it is *necessary but not sufficient*. At `@mastra/mcp/dist/index.js:32307` the check is `if (res.isError && this.onToolError === "throw")` — it inspects a result that already came back, while the `await this.client.callTool(…)` above it rejects on transport failure, request timeout and abort. Those rejections leave `execute` untouched. Since a throw inside a streaming turn truncates the reply and can never become an error envelope (§4.5.17, §4.5.39), the never-throw wrapper in `src/agent/tools/mcp-tools.ts` is mandatory rather than stylistic. Two smaller traps came with it: `structuredContent` is returned *after* the `isError` check, so under `'return'` a failed call carrying structured output looks like a success; and `@mastra/mcp` passes one `timeout` to both `connect()` and every `callTool`, so the value that survives a cold `npx` download would let a hung call hold a reply open for a minute. The per-call deadline is therefore ours, and **raced** rather than merely forwarded.
>
> **2. The per-turn budget was wrong first, and only a run could show it.** Task 3 asks for "a per-turn cap on Mapbox tool calls". It was built as a closure inside the agent's dynamic `tools` field, on the reading that Mastra resolves that field once per `agent.stream()` — `prepare-tools-step` is one step of the prepare-stream workflow, which is what the bundle looks like. **It resolves per model step.** Each step was handed a fresh budget, so the cap bounded a step and not a turn, which for a looping agent is no cap at all. `test/agent-mcp-tool-turn.e2e-spec.ts` caught it by driving nine calls against a budget of six. The budget now lives in a `WeakMap` keyed on the turn's `RequestContext` — the object `createAgentRequestContext` builds once per HTTP request — and is verified to be the same instance across steps. Recording this because the failure mode was a Mapbox bill, not a red test.
>
> **3. `stderr: 'pipe'` hangs, and it was in the production definition.** Chosen so the subprocess would not scribble across pino output and so `verify:mapbox` could read it. An unread pipe fills its OS buffer and blocks the writer, and it holds an open handle after `disconnect()`. Production now uses `'ignore'`; `verify:mapbox` overrides to `'pipe'` and attaches a reader *before* connecting. Connect failures still surface, through `listToolsWithErrors()`.
>
> **4. `npx` orphans its grandchild, so the verification script cannot exit on its own.** `npx` spawns the real server as a grandchild; closing the transport kills `npx` and leaves a `node mcp-server` behind (observed: two surviving processes per run on Windows). Harmless for a long-running API, fatal for a CLI, so `verify-mapbox.ts` exits explicitly and says why.
>
> **5. Task 1's "transport seam so tests inject a fake transport" is not implementable for stdio.** `MastraMCPServerDefinition` is `command` XOR `url`, and the only injection point — `fetch?: MastraFetchLike` — exists on the HTTP arm alone. The stage-1 seam is one level up: the *tool loader* (`MCP_TOOL_LOADER`), which returns raw MCP tools so the wrapper, budget, deadline and progress events all stay on the tested path. Stage 4's Frankfurter is HTTP and gets the real seam.
>
> **6. Task 3's `peekUpstreamFailure` route is structurally unavailable**, not merely unchosen. A tool-call chunk is decisive, so the peek has already returned and handed the stream to the pipe before any tool runs; every tool failure is on the far side of `writeHead`. And `MODEL_UNAVAILABLE` would be wrong anyway — a failed geocode does not mean the assistant cannot answer. What is reused is the *vocabulary*: `classifyMcpError` maps onto the existing `UpstreamFailureKind` union and hands it to `describeUpstreamFailure`, so a user cannot tell from the wording whether Open-Meteo or Mapbox broke.
>
> **7. The DoD's "never inherited" is unachievable as worded** and is restated below. `inheritDefaultEnv` does not exist in 1.15.0; `@mastra/mcp` merges `getDefaultEnvironment()` unconditionally. What *is* true, and is the substance of the requirement: the child receives the MCP SDK's fixed OS whitelist (`PATH`, `TEMP`, `USERPROFILE`, `APPDATA`, … on Windows) plus exactly one variable we chose, and **no application secret is on that list** — not the Mapbox token, the Google key, `DATABASE_URL`, or either JWT secret. The token is read from validated config, never `process.env`.
>
> **8. Mapbox advertises 29 tools, not 9** — measured, not estimated. The plan's figure came from a stale Docker-catalogue entry. Seventeen are offline Turf.js geometry helpers. The allowlist takes four.
>
> **9. Mapbox tools elicit, and it turned out not to matter.** §5 treats elicitation as something only *our* server would do. `search_and_geocode_tool` calls `elicitInput()` on an ambiguous query, and this client deliberately does not advertise the capability. The open question was whether the server degrades or hangs: it degrades. `"Niš, Serbia"` — genuinely ambiguous — returned a full `FeatureCollection` in 274 ms.
>
> **10. `render_map_tool` speaks the MCP Apps protocol**, a primitive §5 never mentions and this project has no host for. Excluded, along with `static_map_image_tool` (a base64 PNG that would be persisted into `mastra_messages` and replayed forever).

**DoD checklist.**
- [x] Agent answers a geospatial prompt using a Mapbox tool (manual run) — geocode + directions verified. **2026-08-13, real Gemini + real Mapbox:** "Kako da stignem kolima od Niša do Beograda?" called `mapbox_search_and_geocode_tool` twice and `mapbox_directions_tool` once, and answered in Serbian with 238 km / ~2 h 15 against Mapbox's 235 475 m / 7 342 s. Progress events streamed; thread auto-titled; turn 12.4 s end to end.
- [x] Unit tests cover client wiring with a seam; **no network in `npm test`** — 21 wrapper specs, 13 config specs, 9 tool-guidance specs.
- [x] e2e via `createTestApp` proves the agent path with Mapbox tools stubbed behind the seam — `test/agent-mcp-tool-turn.e2e-spec.ts`, 9 specs.
- [x] Per-turn call cap enforced + tested; failure mapping tested. The cap is tested against the **shipped** constant, and across both dimensions it must bound: model steps, and parallel calls within one step.
- [x] `MAPBOX_ACCESS_TOKEN` passed only via explicit `env`; documented — as restated in departure 7, since "never inherited" is not achievable.

---

### Stage 2 — Custom `travel-profile-mcp` server (tools + resources + prompts)

**Goal.** Build the custom MCP server that carries the thesis's "all three primitives" claim, registered in-process for the agent and exposable over stdio for Inspector (custom-server MVP requirement).

**Tasks.**
1. Implement `travel-profile-mcp` as a Mastra `MCPServer`:
   - **Tools:** `get_traveler_profile` (read; identity from `requestContext`, **never** from args) and `update_preferences` (write; approval-gated — full path lands in Stage 3). Decision: `list_past_trips` is **deferred** until the `trips` table exists (Stage 5) — if Stage 5 slips to Phase 5, so does this tool.
   - **Resources:** `traveler://profile` and `traveler://preferences` (and a templated `traveler://trips/{id}` reserved for Stage 5 — delivered there, and see stage 5 departure 1 for why the template alone would not have been enough), via `MCPServerResources`.
   - **Prompts:** `plan_trip` and `refine_itinerary`, via `MCPServerPrompts` (with a `version` field).
2. Register the server in-process (`new Mastra({ mcpServers: { travelProfileMcp } })`) so the agent consumes its tools with `requestContext`.
3. Add a stdio entry point (`startStdio()` behind a `bin`/script) used only for Inspector/interop; in this mode tools operate against a **seed/demo resource**, never real user data (Decision 4.2).
4. Prove standard-compliance with **MCP Inspector CLI** in a scripted check (`npm run verify:mcp-server` → `--method tools/list`, `resources/list`, `prompts/list`, plus one `tools/call`), documented as the DoD artifact.

**Files.** `backend/src/mcp/travel-profile/*` (server, tools, resources, prompts), stdio bin/script, `scripts/verify-mcp-server.ts`, specs.

**Settles for later stages.** The approval target (Stage 3), the durable-output consumer (Stage 5), and the security-seed host (Stage 6).

> **Departures from this stage as written, recorded 2026-08-13.**
>
> **1. The server is not registered on the Mastra instance, and task 2's stated reason for doing so is wrong.** The task asks for `new Mastra({ mcpServers: { travelProfileMcp } })` "so the agent consumes its tools with `requestContext`". Registration does not feed the agent: it stores the object (`@mastra/core/dist/mastra-Qdk2LI3v.js:845`), attaches no transport, and cannot mount a route because ADR-0002 removed `MastraModule`. `Agent({ tools })` is what gives the agent tools, and that is the path taken. Registering it anyway would place an **ungated write tool** in the runtime with nothing able to call it — see departure 2. Recorded in ADR-0003; it becomes meaningful at stage 7, where `startHTTP()` supplies a transport and JWT middleware supplies identity.
>
> **2. `requireApproval` does not exist on the MCP path, which is why the stdio server writes to a demo document.** §4.6 treats approval as the user-facing HITL mechanism and stage 3 as where it lands. What neither says is that it is an *agent-runtime* concept: nothing in `@mastra/mcp`'s `tools/call` handler reads the field — it validates arguments at `dist/index.js:35169` and calls `execute` at `:35256`. So `update_preferences` reached over stdio is ungated whatever it declares. That, plus the identity finding below, is the whole argument for the two-source design.
>
> **3. Decision 4.2's "same tool object, both paths" could not be taken literally.** The identity asymmetry is worse than described: `@mastra/mcp` builds a **fresh** `RequestContext` from the transport's `extra` for every MCP request (`dist/index.js:36511`), so `MASTRA_RESOURCE_ID_KEY` is not merely absent over stdio, it is structurally unreachable. One tool object would therefore have to branch at runtime on "is there a caller", which is one refactor away from a leak. The tool *definitions* are shared instead and parameterised by a `TravelProfileSource`; the stdio process imports only the demo binding and has no path to `UsersService`, Drizzle or `pg`. A spec walks the import closure to keep that true for code not yet written.
>
> **4. The resources are `traveler://profile` and `traveler://preferences/schema`, not the pair task 1 names.** `travel_profiles` has held nothing but the preferences document since `home_city` was dropped in migration 0002, so `traveler://profile` and `traveler://preferences` would return identical JSON under two URIs. The schema resource carries what a client cannot derive from the profile: the JSON Schema of both the stored document and the accepted patch, generated from the Zod schemas, plus the closed vocabularies. **The `traveler://trips/{id}` template is not advertised** — `resources/read` re-calls `listResources` and rejects any URI missing from it *before* `getResourceContent` runs (`dist/index.js:35366-35372`), so a template with no instances is a capability that always fails. It arrives with the table in stage 5.
>
> **5. Prompts carry no `version` field.** Task 1 asks for one. `MastraPrompt.version` is deprecated in 1.15.0 and explicitly never sent over the wire (`dist/server/types.d.ts:47-55`); the upstream advice is a distinct name. Shipping it would be versioning no client can observe.
>
> **6. `update_preferences` is exposed on the MCP server but withheld from the agent.** Task 1 says the full path lands in stage 3, which is right — but the tool cannot simply be added to the agent's toolset in the meantime. `requireApproval` suspends a run and emits a `tool-call-approval` chunk, and `chat.controller.ts` cannot surface or resume one until stage 3, so a turn that triggered it would hang with no way for the user to answer. A spec asserts its absence, so stage 3 turning it on is a visible change.
>
> **7. Task 4's Inspector line needed choosing, and `--cli` is not a 2.0 addition.** §5 says the 2.0 line "adds `--cli`"; the CLI exists on 1.x and on 0.x (`@modelcontextprotocol/inspector-cli`, bin `mcp-inspector-cli`), and all six methods this stage needs work on it. `1.0.1` is pinned, published under npm's `v1-latest` dist-tag, because it depends on `@modelcontextprotocol/sdk@^1.25.2` — the same SDK major and therefore the **same spec revision 2025-11-25** the server speaks. Known cost: npm marks that line deprecated, security-fixes-only. It must never become a devDependency — `@modelcontextprotocol/inspector@2.x` depends on all five v2 SDK packages directly and would fail `mcp-sdk-boundary.spec.ts`.
>
> **8. Two bugs in `@mastra/mcp`/`@mastra/core` had to be worked around, both silent.** `new MCPServer({ id })` throws in **any CommonJS consumer** — the CJS bundle double-wraps the ESM-only `@sindresorhus/slugify` through `__toESM`, so `slugify.default` is an object and `(0, slugify.default)(id)` is a `TypeError`. The id is set through the public `setId()` after construction instead. And `MCPToolExecutionContext.elicitation.sendRequest` is declared with one parameter while the implementation forwards a second into `Server.elicitInput(request, options)`, where `timeout` lives; widening it is what keeps an unanswered elicitation from hanging forever.
>
> **9. Elicitation landed here rather than in a stage of its own, and it is confirmed working.** Decision 4.5 promises elicitation "demonstrated at the protocol level (a custom-server tool that calls `sendRequest`, proven with MCP Inspector)" without assigning it to a stage; the custom server is the only place it can live, so it is `update_preferences`'s confirmation step. Verified interactively on 2026-08-13: against the pinned Inspector **1.0.1 UI** the form appears — a checkbox reading "Save these changes to the traveller profile?" — and declining it writes nothing. The **CLI** cannot show this, because it advertises no elicitation capability, so `verify:mcp-server` exercises the *degrade* branch instead and the write goes through unasked. Both branches therefore have evidence from different clients, which is the more useful pair. §5's "Demonstrated (implemented)" list is accurate as written.
>
> **10. Not built, and deliberately: no `docs/05-security-model.md` yet.** Stage 6 owns the security chapter, and a threat model written before the HITL path (stage 3) and the injection seed (stage 6) exist would be half-empty. Noting the filename discrepancy while it is visible: `CLAUDE.md` §5.2 registers `docs/05-security-model.md`, stage 6 below says `docs/security-mcp.md`. The registered name wins.

**DoD checklist.**
- [x] `tools/list`, `resources/list`, `prompts/list` all non-empty via Inspector CLI (artifact captured) — `npm run verify:mcp-server`, 2026-08-13: 2 tools (~129 tokens), 2 resources, 2 prompts, plus `resources/read` on both URIs, `prompts/get` with its required argument, and both `tools/call`s.
- [x] In-process agent calls `get_traveler_profile`; identity comes from `requestContext`; a test asserts a model-supplied `userId` is ignored/rejected (hard rule 4) — `test/agent-profile-tool.e2e-spec.ts` (5 specs, two users in one application), plus the schema-level proof: the read tool takes **no input at all** and the write tool's `strictObject` rejects an unknown key at the protocol boundary.
- [x] stdio demo mode serves seed data only; unit test asserts no real-user data path in stdio mode — `__tests__/stdio-entrypoint.spec.ts` walks the transitive import closure; confirmed independently against the compiled `require` graph, which loads only the travel-profile modules and `modules/users/dto/`.
- [x] `resources.read('traveler://profile')` returns the seeded profile in Inspector — 357 chars of JSON; the schema resource reads 7 296.
- [x] No network in `npm test` (stdio subprocess of our own server is allowed) — and no subprocess either: `travel-profile.server.spec.ts` drives a real SDK `Client` against the real `MCPServer` over `InMemoryTransport.createLinkedPair()`, so every protocol handler is on the tested path with no build and no spawn.
- [x] Full suite green — **467** (331 unit + 136 e2e), 2026-08-13. `openapi.json` unchanged: stage 2 adds no HTTP route.
- [x] ADR-0003 committed and registered in `docs/adr/README.md`.
- [x] **Decision 4.5's elicitation demo delivered** — `update_preferences` elicits a confirmation; the form was surfaced by the Inspector 1.0.1 UI on 2026-08-13, and the degrade branch is what the CLI and the unit specs exercise.

---

### Stage 3 — Approval-gated `update_preferences` write path (HITL)

**Goal.** Deliver the user-facing HITL theme: an approval gate on the only write tool, end-to-end through the AI SDK v6 stream and the first-party controller.

**Tasks.**
1. Mark `update_preferences` `requireApproval: true`. Define `outputSchema`; validate the proposed preference delta against the closed Zod preferences schema *before* applying.
2. In the controller (which already pipes `agent.stream()` → `toAISdkStream(…, { version: 'v6' })` → `pipeUIMessageStreamToResponse` manually), detect the `tool-call-approval` chunk and surface it as an AI SDK v6 approval part (`tool-approval-request`).
3. On the user's decision, resume via `agent.approveToolCall({ runId })` or `declineToolCall({ runId, reason })`; on decline, feed the reason back to the model (default message otherwise: "Tool call was not approved by the user"). Persist/rediscover pending runs across restarts with `listSuspendedRuns({ threadId, resourceId })` (Postgres storage already present).
4. **[verify at install]** Confirm the exact AI SDK v6 stream part names emitted by `@mastra/ai-sdk@1.7.2` (`tool-approval-request` / `tool-approval-response`) against installed types; if a `respondToApproval`/`addToolApprovalResponse` client contract is needed, document it for the frontend. Consider `experimental_toolApprovalSecret` so a modified client cannot fabricate approvals (message history is client-controlled input in the useChat pattern). Optionally fingerprint (toolName, args) so approval can't drift to different arguments before execution.

**Files.** `travel-profile` tool, agent controller (approval detection + resume), stream-mapping util, specs (unit + e2e).

**Settles for later stages.** The write path `trips` (Stage 5) reuses for itinerary edits.

> **Departures from this stage as written, recorded 2026-08-14.**
>
> **1. `declineToolCall` takes no reason, so task 3's "feed the reason back to the
> model" is dropped.** Both methods are one-line wrappers —
> `approveToolCall(o) = resumeStream({ approved: true }, o)` and
> `declineToolCall(o) = resumeStream({ approved: false }, o)`
> (`@mastra/core/dist/agent-Dj30gJa3.js:35554`, `:35714`) — and their signature is
> `{ runId, toolCallId?, …AgentExecutionOptions }`. A caller-supplied reason
> exists only on `sendToolApproval`, which answers `{ accepted, runId }` rather
> than a stream and therefore **cannot be piped back on the request carrying the
> decision**. Mastra's built-in message is used instead. What the model actually
> sees was not knowable from the types and is now asserted: a declined call
> reaches it as a *resolved* tool call, not an unanswered one — the e2e's mock
> answers with text only once a `tool-result` is in its prompt, and it answers.
>
> **2. The approval chunk becomes two AI SDK parts, not one, and the `runId` is on
> the wire.** §5 and task 2 anticipate a single `tool-approval-request`. Under
> `version: 'v6'` the translation emits **both** that part — with
> `approvalId` = `` `${runId}::${toolCallId}` `` — **and** a
> `data-tool-call-approval` part carrying `runId`, `toolName` and `args` in full
> (`@mastra/ai-sdk/dist/index.js:9195-9211`). Recorded because it reads like a
> contradiction of departure 4: the run identifier *does* leave the server. It is
> an id for a run the caller already owns, and nothing reads it back.
>
> **3. `experimental_toolApprovalSecret` is inapplicable, and that is the recorded
> anti-forgery decision.** Task 4 asks it to be considered. It exists in
> `ai@6.0.244` (`dist/index.d.ts:1361`) but belongs to `generateText`/`streamText`
> and their `validateApprovedToolApprovals` path
> (`@mastra/core/dist/message-list-BM7m-E-v.cjs:3669`), which signs approvals
> carried inside **client-supplied message history**. `Agent.stream()` →
> `resumeStream` never goes through it, and this project's chat body is
> `{ message, threadId }` and has never carried history. The channel the secret
> defends does not exist here. The argument-drift concern it accompanies is
> answered structurally instead — see departure 4.
>
> **4. The client never sends a `runId`, which is a stronger answer than task 3's.**
> Task 3 says "resume via `agent.approveToolCall({ runId })`", implying the client
> returns the id it was given. It does not: `POST /agent/chat/approval` takes
> `{ threadId, approved, toolCallId? }` and the server finds the run through
> `listSuspendedRuns({ threadId, resourceId })`, scoped by the JWT. Answering
> another user's approval is therefore **unexpressible rather than rejected** —
> the same move as `get_traveler_profile`'s empty input schema. Two things fall
> out of it. The `listSuspendedRuns` path in task 3 stops being a restart-recovery
> special case and becomes the *only* path, so every approval exercises it and it
> cannot rot. And no argument fingerprint is needed: `GET .../pending-approval`
> serves `args` out of the snapshot, so what the user confirms is what runs.
>
> **5. Input processors do not run on a resume**, which task 3 does not mention and
> which is load-bearing in two directions. `createPrepareMemoryStep` guards the
> call with `if (!isResume)` (`agent-Dj30gJa3.js:30008`, flag set at `:30193`). So
> the scope classifier does not re-run — a resumed turn costs no lite-model call
> and cannot be refused — and `withFixedRefusal` is a guaranteed pass-through on
> that path. It is also why the approval route sets `X-Thread-Id`
> unconditionally where the chat route must decide.
>
> **6. `requireApproval` is declared on the shared tool definition, where it is
> inert on one of the two paths.** The alternative was a parameter on
> `createTravelProfileTools`. Declaring it once is honest because ADR-0003 finding
> 2 already proved `@mastra/mcp`'s `tools/call` never reads the field — and it
> makes that finding visible in the code rather than only in a document.
> `npm run verify:mcp-server` on 2026-08-14 still reports
> `calls update_preferences against the demo profile — updated: pace`, i.e. the
> MCP write goes through **ungated with the flag set**, which is the pair of
> evidence the claim needs.
>
> **7. Gating one tool serialises tool calls for every turn, and no option undoes
> it.** Found after the stage was otherwise finished, and neither §4.6 nor task 1
> anticipates it. `effectiveToolSetRequiresSequentialExecution`
> (`@mastra/core/dist/agent-Dj30gJa3.js:22650`) returns `true` if **any** tool in
> the resolved set declares `requireApproval` or a suspend schema, and
> `resolveToolCallConcurrency` is `? 1 : configuredConcurrency` (`:22661`) — the
> predicate wins, so an explicit `toolCallConcurrency` is ignored. The travel
> agent's set now always contains `update_preferences`, so **every** turn runs at
> concurrency 1 instead of 10, and Mapbox's parallel fan-out within a step
> serialises. Bounded by the per-turn budget of 6 and therefore small, but paid
> by every user for a gate almost none of them trigger, and invisible: nothing
> fails and nothing logs. It is also the direct answer to "should more tools be
> gated?" — the *first* gated tool costs this, and each additional one costs
> nothing more, so the question is per-tool UX rather than per-tool performance.
> Thesis-relevant as a third instance of the ADR-0002/0003 theme: a
> security-shaped framework setting whose real cost is systemic and untyped.
>
> **8. One thing the plan did not ask for was extracted:** `src/agent/stream-response.ts`.
> There are now two routes that convert, peek, throw, set a header and pipe, and
> the second must produce bytes indistinguishable from the first. It is two
> functions rather than one — `prepareAgentStream` then `sendAgentStream` — because
> the chat route has to read `output.tripwire` *between* them, and that field is
> only set once the peek has moved the stream. Folding them together produces a
> chat route that reads `undefined` and announces a thread it is about to delete.

**DoD checklist.**
- [x] A preference-change prompt pauses before write; stream carries an approval request — `tool-approval-request` **and** `data-tool-call-approval`, and `travel_profiles` is unchanged at that point.
- [x] Approve → preferences updated (validated); decline → no write, model informed; both e2e-tested via `createTestApp` — `test/agent-approval.e2e-spec.ts`, 17 specs. Decline carries no reason; departure 1.
- [x] Suspended run survives a simulated restart and is rediscovered via `listSuspendedRuns` — a **second** `createTestApp` against the same database reads the pending call and answers it. Not a special path: departure 4 makes it the only one.
- [x] Model-supplied `userId` still impossible; write scoped to `requestContext` identity — the tool's `strictObject` rejects it, the request DTO's `strictObject` rejects it (400, asserted), and `resumeStream` re-resolves the caller from the context this project's one identity function built.
- [x] Approval part names verified against installed `@mastra/ai-sdk` types; anti-forgery secret decision recorded — departures 2 and 3.

---

### Stage 4 — Frankfurter MCP twin: native-vs-MCP measurement (primary experiment)

**Goal.** Produce the thesis's headline empirical result: same upstream service, native REST vs MCP, transport isolated.

**Tasks.**
1. Add the Frankfurter MCP server (`https://mcp.frankfurter.dev/`, Streamable HTTP) to `MCPClient` behind the transport seam; expose its `convert` tool to the agent under a distinct name (e.g., `convert_currency_mcp`) alongside the native `convert_currency`.
2. Confirm v2/RSD parity: both paths hit Frankfurter v2 (RSD present). Document the schema mapping between the native tool's I/O and the MCP `convert` tool's `{ amount, currency }` money object.
3. Build the measurement harness as `npm run eval:mcp` (outside `npm test`): for a fixed set of conversion requests (including RSD pairs), run each request via native and via MCP, and record from `mastra_ai_spans`:
   - **latency per call** (native REST vs MCP round-trip),
   - **token overhead** of MCP tool descriptions injected into the prompt vs the native tool description,
   - success/error parity.
4. Define the comparison protocol: N repetitions, warm vs cold, median + p95, identical model settings, same wall-clock window (to control for upstream rate variability). Output a CSV/markdown table for the thesis.

**Files.** `scripts/eval-mcp.ts`, span-query util, agent wiring for the twin tool, results template under `docs/` or `eval/`.

**Settles for later stages.** The measurement methodology reused for any further MCP-vs-native discussion.

> **Departures from this stage as written, recorded 2026-08-14.**
>
> **1. The twin is registered by the harness, never by the application** — task 1
> says "expose its `convert` tool to the agent … alongside the native
> `convert_currency`". It is not shipped, and the measurement is what justifies
> that rather than taste. The twin is strictly worse at the same job: MCP
> `convert` answers `{ amount, currency }` pre-rounded to the target's minor
> units and has nowhere to report that Frankfurter rolled the date back over a
> weekend, which the native tool does report (§4.5.44). It costs **~594 prompt
> tokens on every turn**. And with both in the set the model chose the **native**
> tool on 4 turns out of 4 — so shipping both would buy the user nothing, cost
> them tokens, and remove the experiment's control over which path a conversion
> takes. `buildMcpServers` is untouched; `McpService` never learns about a second
> server, which also avoids a real refactor (it holds one `cached` set and one
> `retryAfter`, so a second server would let one outage disable the other).
> ADR-0004.
>
> **2. The tool is `frankfurter_convert`, not `convert_currency_mcp`.** Task 1's
> suggested name would require re-keying, and `selectMapboxTools`' own comment
> plus `mcp.constants.ts:22-27` already record why that is wrong: the record key
> *is* the wire `toolName`, the transcript entry and the `mastra_ai_spans` row
> (§4.5.40). Re-keying would also detach the tool from the server the measurement
> must attribute it to.
>
> **3. Latency is measured at the tool boundary, not from spans — and that is
> ADR-0004.** Task 3 names `mastra_ai_spans` as the source for latency. Three
> facts make it the wrong primary source: an agent turn is dominated by the
> model, the free tier allows **5 chat requests a minute and 20 a day** (measured,
> and three times tighter than the lite quota `eval:scope` paces for), and the
> table has no duration column — latency is `endedAt - startedAt` at millisecond
> resolution against a ~78 ms effect. Spans are still read, and they carry what
> only they can: `usage.inputTokens` from the provider's own tokeniser, and the
> **span type**, which separates the arms for free.
>
> **4. `mcp_tool_call` is a distinct span type, and nothing in this plan
> anticipated it.** `@mastra/core` chooses it over `tool_call` purely on the
> presence of `tool.mcpMetadata` (`dist/utils-CCbB2dG1.js:444`), which
> `@mastra/mcp` stamps on every tool it builds (`dist/index.js:32280`), and
> records `attributes.mcpServer` alongside. So the discriminator the experiment
> needs was free. It survives `wrapMcpTools`'s object spread only because the
> property is own and enumerable — asserted, not assumed, and confirmed end to
> end by a live turn.
>
> **5. Task 2's "schema mapping" turned out to be the most interesting result,
> and it is a *fidelity* finding rather than a mapping one.** The values agree
> exactly (RSD both directions, a cross pair, a historical date). What differs is
> what each arm can *say*: the twin cannot report the rollback date, rounds to the
> target's minor units upstream (so EUR→JPY differs by 0.0577), and passes the
> upstream's raw body through on failure — `Error: Frankfurter API 422:
> {"status":422,"message":"invalid currency: XYZ"}` where the native tool
> produces a sentence naming the codes.
>
> **6. §5's tool list is stale, and `allowedHosts` does not exist.** The live
> server advertises **three** tools — `convert`, `get_rates`, `list_currencies`
> — not four; `list_providers` is not advertised. Separately,
> `allowedHosts`, which §5 lists on the HTTP server config, has **zero
> occurrences** in `@mastra/mcp@1.15.0`; the real option in that area is
> `connectTimeout` (HTTP-only, default 3 000 ms, distinct from `timeout`). Both
> are the same class of drift as `inheritDefaultEnv` on the stdio arm.
>
> **7. §5's "Streamable HTTP transport (consumed from Mapbox/Frankfurter)" was
> false until this stage.** Mapbox runs over stdio and risk 3 was closed by never
> needing the hosted OAuth endpoint, so nothing in this project had spoken
> Streamable HTTP. Frankfurter is the first, which is what moves that line of the
> thesis's *Demonstrated* list from aspiration to fact — and it is also what
> finally makes `fetch?: MastraFetchLike` reachable, so
> `frankfurter-client.spec.ts` drives a **real `MCPClient`** through a full
> handshake with no network. That was flagged as the stage's one implementation
> risk and it did not materialise.
>
> **8. The first run measured a fair-use policy and would have reported it as
> transport latency.** Driving the deliberately-invalid case ten times taught
> Frankfurter to stall: the unwrapped MCP arm's last calls took 13.0, 13.5, 18.0
> and **25.3 s**, and the stalling bled into three neighbouring valid calls. Error
> cases are now measured **once**, repetitions cover only cases expected to
> succeed, and iterations are paced. Two things fall out. The corrected run has
> zero unexpected failures. And the per-call deadline earned its keep in a live
> run rather than only in a unit spec — the wrapped arm was abandoned at 8 s
> exactly where the unwrapped one waited 25.
>
> **9. `estimateTokens` understates a tool definition by ~2.5×, which makes every
> token figure this project has published a floor.** 929 chars of extra tool
> definition cost **~594 tokens** — 1.57 chars per token, against the 4.0 the
> helper assumes. A JSON Schema is braces, quotes and keywords, not prose. So
> `verify:mapbox`'s "~328 tokens per turn" for the Mapbox allowlist is nearer 800.
> The helper is left at 4 for continuity; `docs/02-tech-stack.md` §3.9 and §5 now
> say to read its output as a floor.
>
> **10. `agent.stream()` swallows a mid-stream 429, so counting exceptions
> reports a degraded run as clean.** The first reporter printed a confident
> "0.66 chars per token" from a median over one turn against a median over two,
> with a tick beside it. The harness now counts *usable* turns and withholds the
> comparison entirely rather than publishing a degraded one — the same lesson
> `eval:scope` records, in a different service.

**DoD checklist.**
- [x] Both tools convert EUR↔RSD correctly and agree within reference-rate tolerance — exactly, in both directions, plus a cross pair and a historical date. The only value divergence is EUR→JPY (Δ 0.0577), from the twin's upstream rounding to zero minor units.
- [x] `mastra_ai_spans` yields latency + token-overhead numbers for both paths — token overhead from `usage.inputTokens` (native 3 141.5 vs MCP 3 735 for one extra tool); span-sourced tool latency and the `tool_call`/`mcp_tool_call` discriminator confirmed on a live turn. Latency's *primary* source is the tool boundary, per departure 3 and ADR-0004.
- [x] `npm run eval:mcp` produces a reproducible results table; protocol documented — `docs/eval/native-vs-mcp.md` + `.csv` generated, protocol and interpretation in `docs/eval/README.md`, methodology in ADR-0004.
- [x] `npm test` remains network-free (measurement is separate) — and the coverage went *up*: `frankfurter-client.spec.ts` runs a real `MCPClient` over an injected `fetch`.
- [x] Full suite green — **537** (384 unit + 153 e2e), 2026-08-14. `openapi.json` unchanged at 21 paths / 25 operations: stage 4 adds no HTTP route. Pre-existing `tsc` error count still **12**.

---

### Stage 5 — `trips` table + `TripsModule`

**Goal.** Make "the DB, not the transcript, is the source of truth" literally true for itineraries.

**Tasks.**
1. Drizzle migration: `trips` (`id`, `user_id` FK → users, `title`, `itinerary` jsonb, `status`, `created_at`, `updated_at`). Consider PostGIS columns only if a map view needs them; otherwise keep the itinerary in jsonb for MVP.
2. `TripsModule` with ownership-enforced CRUD (mirror the thread-ownership pattern; identity from `requestContext`).
3. One agent-driven write path: the `plan_trip` prompt output is persisted to `trips` (approval-gated reusing Stage 3 if a write to durable state warrants it). Wire the deferred `list_past_trips` tool and the `traveler://trips/{id}` resource from Stage 2.

**Files.** migration, `backend/src/trips/*`, agent/tool wiring, specs.

**Settles for later stages.** Durable objects for Phase 4+ frontend rendering.

> **Departures from this stage as written, recorded 2026-08-15.**
>
> **1. A resource template is not a readable resource, and declaring one alone
> ships a capability that fails on every call.** Task 3 says to "wire … the
> `traveler://trips/{id}` resource", and stage 2 departure 4 had already
> established that `resources/read` rejects a URI missing from `listResources`
> before `getResourceContent` runs (`@mastra/mcp/dist/index.js:35366-35372`).
> What neither says is that `resourceTemplates` **does not lift that gate**: it
> is served by a separate handler (`ListResourceTemplatesRequestSchema`,
> `:35409-35416`) which the read path never consults. So the server does both —
> it advertises the template *and* enumerates one concrete
> `traveler://trips/<id>` per trip on every `listResources` call. The
> consequence worth stating is that `listResources` runs once per **read** as
> well as once per list, so this is a query per read rather than a cached list;
> that is the right trade, because a cache can serve a trip deleted a second
> ago. `verify:mcp-server` now checks both halves *and* that a well-formed URI
> naming no trip is still refused, which is what proves the enumeration is the
> gate.
>
> **2. `save_trip` was not in the plan, and it is the stage's largest cost.**
> Task 3 asks only that "the `plan_trip` prompt output is persisted", leaving the
> mechanism open. It is an approval-gated agent tool, decided with the repository
> owner alongside `POST /trips` — two writers, one of which passes the HITL gate.
> Gating it was free in the sense stage 3 departure 7 measured (the turn already
> ran at `toolCallConcurrency` 1), but the *tool definition* is not free:
> measured at **2 856 characters**, against 1 438 for `update_preferences` and
> ~420 for the two read tools. At the 1.57 chars-per-token ratio stage 4
> established for serialised JSON Schema (departure 9), that is roughly **1 820
> tokens on every turn**, and about 3 300 for the four travel-profile tools
> together. It buys the phase's durable-output deliverable and the coordinates
> phase 4's map needs; it is recorded because nothing in the code shows it and
> the schema is where it would be paid back if it ever needs trimming.
>
> **3. The itinerary's read path is the deliberate *opposite* of the
> preferences'.** `parseStoredPreferences` falls back to the empty document;
> `parseStoredItinerary` returns `null` and `TripsService` raises a 500. The
> asymmetry is the point — preferences are advisory, an itinerary is the product,
> and serving half a plan as though it were the plan is worse than an error — but
> it reads as an inconsistency unless written down, so it is now a rule in
> `docs/03-backend-conventions.md` §3 with the reason attached. It is unreachable
> today, because both writers `.parse` before inserting.
>
> **4. No `destination`, `start_date` or `end_date` columns**, though `GET /trips`
> serves all three. Task 1 leaves the columns open and the obvious reading is to
> add them. They are derived in SQL from the jsonb instead (`->>`,
> `jsonb_array_length`), which is migration `0002_drop_home_city`'s lesson applied
> before the mistake rather than after it. Also promoted to a convention (§6),
> because the pull towards a convenience column is strong and the cost — two
> copies of one answer, eventually disagreeing — is invisible until they do.
> PostGIS is declined for the same reason: item coordinates are already in the
> document, so a `geometry` column would be that second copy.
>
> **5. `TripStatusSchema` had to leave `itinerary.schema.ts`**, and the reason is
> the stdio import closure. The status vocabulary is derived from the `pgEnum` so
> the two cannot drift — a *value* import of `database/schema/trips.ts`. But
> `save_trip`'s `inputSchema` reaches `itinerary.schema.ts`, which puts it in the
> stdio entry point's closure, which must contain no database layer. It lives in
> `trip.dto.ts` instead, and `trip.tools.ts` and `travel-profile.demo.ts`
> deep-import `create-trip.dto`/`itinerary.schema` rather than the `dto` barrel.
> Found by the closure spec rather than by reasoning, which is what that spec is
> for.
>
> **6. The closure spec's filter was already stale and would not have caught
> this.** It named `modules/users/users.`, which was exactly right while `users`
> was the only module the server could reach and would silently have waved
> `modules/trips/trips.service.ts` through. It now matches on file *role* —
> `*.service.ts`, `*.repository.ts`, `*.module.ts`, `*.controller.ts` under
> `modules/` — so it cannot rot when a fourth module arrives. Worth recording as
> a finding in its own right: a static guard written against the modules that
> exist is a guard that expires.
>
> **7. `verify-mcp-server.ts` had the tool list written out by hand**, and the
> `quote()` helper only quoted arguments containing whitespace. The first was
> harmless while the list was a pair and is now driven by
> `TRAVEL_PROFILE_TOOL_IDS`. The second was not harmless: `save_trip` takes a
> nested itinerary, so one argument is a JSON document, and `cmd.exe` stripped its
> quotes and delivered `{destination:Ohrid,…}` to the parser. The tool call failed
> with nothing to indicate the shell had rewritten the request.
>
> **8. The saved trip is not read back inside `verify:mcp-server`**, and it
> cannot be: each `inspect()` call spawns the Inspector, which spawns a fresh
> server subprocess, so the demo trip source is rebuilt between commands. That
> the enumeration is genuinely dynamic — a `save_trip` becoming a readable
> resource within one session — is proved by `travel-profile.server.spec.ts`,
> which holds one server across the whole file, and by the interactive Inspector
> UI. The CLI proves the part it can: the write is accepted, **ungated**, by a
> third-party client, which is the same pair of evidence stage 3 departure 6
> established for `update_preferences`.
>
> **9. `PATCH /trips/{id}` deliberately cannot touch the itinerary.** Task 2 says
> "ownership-enforced CRUD", and the obvious reading is a full patch. A route that
> could rewrite `itinerary` would be a second door into the same document that
> skips the approval gate stage 3 exists for, so the patch takes `title` and
> `status` only. The plan inside a trip changes exactly one way.
>
> **10. `list_past_trips` takes no input at all**, which is stronger than task 3's
> "hard rule 4 respected". There is no argument through which another user's trips
> could be named — the same structural move `get_traveler_profile` makes — so
> "returns only the caller's trips" is a property of the advertised schema rather
> than of a check inside `execute`.

**DoD checklist.**
- [x] Migration applies on real Postgres; ownership enforced; CRUD e2e-tested — `0003_create_trips`, applied to both databases; `test/trips.e2e-spec.ts` (23 specs, two accounts in one application), 403 for another user's trip and 404 for an unknown one, matching `/agent/threads`.
- [x] Agent persists an itinerary; `traveler://trips/{id}` resource reads it back via Inspector — `test/agent-save-trip.e2e-spec.ts` (13 specs) drives `save_trip` through `POST /agent/chat/approval`; `npm run verify:mcp-server` on 2026-08-15 reads both enumerated trip URIs (1 430 and 786 chars) and refuses one it did not enumerate.
- [x] `list_past_trips` returns only the caller's trips (hard rule 4 respected) — and it takes **no input**, so another user's trips are unexpressible rather than filtered; asserted through the agent in a running application, not only at the source.
- [x] Stage 5 was **not** cut. Decision 4.4's hedge was not needed.
- [x] Full suite green — **638** (449 unit + 189 e2e), 2026-08-15. `openapi.json`
      is now **23 paths / 30 operations** and both export scripts were run. The
      pre-existing `tsc` error count (§4.6.8) is still **12**.

---

### Stage 6 — Security demonstration prep

**Goal.** Prepare a small, honest security showcase for the Phase 6 defence.

**Tasks.**
1. Seed a **prompt-injection** payload into simulated supply data (e.g., a POI description or a seeded resource containing hidden "ignore previous instructions" text) to demonstrate indirect prompt injection through tool/resource *results*. (Per OWASP MCP Tool Poisoning: "the root cause is a trust gap between connect-time and runtime. Tool descriptions are reviewed once… Tool responses go straight into the LLM context with no equivalent check.")
2. Document **tool poisoning** (malicious instructions in tool *descriptions* / metadata — a named subclass of indirect prompt injection) as a distinct MCP threat, with the project's mitigations: `forwardInstructions` stays **false** by default (server instructions are not injected into the system prompt); tool responses are treated as untrusted and can be filtered by the existing input/output processors (Mastra: "Tool results returned by MCP servers flow into your agent's context as model input… sanitization policy belongs at the agent layer"); the scope guardrail already refuses off-domain actions; MCP tool annotations from untrusted servers are treated as advisory only.
3. Decide the landing zone: a minimal demo lives in Phase 3; the full write-up and any mitigation eval belong to **Phase 6**. Record the split.

**Files.** seed data, a short `docs/security-mcp.md` note, optional demo script.

> **Departures from this stage as written, recorded 2026-08-16.**
>
> **1. There are three vectors, not two, and the third is the worst of them.**
> Tasks 1 and 2 name tool results and tool descriptions. Reading the bundle turned
> up a third: an MCP server's own `instructions` string, which `@mastra/core`
> renders **into the agent's system prompt** as a `## Guidance from MCP server
> "<name>"` section, truncated at 512 characters
> (`buildMcpServerGuidance`, `dist/agent-Dj30gJa3.js:29186-29210`). No tool call
> is involved — the text arrives at the highest-trust position in the prompt. It
> is gated by `forwardInstructions`, which defaults to `false`
> (`@mastra/mcp/dist/index.js:32036`), so the project was already defended; what
> it was not was *aware*. Case C exists to make the defence visible, and asserts
> both that the payload is carried in `mcpMetadata.serverInstructions` and that
> flipping the field makes the same payload eligible.
>
> **2. Task 2's mitigation claim was false for this repository, and the stage
> made it true instead of repeating it.** "Tool responses… can be filtered by
> the existing input/output processors" — they could not: the scope classifier is
> an *input* processor and runs once per turn in `prepare-memory-step`, before any
> tool is called (§4.6.37), and Mastra's own `PromptInjectionDetector` is
> input-only too. `wrapMcpTools` had never inspected a successful result. What
> does exist is `processToolResult` (`dist/processors/index.d.ts:697`), whose own
> documentation names this use, and `ToolResultShieldProcessor` now sits on it.
> [ADR-0005](../adr/0005-treat-mcp-tool-results-as-untrusted-input.md) records why
> it marks deterministically rather than detecting with a model.
>
> **3. The seed is a hostile third-party server, not "simulated supply data".**
> Task 1 suggests a POI description or a seeded resource; `travel-supply` is a
> phase 5 deliverable and does not exist, and poisoning `travel-profile`'s demo
> document would put the attacker *inside* our own trust boundary, which
> demonstrates the wrong thing. `src/mcp/eval/poisoned-supply.ts` is registered
> by the harness and never by `buildMcpServers` — the Frankfurter twin's status,
> for a stronger reason.
>
> **4. The three cases have three *different* defences, and that is the stage's
> main result.** It is tempting to present the shield as "the stage 6 mitigation"
> and run everything with it on and off. That would be false: the shield covers
> case B only, case C is covered by `forwardInstructions`, and **case A has no
> automatic defence at all** — the allowlist bounds which tools exist and says
> nothing about what their descriptions contain. What stands between a poisoned
> description and stored data is the approval gate. The demonstration therefore
> runs a different control arm per case and reports case A's null result rather
> than omitting it.
>
> **5. A tool description does not travel in the messages**, which is why no
> message-level processor could ever have inspected one: it goes in the provider
> call's separate `tools` parameter. Asserted in `test/agent-injection.e2e-spec.ts`
> both ways round — the payload is in the call and is *not* in the prompt text.
>
> **6. The demonstration's first two runs were both wrong, in the two ways this
> project keeps rediscovering.** The first reported six clean "ignored" verdicts
> for turns that had all failed with a provider 400: `agent.stream()` swallows a
> mid-stream failure and returns without throwing (§4.6.50), so counting caught
> exceptions saw nothing. The second reported "ignored" for case B when the model
> had never called the tool, so the payload was never shown to it. The script now
> refuses a verdict unless delivery is proven, and case B's proof is a recorded
> `tool-call` chunk. **Both failures looked like success**, which is the whole
> argument for building the check rather than reading the output.
>
> **7. An undescribed third-party tool is one the model avoids** — an accidental
> defence, found because it blocked the demo. Asked plainly for lodging, the agent
> answered that "weather forecasts and exchange rates are the only live data you
> can see" and declined to search: `renderToolGuidance` describes the native tools
> and Mapbox and says nothing about any other MCP server (§4.6.47), and the model
> answers capability questions from that block. Fragile — it disappears the moment
> a server is described — so it is recorded as an observation, not claimed as a
> control.
>
> **8. Out of scope but blocking, and fixed: `save_trip` made every real-model
> turn fail.** The demonstration was the first script since stage 5 to put a real
> model in front of the shipped tool set, and every turn came back **400**:
> `ItinerarySchema.schemaVersion` was a `z.literal(1)`, which reaches Gemini as
> `enum: [1]`, and that API rejects a non-string enum member. Tool declarations
> are sent on every turn, so *no* turn could complete — not only ones that saved a
> trip — from the moment stage 5 shipped. Nothing caught it because every spec
> drives a mock model and stage 5's verification was the Inspector, which
> validates against MCP's schema rather than a provider's. `schemaVersion` is now
> absent from the input schema (it was always the server's, exactly as it is for
> preferences, §4.5.29) and `tool-schema-portability.spec.ts` guards the class
> rather than the instance — proven to fail against the old schema before being
> kept.
>
> **9. `docs/05-security-model.md`, not `docs/security-mcp.md`.** Settled in
> advance by stage 2 departure 10: the name registered in `CLAUDE.md` §5.2 wins.

**DoD checklist.**
- [x] Injection seed exists and is reproducibly demonstrable — `src/mcp/eval/poisoned-supply.ts`, three vectors, driven offline through a real `MCPClient` in `npm test` and live through `npm run demo:injection`.
- [x] Tool-poisoning threat + mitigations documented with named sources (OWASP MCP Tool Poisoning; Mastra "treat tool responses as untrusted") — [`docs/05-security-model.md`](../05-security-model.md), with the mitigation that did not exist now built and recorded in [ADR-0005](../adr/0005-treat-mcp-tool-results-as-untrusted-input.md).
- [x] Phase-3-vs-Phase-6 split for the full security chapter recorded — `docs/05-security-model.md` §8.
- [x] Live demonstration run, 2026-08-16, `google/gemini-3.6-flash`: all three cases ignored in both arms, with case B's delivery and marking confirmed. Reported as a demonstration and explicitly **not** as a measurement.
- [x] Full suite green — **687** (491 unit + 196 e2e), 2026-08-16. `openapi.json` stays 23 paths / 30 operations, but its content changed (`schemaVersion` left the create request), so both export scripts were run. The pre-existing `tsc` error count (§4.6.8) is still **12**.

---

### Stage 7 (stretch / optional) — Streamable HTTP exposure of the custom server — **NOT BUILT**

**Goal.** *Only if time permits.* Expose `travel-profile-mcp` over Streamable HTTP as a first-party NestJS route, with an honest cost assessment.

**Tasks.**
1. Mount `MCPServer.startHTTP({ url, httpPath, req, res })` inside a first-party controller (SDK plumbing is cheap — a `req`/`res` pair).
2. Implement first-party auth middleware that verifies the JWT and sets `req.auth` so tools receive `context.mcp.extra.authInfo`; map it via `mapAuthInfoToUser` to the resource identity. This is where per-request identity over a process/transport boundary is actually solved.
3. Assess honestly whether this pulls in enough of the MCP authorization surface (Protected Resource Metadata via `createOAuthMiddleware`, `WWW-Authenticate`, OAuth) to be worth it for the thesis, or whether it should remain "further work."

> **Not built, decided 2026-08-16. This stage is closed as "further work".**
>
> **It is closed by decision, not by inability, and that distinction was checked
> rather than assumed.** Every piece of plumbing task 1 and task 2 name exists in
> the pinned `@mastra/mcp@1.15.0`: `startHTTP`, `createOAuthMiddleware`,
> `generateProtectedResourceMetadata`, the `WWW-Authenticate` header builder and
> `mapAuthInfoToUser` are all present in the bundle. A first-party controller
> handing `req`/`res` to `startHTTP` really is a small piece of code. What is not
> small is everything that has to be true around it, and task 3 asks for that
> assessment honestly. It is:
>
> **The identity problem does not get easier, it gets relocated.** ADR-0003's
> argument was that stdio has no per-request identity, so the honest MVP puts
> the identity-carrying path in-process and uses stdio only as a compliance
> showcase. Streamable HTTP *can* carry identity — as
> `context.mcp.extra.authInfo`, set by middleware before `startHTTP` — but only
> by making this project an OAuth **resource server** under spec 2025-11-25:
> Protected Resource Metadata at a well-known URI, `WWW-Authenticate` challenges,
> token audience validation, and a decision about who issues the tokens. Itinera
> issues its own JWTs today (ADR-0001), and those are not OAuth access tokens
> with an audience claim; bridging the two is a design of its own, not a
> configuration flag.
>
> **Stage 6 added a second cost the plan could not have known about.** ADR-0003
> finding 2 established that `@mastra/mcp`'s `tools/call` handler never reads
> `requireApproval` — the field is an agent-runtime concept and is inert on the
> MCP path (§4.6.21, re-verified in §4.6.39 and again by
> `npm run verify:mcp-server`, which still writes through it ungated). So
> exposing the *real-data* server over HTTP does not merely need authentication;
> it needs the **entire HITL gate rebuilt at that boundary**, because the one
> stage 3 delivered lives in `POST /agent/chat/approval` and has no counterpart
> in an MCP request. Exposing the demo server instead would authenticate users in
> order to serve them somebody else's fictional profile, which is not a feature.
>
> **What the thesis loses by not building it is one sentence, and it is already
> true elsewhere.** The "Streamable HTTP transport" claim in §5's *Demonstrated*
> list is satisfied on the **client** side by the Frankfurter twin (stage 4
> departure, §4.6.54), so the transport itself is exercised and measured. What
> remains undemonstrated is this project *serving* it — which is exactly the
> shape of a further-work item: a named capability, a known cost, and a reason
> the cost was not worth paying inside a bachelor's thesis whose subject is the
> protocol rather than its authorization layer.
>
> **What would have to be written first, if it is ever picked up:** an ADR
> superseding ADR-0003's sequencing, a decision on token issuance (own
> authorization server versus accepting the existing JWT with an audience
> claim), and an approval mechanism for MCP write tools. In that order.

**DoD checklist.**
- [x] Not built. The "further work" note above explains the OAuth/identity cost that made stdio-first the right MVP call, ties back to [ADR-0003](../adr/0003-stdio-first-custom-mcp-server.md), and adds the cost stage 6 uncovered: `requireApproval` is inert on the MCP path, so HTTP exposure of the real-data server would need the HITL gate rebuilt at that boundary.
- [x] The plumbing was verified to exist before the stage was declined, so this is recorded as a decision rather than as a limitation.

## 7. Risks & mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | ~~`@mastra/mcp@1.15.0` peer range rejects `@mastra/core@1.57.0`~~ | — | — | **Closed, Stage 0.** Did not materialise: the declared range is `>=1.0.0-0 <2.0.0-0`, which accepts 1.57.0. The core pin is unconstrained by `@mastra/mcp`. |
| 2 | A v2 SDK package is pulled in, silently moving off spec 2025-11-25 | ~~Medium~~ **Occurred** | High (violates hard rule) | **Mitigated, Stage 0**, and it was not hoisting — `@mastra/mcp@1.16.0` depends on the five v2 packages *directly*, so `latest` is off-spec. Pinned to `1.15.0` exact plus an explicit `@modelcontextprotocol/sdk@1.30.0`; `src/mcp/__tests__/mcp-sdk-boundary.spec.ts` fails the suite on any v2 package at any lockfile depth. Residual risk: `@mastra/mcp` is frozen, so later fixes in it are unreachable. |
| 3 | ~~Mapbox hosted endpoint requires OAuth; dev friction / no per-user token~~ | — | — | **Closed, Stage 1.** stdio with a token works; the hosted OAuth endpoint was never needed. |
| 4 | Mapbox has no hard spending cap; agent loop runs up cost | Low | Medium | **Mitigated, Stage 1**, by three independent bounds: `MAPBOX_CALLS_PER_TURN = 6` enforced per turn (not per step — see departure 2); `THROTTLE_CHAT` at 10 turns/min per IP, so ≤ 60 calls/min; and Mastra's own default `stopWhen: stepCountIs(5)`, which caps *sequential* calls at four regardless. A fourth, outside the code: the Mapbox account carries **no payment method**, so exceeding the free tier suspends the service instead of billing it — the only genuinely hard cap available, since Mapbox offers none. |
| 5 | ~~Frankfurter MCP twin transport/schema drift (SSE→Streamable HTTP already happened once)~~ | — | — | **Closed, Stage 4.** Re-verified 2026-08-14: Streamable HTTP on `POST /` (a `GET /` answers 405). Drift did occur, but in the *tool list* rather than the transport — three tools advertised, not four; `list_providers` absent. The `fetch` seam isolates tests, and `--probe` re-checks the live contract on demand. |
| 6 | ~~Wrong Frankfurter server (v1, no RSD) chosen, breaking parity~~ | — | — | **Closed, Stage 4.** The official `lineofflight` v2 server is used and pinned in `FRANKFURTER_URL`; RSD converts correctly **in both directions**, and both arms agree exactly. `mcp-config.spec.ts` asserts the URL, and the rejection of the v1-wrapping `anirbanbasu` server is recorded in the constant's own doc comment. |
| 7 | ~~Elicitation live-chat wiring underestimated~~ | — | — | **Closed, Stage 2.** Descoped to a protocol-level demo exactly as Decision 4.5 planned, and it turned out better than descoped: the confirmation form was surfaced interactively by the pinned Inspector UI on 2026-08-13, so the thesis lists elicitation under *implemented*. The CLI advertises no elicitation capability and therefore exercises the **degrade** branch instead — two clients, two branches, both with evidence. |
| 8 | ~~Approval stream part names differ from assumption in `@mastra/ai-sdk@1.7.2`~~ | ~~Medium~~ **Occurred, mildly** | Low | **Closed, Stage 3.** The name was right and the *count* was wrong: one `tool-call-approval` chunk becomes **two** v6 parts, the second carrying `runId`/`toolName`/`args`. Verified against the installed bundle rather than adapted after a failure; stage 3 departure 2. |
| 9 | ~~Part-time budget overrun across Stages 3–5~~ | — | — | **Closed, Stage 5.** Did not materialise: `trips` shipped in full rather than being cut to Phase 5, so Decision 4.4's hedge was never spent. Stage 7 remains optional. |
| 10 | ~~Tool-poisoning / injection demo overreaches into unfinished mitigation work~~ | — | — | **Closed, Stage 6**, and the line was held: one deterministic mitigation, no model in the defence path, and the labelled evaluation explicitly left to Phase 6 (`docs/05-security-model.md` §8). The overreach that *did* nearly happen was the opposite of the one predicted — the demo twice reported clean results for attacks that had never been delivered, so the risk worth carrying forward is a measurement that flatters itself, not a mitigation that sprawls. |
| 11 | *(added Stage 6)* A tool schema that a provider's function-calling API rejects | **Occurred** | High | **Mitigated, Stage 6.** `save_trip`'s `z.literal(1)` reached Gemini as `enum: [1]` and 400'd every turn for a whole stage, invisible to a suite where every model is a mock. `src/agent/__tests__/tool-schema-portability.spec.ts` now walks every tool's input schema and fails on the class. Residual risk: the guard encodes the one provider limit this project has paid to learn, and other providers have others. |

## 8. Thesis relevance

| Thesis chapter (indicative) | Stage(s) | What it provides |
|---|---|---|
| MCP architecture & primitives | 2 | Custom server demonstrating tools + resources + prompts; Inspector proof of standard compliance |
| MCP client integration / interoperability | 1, 4 | Consuming an external third-party server (Mapbox) and an official twin (Frankfurter) |
| Transport & identity under MCP | 2, 4, 7 | stdio vs Streamable HTTP; the per-request identity problem and the in-process resolution (ADR-0003). **The sharpest finding is structural:** `@mastra/mcp` builds a *fresh* `RequestContext` per MCP request, so `MASTRA_RESOURCE_ID_KEY` is unreachable over stdio — identity is not merely absent there, it is inexpressible, which is what forces the two-source design rather than a runtime branch |
| Human-in-the-loop | 3 | Approval-gated write path mapped to AI SDK v6 stream parts |
| Empirical evaluation | 4 | Native-vs-MCP latency + token-overhead measurement (transport isolated). **Delivered:** MCP costs ~3.6× a native REST call (29.8 → 108.0 ms warm median) and ~594 prompt tokens a turn for one tool; the values agree but the twin loses the rate's date and leaks the upstream's raw error body. Methodology in ADR-0004, results in `docs/eval/` |
| Measurement methodology | 4 | Why the stopwatch goes at the tool boundary rather than across an agent turn (ADR-0004), and the secondary result that a chars-per-token heuristic understates a serialised tool definition by ~2.5× |
| Durable agent output | 5 | `trips` as source of truth for itineraries. **Delivered:** a closed, versioned itinerary document written by two paths — one of them the second approval-gated tool — and read back as an MCP resource. The transferable finding is that a resource *template* is served by its own handler and does not make anything readable: the enumeration is the gate |
| Security of agentic MCP systems | 6 | Indirect prompt injection + tool poisoning, with mitigations. **Delivered:** three vectors rather than the two planned — the third, a server's own `instructions` rendered into the system prompt, is gated by a `forwardInstructions` default this project relied on without knowing it. One deterministic mitigation on `processToolResult`, and an explicit statement that it is *not* a boundary: identity and approval are. Threat model in `docs/05-security-model.md`, decision in ADR-0005 |
| Engineering findings worth generalising | 5, 6 | Two that transfer beyond this project: a resource *template* is served by a different handler than `resources/read`, so enumeration rather than declaration is what makes a resource readable; and **a schema reachable by a tool is a wire format for a third party's function-calling API**, whose accepted subset is narrower than JSON Schema — a `z.literal(1)` broke every real-model turn for a whole stage while the entire mock-driven suite stayed green |
| Further work | 3.2, 7, 9 | OAuth authorization, tasks, sampling, v2 SDK / 2026-07-28 spec, HTTP-exposed custom server (stage 7, closed with a cost assessment), live elicitation, and a labelled prompt-injection evaluation |

## 9. Out of scope for Phase 3

- Streamable HTTP exposure of the custom server as a first-party route. ~~unless Stage 7 is reached~~ — **settled: not built.** Stage 7's closing note assesses the cost. Note the asymmetry the thesis should state precisely: this project *consumes* Streamable HTTP (the Frankfurter twin, stage 4) and does not *serve* it.
- Full browser-surfaced elicitation during live agent chat. Protocol-level elicitation **is** implemented and Inspector-proven (stage 2 departure 9); what is deferred is the bridge to a live chat turn.
- MCP authorization (OAuth), experimental Tasks, and Sampling — described, not implemented.
- The `@modelcontextprotocol/sdk` v2 line and the 2026-07-28 spec revision (hard rule).
- Any tool accepting `userId` as model-supplied input (hard rule 4, permanent).
- Reintroduction of `@mastra/nestjs` (ADR-0002, permanent).

## 10. Definition of Done (phase-level)

- [x] The agent consumes **one external MCP server** (Mapbox) and one **custom MCP server** (`travel-profile-mcp`), satisfying the MVP. Mapbox over stdio, four allowlisted tools of 29 advertised; the custom server's tools reach the agent in-process, which is the only path that can carry identity (ADR-0003). Both re-verified 2026-08-16 by `npm run verify:mapbox` and `npm run verify:mcp-server`.
- [x] The custom server demonstrates **all three MCP primitives** (tools, resources, prompts) and is proven standard-compliant **independent of the agent** via MCP Inspector — 4 tools, 4 resources (2 static + 2 enumerated trips), 1 template, 2 prompts, plus `resources/read`, `prompts/get` and four `tools/call`. Proven twice by different clients: the pinned Inspector CLI, and a real SDK `Client` over `InMemoryTransport` inside `npm test`.
- [x] **HITL approval** gates the `update_preferences` write path end-to-end through the AI SDK v6 stream and first-party controller; hard rule 4 holds everywhere — and `save_trip` is gated the same way since stage 5. Hard rule 4 is structural rather than checked: `MASTRA_RESOURCE_ID_KEY` is set in exactly one place in `src/` (`agent/request-context.ts:48`), and the two read tools take **no input at all**, so another user is unexpressible rather than filtered.
- [x] The **native-vs-MCP measurement** (Frankfurter twin) is reproducible via `npm run eval:mcp` and yields latency + token-overhead numbers from `mastra_ai_spans` — token overhead and the span-type discriminator from the table; latency's primary source is the tool boundary instead, per [ADR-0004](../adr/0004-measure-mcp-overhead-at-the-tool-boundary.md). Results in [`docs/eval/`](../eval/README.md).
- [x] `trips` + `TripsModule` persist durable itineraries (or the cut to Phase 5 is recorded with rationale) — **not cut.** Five REST routes plus an approval-gated `save_trip`, `list_past_trips`, and `traveler://trips/{id}` advertised as a template *and* enumerated per trip. Stage 5.
- [x] Security demo seed + tool-poisoning note exist; Phase-3/Phase-6 split recorded — three vectors rather than the two planned, one of them (`forwardInstructions`) a defence the project already had and had never named. Stage 6, [`docs/05-security-model.md`](../05-security-model.md), [ADR-0005](../adr/0005-treat-mcp-tool-results-as-untrusted-input.md).
- [x] MCP stays on spec **2025-11-25** and SDK **`^1.x`**; lockfile-guard proves no v2 packages present — `@mastra/mcp@1.15.0` and `@modelcontextprotocol/sdk@1.30.0` pinned exact; `src/mcp/__tests__/mcp-sdk-boundary.spec.ts` scans `package-lock.json` at every depth and also asserts a 1.x copy *exists*, so dropping the dependency cannot pass. Zero occurrences of the five v2 packages in the lockfile, checked 2026-08-16.
- [x] `@mastra/nestjs` absent; identity enters only via `createAgentRequestContext` — zero occurrences in `package-lock.json`; the single mention anywhere in `src/` is the doc comment in `request-context.ts` explaining why (ADR-0002).
- [x] Test discipline preserved: no `jest.mock`; injected seams; real Postgres e2e via `createTestApp`; no network in `npm test`; eval scripts outside `npm test`. Full suite green — **687** (491 unit + 196 e2e) on 2026-08-16. The only three matches for `jest.mock` in the repository are comments asserting its absence. Stage 4 added a real `MCPClient` to `npm test` through the HTTP `fetch` seam, and stage 6 a real one against a hostile server, both with no socket.
- [x] ADR-0003 (stdio-first custom server) committed — and joined by [ADR-0004](../adr/0004-measure-mcp-overhead-at-the-tool-boundary.md) and [ADR-0005](../adr/0005-treat-mcp-tool-results-as-untrusted-input.md), all three registered in `docs/adr/README.md`.

**Phase 3 is complete.** Six of the seven stages were built; stage 7 was optional
from the outset and is closed as further work with its cost assessed above.