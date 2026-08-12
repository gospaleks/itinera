# Plan 02 — Agent Core

> **Document:** `docs/plans/02-agent-core.md`
> **Project:** Itinera — agentic AI travel-planning web application (bachelor's thesis)
> **Status:** **Complete** — all eight stages
> **Author:** Lead engineer
> **Last updated:** 2026-08-11

---

## 1. Purpose

This plan specifies phase 2 ("Agent core") of Itinera: introducing the Mastra 1.x agent runtime into the existing NestJS 11 / Express 5 backend and delivering an authenticated, streaming, multi-session travel-planning chat with memory, a domain scope guardrail, and two native tools. It is written so that each stage is independently reviewable and so that every non-obvious decision is defensible in the thesis.

Phase 2 turns Itinera from "an authenticated REST backend" into "an authenticated agentic backend": the user can hold multiple conversations with a travel-planning agent that remembers context per thread, reads their travel profile, calls weather and currency tools, refuses out-of-scope requests cheaply, and streams responses in an AI SDK-compatible format ready for the phase-4 frontend.

## 2. Status & prerequisites

- **Prerequisite:** Plan 01 (bootstrap & auth) is COMPLETE — full auth (register/login, 15-minute stateless HS256 access token + refresh-token rotation with family reuse detection in an httpOnly cookie, email verification, password reset/change), `UsersModule` owning `users` and `travel_profiles`, `MailModule`, `HealthModule`, seeds, 131 passing tests. Global `JwtAuthGuard` (deny-by-default, `@Public()` opt-out), `ThrottlerGuard`, `ZodSerializerInterceptor`, `AllExceptionsFilter` with `ERROR_CODES` and the error envelope are all in place.
- **Runtime:** Node 24 (Mastra 1.x requires ≥ 22.13.0). PostgreSQL 18 + PostGIS 3.6 + pgvector already provisioned. Mailpit for mail.
- **Directories that exist but are empty:** `backend/src/agent/` (this plan) and `backend/src/mcp/` (phase 3).

## 3. Scope

**Phase 2 delivers:**
1. A Mastra instance bootstrapped inside NestJS with a PostgresStore backing threads, messages and traces in the same PostgreSQL database.
2. An agent HTTP surface under `/api/v1/agent` with NestJS-native auth (JWT) and `resourceId = userId` injection. **Delivered by first-party controllers, not `MastraModule`** — see the departure note in stage 1 and `docs/adr/0002`.
3. A streaming chat endpoint (authenticated POST, Bearer, AI SDK-compatible stream).
4. Multi-session chat over Mastra Memory threads (no application-owned chats table) with thin REST endpoints for list/create/rename/delete/history, all enforcing ownership.
5. A closed, versioned Zod preferences schema owned by `UsersModule`, plus profile injection into the agent context.
6. Two native tools — `get_weather_forecast` (Open-Meteo) and `convert_currency` (Frankfurter/ECB) — with progress events and model-vs-UI payload separation.
7. A three-layer scope guardrail (system prompt, cheap-model input classifier with tripwire abort + fixed refusals, tools-as-boundary), with unit tests.
8. Hardening: stricter chat rate limiting, abort handling, minimal tracing, docs reconciliation and OpenAPI/Postman export.

**Explicitly deferred (see §9):** MCP servers/clients, `update_preferences` approval tool, pgvector semantic memory, elicitation, `trips` table / `TripsModule`, the frontend, travel-supply simulation.

## 4. Decisions settled by this plan

Each decision below is recorded with a one-paragraph rationale suitable for thesis defence.

### 4.1 Threads via Mastra Memory — no application `chats` table
Multi-session chat (ChatGPT-style) is implemented directly on Mastra Memory threads with `resourceId = userId`. Mastra already owns and indexes `mastra_threads` and `mastra_messages` (composite index `mastra_threads_resourceid_createdat_idx`), so an application-owned `chats` table would duplicate state and create a two-source-of-truth problem for the transcript. The backend exposes only thin authenticated REST wrappers over the Memory API. **Rationale:** minimise data duplication, rely on the framework's tested isolation primitives, and keep the security boundary (ownership) in one place. The transcript is *not* the source of truth for structured trip data — that will be the `trips` table in phase 3 — so nothing durable is lost by treating threads as a conversation log.

### 4.2 Closed, versioned Zod preferences schema (jsonb stays)
`travel_profiles.preferences` remains a `jsonb` column, but its shape is now governed by a closed, versioned Zod schema (~10 fields) defined and validated in `UsersModule`. **Rationale:** jsonb keeps schema migrations cheap during a fast-moving thesis while a closed Zod schema at the boundary gives us type safety, validation, and a stable contract for prompt injection. Versioning (`schemaVersion`) lets later phases evolve preferences without breaking stored rows. The agent only *reads* preferences in phase 2; the write path with human approval (`update_preferences` MCP tool) is deliberately phase 3.

### 4.3 Three-layer scope guardrail with fixed, non-model refusals
Domain restriction is enforced in three layers: (a) a system prompt that defines the agent as a travel planner and truthfully enumerates its capabilities; (b) a cheap-model (Flash-Lite) **input processor** that classifies intent (`in_scope | out_of_scope | ambiguous`) using the current message plus the last 2–3 messages and aborts via the Mastra tripwire mechanism before the main model spends tokens, with the backend streaming a fixed, pre-written polite redirect (2–3 randomised variants); (c) tools as a natural boundary — the agent only has travel tools, so the worst case of a jailbreak is an off-topic essay, never a crossed trust boundary. **Rationale for the thesis:** the scope guardrail is a *product/UX* boundary, not a security control; identity (JWT-derived `userId`) and approval (phase 3) are the *security* boundaries. Ambiguous inputs pass through because a false rejection is worse UX than occasionally answering a borderline question.

### 4.4 Native tools as a control group
`get_weather_forecast` and `convert_currency` are implemented as plain in-process Mastra tools (not MCP) using free, keyless APIs. **Rationale:** they are a deliberate control group for the phase-3+ thesis experiment comparing native-tool overhead against MCP-tool overhead. Keeping them native and simple isolates the variable (transport/protocol) that the MCP experiment will introduce.

### 4.5 Model as environment string
All model identities are environment strings (`AGENT_MODEL`, `AGENT_MODEL_LITE`, optional `AGENT_MODEL_FALLBACK`) validated in `env.schema.ts`; no model name appears in code. **Rationale:** Mastra's Model Router resolves `provider/model` strings and reads provider API keys from the environment, so the model choice becomes a deployment/config decision, supports fallback chains, and lets the thesis swap models without code changes.

### 4.6 Streaming format: AI SDK-compatible, fetch-based
The chat endpoint streams in AI SDK-compatible format so a future `@ai-sdk/react` `useChat` client can consume it directly; streaming is fetch-based with an `Authorization: Bearer` header, never `EventSource`, never a token in a query string. **Rationale:** aligns the backend with the phase-4 frontend contract, keeps the JWT out of URLs/logs, and lets us abort mid-stream with `AbortController`.

## 5. Key API facts verified against Mastra 1.x (August 2026)

The following were verified against current Mastra documentation and npm. Where the current API differs from older (0.x) documentation, it is flagged **[API DRIFT]**.

- **Versions to pin (latest 1.x as of Aug 2026):** re-verified against npm on install day (2026-08-06) per the phase-boundary rule in `docs/02-tech-stack.md` §4.5, which moved every pin past the numbers this plan was drafted against: `@mastra/core@1.57.0`, `@mastra/pg@1.19.0`, `@mastra/memory@1.26.0`, `@mastra/ai-sdk@1.7.2`, `@mastra/observability@1.16.5`, and `@mastra/nestjs@0.2.14`. **[API DRIFT]** `@mastra/nestjs` is versioned independently and is still on a `0.2.x` line — it is *not* `1.x` despite targeting Mastra v1; pin it explicitly. The `ai` (Vercel AI SDK) package: Mastra 1.x tracks the **AI SDK v6** contract (while remaining backward-compatible with v4/v5 and, in recent releases, v7 / LanguageModelV4); pin `ai@^6`.
- **Supply-chain note (verified):** Per the Microsoft Security Blog (June 17, 2026), the North Korean actor "Sapphire Sleet" republished 140+ `@mastra` packages in an ~88-minute burst (01:12–02:39 UTC) adding a single dependency; the weaponized version is `easy-day-js@1.11.22` (published 01:01 UTC June 17), which "triggered a postinstall hook that executed an obfuscated dropper script, disabled TLS certificate verification, contacted attacker-controlled C2 infrastructure, downloaded a second-stage payload." StepSecurity/Orca note `@mastra/core` alone had ~918K weekly downloads (>1.1M combined). **Consequence:** pin exact current clean versions, commit the lockfile, and add a CI audit asserting `easy-day-js` is absent from the dependency tree.
- **`RuntimeContext` was renamed to `RequestContext`** throughout v1. **[API DRIFT]** older docs and blog posts say `RuntimeContext`; use `RequestContext` (`@mastra/core/request-context`). The `runtimeContext` execute parameter is now `requestContext`.
- **`createTool` signature is `(inputData, context)`** in v1. **[API DRIFT]** 0.x used `execute: async ({ context }) => …`. `context` exposes `requestContext`, `abortSignal`, `writer` (for `writer.custom(...)`), and observability helpers. `toModelOutput(output)` returns `{ type: 'text' | 'json', value }` to give the model a compact view while the UI receives the full `outputSchema` payload. v1 validates tool output against `outputSchema` at runtime (return types now include `ValidationError`, so narrow before accessing output).
- **Input processors** implement `processInput({ messages, systemMessages, state, abort, agent, messageList, requestContext, retryCount, sendSignal, ...observabilityContext })`. `abort(reason, { retry?, metadata? })` throws a `TripWire` (imported from `@mastra/core/agent`, **not** from `/processors`); on `stream()` Mastra emits a `tripwire` chunk, and on `generate()` the result carries `result.tripwire` with `finishReason === 'other'`. Registration is `inputProcessors: [...]` on the Agent. Input processors run **after** memory loads history, so the classifier can read recent messages via `messages`/`messageList`. (Text lives in `message.content.parts`, filtered by `part.type === 'text'`, with `content.content` as the legacy fallback.) **[CORRECTED in stage 6]** the argument list above is the *complete* one, verified at `@mastra/core/dist/trip-wire-csEv7lz7.js:1078`: there is **no `writer`**, despite `ProcessorContext` declaring one as optional — `processInputStep` receives it, `processInput` does not. A processor therefore cannot emit anything into the stream, which is why the fixed refusal is injected by a `TransformStream` in the controller rather than written from the guardrail. There is also no bare `tracingContext` parameter to reach for; the observability context is spread in and is read back with `resolveObservabilityContext` from `@mastra/core/observability`.
- **`toAISdkStream` renames the tripwire chunk.** On the wire it is `data-tripwire` with `{ reason, retry, metadata, processorId }`, followed by a synthesised `{ type: 'finish', finishReason: 'other' }` — and **no text parts whatsoever** (`@mastra/ai-sdk/dist/index.js:9113` and `:9587`). Verified in stage 6 against real Gemini, not only inferred.
- **No built-in processor fits a domain-scope check.** `@mastra/core/processors` ships `ModerationProcessor`, `PromptInjectionDetector`, `PIIDetector`, `LanguageDetector`, `SystemPromptScrubber`, `TokenLimiterProcessor`, `RegexFilterProcessor`, `UnicodeNormalizer`, `CostGuardProcessor` and others. The nearest, `PromptInjectionDetector`, returns a fixed `z.enum(detectionTypes)` with 0–1 scores — "is this an attack", not "is this about travel". What stage 6 *does* borrow from them is their internal shape: a private `Agent` built in the constructor, `temperature: 0`, fail-open on model error, and re-throwing `TripWire` untouched from the catch (`dist/agent-Dj30gJa3.js:11290`, `:11338`, `:11344`).
- **Memory thread API (v1):** on the `Memory` instance (`await agent.getMemory()`): `createThread({ resourceId, title?, metadata?, threadId? })`, `listThreads({ filter: { resourceId }, page, perPage })` (`perPage: false` returns all), `getThreadById({ threadId })`, `recall({ threadId, resourceId?, page?, perPage? })` (returns `{ messages: MastraDBMessage[] }`). **[API DRIFT]** `getThreadsByResourceId()` → `listThreads()` (paginated); `query()`/`getMessages()` → `recall()`; the `format` param was removed; `MastraMessageV2` type → `MastraDBMessage`. **[CORRECTED in stage 3]** rename and delete do **not** need the memory store: `Memory` exposes both, and stage 3 uses them, so no `storage.getStore('memory')` appears anywhere. The signatures differ between the two objects and the difference is a silent type trap — `Memory.deleteThread(threadId)` takes a **positional string** while the store's takes `{ threadId }`. `Memory.updateThread({ id, title, metadata })` requires `metadata` and overwrites rather than merges it. **[CORRECTED in stage 3]** the ownership check in our service is not "defence in depth": Mastra's memory documentation states plainly that "the memory system doesn't enforce access control" and that the caller must authorise before querying, so for these direct calls our check is the only thing enforcing it.
- **Reserved context keys:** `MASTRA_RESOURCE_ID_KEY` and `MASTRA_THREAD_ID_KEY` (from `@mastra/core/request-context`) take precedence over client-provided values; the server validates ownership and returns **403** on cross-user access. The documented wiring is the auth config `mapUserToResourceId: user => user.id`. **[API DRIFT — verified false for the NestJS adapter]** that callback is implemented in `@mastra/server`'s `coreAuthMiddleware`, which `@mastra/nestjs@0.2.14` never calls; configuring it there fails silently. This project sets the key itself, in `createAgentRequestContext` — stage 1 and `docs/adr/0002`.
- **`@mastra/nestjs` `MastraModule.register({ mastra, prefix, auth, rateLimitOptions, shutdownOptions, streamOptions, tracingOptions, contextOptions, customRouteAuthConfig })`** and `registerAsync({ imports, useFactory, inject })`. It registers a catch-all `@All('*')` controller, so it MUST be imported last or under a dedicated prefix. `auth` defaults to `{ enabled: false }` (most NestJS apps use their own guards). `rateLimitOptions` supports `{ enabled, defaultLimit, windowMs, generateLimit }`. Access Mastra via the `MASTRA` token or `MastraService`. Health routes (`/health`, `/ready`, `/info`) stay unprefixed. Express-only: `MastraModule` fails fast on Fastify.
- **`@mastra/ai-sdk` `chatRoute({ path, agent, version })`** — `version` defaults to `'v5'`; pass `'v6'` when typed against AI SDK v6. **[CORRECTED in stage 2]** `chatRoute` is unusable here: it returns a Mastra route descriptor for `new Mastra({ server: { apiRoutes } })`, which this project never runs (ADR-0002). `toAISdkV5Messages()` / `toAISdkMessages()` (from `@mastra/ai-sdk/ui`) convert stored Mastra messages for `useChat` history. The framework-agnostic entry points are `handleChatStream` and `toAISdkStream`, both of which return a `ReadableStream` of UI message chunks that `ai`'s `pipeUIMessageStreamToResponse` writes to an Express response.
- **Known data-parts issues:** `writer.custom(...)` events can be wrapped in a `tool-output` chunk and dropped by `toAISdkFormat` — **[CORRECTED in stage 2]** that function is now a tombstone declared `(): never`; the live name is `toAISdkStream` (#9874), and custom data parts are not persisted when history is reloaded (#12985). **Design consequence:** never rely on custom data parts for durable state — the database is the source of truth; progress events are transient UI signals only.
- **Model Router:** Gemini via `provider/model` strings; provider key read from `GOOGLE_GENERATIVE_AI_API_KEY`/`GOOGLE_API_KEY`. Fallback is an array of `{ model, maxRetries, modelSettings, providerOptions }`; `OPENROUTER_API_KEY` enables `openrouter/...` gateway fallbacks. Model may be a function of `requestContext` for per-task overrides. **[CORRECTED in plan 03 stage 0]** this bullet named `google/gemini-2.5-flash` and `google/gemini-2.5-flash-lite`, which were the strings this plan was *drafted* against and never the ones it ran on. The deployed pair is **`google/gemini-3.6-flash`** and **`google/gemini-3.5-flash-lite`** — the latter is what the stage 6 eval was measured on (§ stage 6, 2026-08-10) and therefore what the thesis cites. `.env.example` and the spec fixtures carried the stale pair until plan 03 stage 0 unified them.
- **Observability/tracing (v1):** `new Observability({ configs: { default: { serviceName, exporters: [new DefaultExporter()] } } })` from `@mastra/observability`; storage required. **[API DRIFT]** `DefaultExporter` is now aliased `MastraStorageExporter` (the old name is deprecated but still exported). Traces persist to `mastra_ai_spans` in Postgres.
- **Gemini free tier (volatile — sources disagree, design conservatively):** Per AI Free API (updated Mar 17, 2026), after Google reduced free-tier quotas by 50–80% on December 7, 2025, "Gemini 2.5 Flash provides 10 RPM and 250 RPD, while Flash-Lite leads with 15 RPM and 1,000 RPD," with all models sharing a 250,000 TPM limit. A conflicting source (TokenMix.ai, data as of 2026-04-28, citing Google AI's pricing page) reports Gemini 2.5 Flash at "1,500 RPD with 1,000,000 TPM... 15 RPM" and Flash-Lite at 30 RPM. Treat these as approximate; size the chat rate limit against the *lower* bound (10 RPM / 250 RPD for Flash).
- **Open-Meteo:** `GET https://api.open-meteo.com/v1/forecast` with `latitude`, `longitude`, `daily`/`hourly` variable lists, `forecast_days`, `timezone=auto`; free, no key. Confirmed by Open-Meteo docs: the endpoint returns 7 days by default, and "If &forecast_days=16 is set, up to 16 days of forecast can be returned."
- **Frankfurter:** ~~`GET https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD,GBP`~~ **[CORRECTED in stage 5 — the v1 call above is wrong for this project.]** v1 still responds but is superseded, and it is disqualified on its own terms: it serves only the ~31-currency ECB reference set, which does **not** include **RSD**, and it drops an unsupported code from the response *silently* — `/v1/2026-08-08?base=EUR&symbols=USD,RSD` returns `{"date":"2026-08-07","rates":{"USD":1.1535}}`, a 200 with half the question unanswered. For an application whose users travel from Serbia that is the most likely currency question there is. The live call is **`GET https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD,RSD[&date=]`**, which answers with a flat **array** of `{date, base, quote, rate}` (not v1's `rates` map), covers 180 currencies, and returns **HTTP 422** for an unknown code — a real error path instead of a hole. It has **no `amount` parameter**, so the conversion arithmetic is ours. Verified against `https://api.frankfurter.dev/v2/openapi.json` on 2026-08-09.
  **The "nearest prior business day" requirement was also wrong**, in the useful direction: the service does the rollback itself and reports the effective date, so no fallback search is implemented — the tool surfaces `date` against `requestedDate`. The ECB caveat that motivated it ("reference rates are usually updated at around 16:00 CET every working day, except on TARGET closing days") still holds for v1 and for `providers=ECB`, but v2's default provider set publishes on weekends, so the rollback does not trigger there at all.

---

## 6. Stages

Each stage lists goal, tasks, files, "what it settles for later stages", and a Definition of Done (DoD) checklist including tests.

### Stage 0 — Dependencies, env, config, Mastra instance bootstrap
**Goal:** Install and pin Mastra, extend config, and construct a standalone Mastra instance backed by PostgresStore — without wiring it into HTTP yet.

**Tasks:**
- Add and pin dependencies: `@mastra/core`, `@mastra/memory`, `@mastra/pg`, `@mastra/ai-sdk`, `@mastra/observability`, and `ai@6` — exact versions re-verified at install; the pins now live in `docs/02-tech-stack.md` §2.2. Commit the lockfile; verify `easy-day-js` is absent. (`@mastra/nestjs` was installed here too, and removed again in stage 1 — `docs/adr/0002`.)
- Extend `env.schema.ts`: `AGENT_MODEL`, `AGENT_MODEL_LITE`, optional `AGENT_MODEL_FALLBACK`, `GOOGLE_GENERATIVE_AI_API_KEY`, optional `OPENROUTER_API_KEY`, and an agent-specific DB URL if the Mastra store uses a dedicated connection string. Update `.env.example`.
- Create `backend/src/agent/mastra.provider.ts` constructing `new Mastra({ storage: new PostgresStore({ connectionString }), agents: {...}, observability })`. Read all config via `loadConfiguration()`.
- Confirm Mastra auto-creates its tables (`mastra_threads`, `mastra_messages`, `mastra_ai_spans`, etc.) on first init and that Drizzle migrations exclude anything prefixed `mastra_`.

**Files:** `backend/src/agent/mastra.provider.ts`, `backend/src/agent/config/*`, `backend/src/config/env.schema.ts`, `.env.example`.

**Settles for later stages:** a single canonical Mastra instance and the env-string model contract; the "Mastra owns its `mastra_*` tables" boundary.

**DoD:**
- [x] All Mastra packages pinned to exact versions; lockfile committed; `easy-day-js` absent from the tree — and asserted on every run by `src/__tests__/supply-chain.spec.ts`.
- [x] `env.schema.ts` validates all new vars; app fails fast if any are missing; `.env.example` in sync. A `superRefine` also ties `openrouter/` model strings to `OPENROUTER_API_KEY`.
- [x] Mastra instance instantiates against Postgres and creates its `mastra_*` tables on boot in a scratch run (2026-08-06: 36 tables, including `mastra_threads`, `mastra_messages`, `mastra_ai_spans`).
- [x] A Drizzle migration check/test asserts no migration references `mastra_*` tables (`src/database/__tests__/mastra-boundary.spec.ts`, covering migrations **and** schema sources).
- [x] Unit test: config loader returns model strings and never reads `process.env` outside `src/config/` (`env.schema.spec.ts` + `process-env-boundary.spec.ts`).

### Stage 1 — Agent module, identity contract, and the first route
**Goal:** Expose the agent runtime over HTTP under `/api/v1/agent`, with `resourceId` derived from the verified JWT and from nothing else.

> **Departure from this plan, recorded in [`docs/adr/0002-first-party-agent-http-surface.md`](../adr/0002-first-party-agent-http-surface.md).**
> Stage 1 was written around `@mastra/nestjs`. Reading the installed 0.2.14
> showed it cannot deliver the stage's own goal: its `prefix` option mounts
> nothing (`@Controller()` + `@All('*')` registers at the application's global
> prefix), and the bundle contains **zero** occurrences of
> `mapUserToResourceId`, `coreAuthMiddleware` or `MASTRA_RESOURCE_ID_KEY` — so
> the §5 bullet below, which calls `mapUserToResourceId` "the easiest wiring",
> is true of Mastra in general and false of this adapter in particular. That is
> the trap: configuring it as documented fails silently. The adapter also
> exposes ~30 route groups including `POST /workspaces/:id/fs/write`. It was
> removed; the agent surface is first-party controllers.
>
> A second item could not have worked either: the planned
> `request-context.middleware.ts`. NestJS runs middleware **before** guards, so
> `req.user` does not exist yet — the middleware would have read `undefined`, or
> worse, reached for the body. The identity layer is a pure function called from
> the controller instead.

**What was built:**
- `backend/src/agent/request-context.ts` — `createAgentRequestContext(user)` builds a `RequestContext` with `MASTRA_RESOURCE_ID_KEY` from a JWT-verified `RequestUser`; `resourceIdFrom(context)` reads it back. A pure function, not a REQUEST-scoped provider: request scope propagates through DI, and `MASTRA_INSTANCE` picking it up transitively would build a `Mastra`, a `PostgresStore` and a pool per HTTP request.
- `backend/src/agent/agent.module.ts` — controller and providers, plus the lifecycle: `onApplicationBootstrap` initialises the store, `onApplicationShutdown` calls `mastra.shutdown()` (alone — it closes the store and the exporters itself).
- `backend/src/agent/agent.service.ts`, `agent.controller.ts`, `dto/agent-status.dto.ts` — `GET /api/v1/agent/status`, documented in `docs/04-api-contract.md` §6.1.
- `backend/src/scripts/migrate.ts` — also creates Mastra's tables, for the reason in the DoD below.
- `backend/jest.esm-interop.js` — shared Jest settings for Mastra's ESM-only transitive dependencies.

**Settles for later stages:** the identity contract (JWT → `createAgentRequestContext` → `MASTRA_RESOURCE_ID_KEY` → tools), the `/api/v1/agent` prefix, and the rule that services take a `RequestContext` rather than a `userId`.

**DoD:**
- [x] `/api/v1/health/live`, `/api/v1/users/me` and the auth routes still resolve, and an unknown path still answers the standard `NOT_FOUND` envelope (regression e2e green). Nearly vacuous without a catch-all, which is the point.
- [x] `MASTRA_RESOURCE_ID_KEY` comes from `req.user.id`; an e2e test plants another user's id in **both** the query and the body and asserts the response is unchanged, and the response schema strips the spoofed field rather than echoing it.
- [x] Unauthenticated request to an agent route returns 401 via the global guard.
- [x] Graceful shutdown verified: `app.close()` reaches `onApplicationShutdown`, and the suite exits without open handles. In-flight request draining is NestJS's own — it closes the HTTP server between `onModuleDestroy` and `onApplicationShutdown` — rather than the adapter's `shutdownOptions`.
- [x] Cold-start cost measured and fixed: with an empty `itinera_test`, lazy store init put ~36 tables of DDL inside a test window and the suite took **152.9 s with 7 failures**. Creating them in `db:migrate:test` (8 s, once) brings the same cold run to **14.7 s, 60/60 green**; the warm baseline before this stage was 10.8 s.

### Stage 2 — Minimal streaming "hello agent" end-to-end with memory threads
**Goal:** One travel agent, memory-enabled, reachable through an authenticated streaming endpoint; a message persists to a thread and streams back in AI SDK-compatible format.

**Tasks:**
- Define `backend/src/agent/agents/travel.agent.ts`: `new Agent({ id, name, instructions, model: <env string>, memory: new Memory({ storage, options: { lastMessages: 10, generateTitle: false } }) })`. **[API DRIFT]** in v1, `lastMessages` defaults to 10, `semanticRecall` is disabled by default, and title generation is off by default.
- Implement the streaming chat controller/service: authenticated POST, body `{ message, threadId }`, sets reserved context keys, calls `agent.stream(...)` with the AI SDK-compatible format, forwards the request `AbortSignal`.
- Decide the streaming surface. **[CORRECTED in stage 2]** `format: 'aisdk'` does not exist on `AgentExecutionOptionsBase` in 1.57, and `MastraModelOutput` has no `toUIMessageStreamResponse`. A custom Nest controller is still the right answer, but the chain is `agent.stream(...)` → `toAISdkStream(output, { from: 'agent', version: 'v6' })` → `pipeUIMessageStreamToResponse({ response, stream })` from `ai`.

**Files:** `backend/src/agent/agents/travel.agent.ts`, `backend/src/agent/chat.controller.ts`, `backend/src/agent/chat.service.ts`.

**Settles for later stages:** the agent identity, the streaming contract, and the chat request shape.

**DoD:**
- [x] Authenticated POST streams a text response; tokens arrive incrementally (asserted by reading the response with `fetch` and requiring more than one chunk — supertest buffers and cannot see this).
- [x] A message and its reply persist to `mastra_messages` under a thread whose `resourceId` equals the caller's id.
- [x] Aborting the client request stops generation: an `AbortController` tied to `req.on('close')` is passed to `agent.stream`. The spec asserts the abort is survivable — no unhandled rejection, the app still answers — rather than asserting on where the model stopped, which would be testing Mastra.
- [x] e2e test: two turns in one thread show the model has the earlier turn in context, asserted against `doStreamCalls[1].prompt` rather than against the reply, because the mock's reply is scripted.
- [x] Beyond the written DoD: thread ownership (403 / 404), request validation, and `GET /agent/status` reporting `agents: ["travel"]`.

**Departures, all forced by the installed version:**
- `format: 'aisdk'` does not exist in `@mastra/core@1.57` — see the §5 corrections below. The chain is `agent.stream()` → `toAISdkStream(..., { version: 'v6' })` → `pipeUIMessageStreamToResponse()`.
- The plan's body shape `{ message, threadId }` kept, with `threadId` **optional**: stage 3 owns thread creation endpoints, so stage 2 creates one on demand and returns it in `X-Thread-Id`. The body is the AI SDK's protocol and must not carry application fields.
- Jest needed `--experimental-vm-modules`, which also retired the transform allowlist stage 1 introduced. `CLAUDE.md` §4.5.11.

### Stage 3 — Thread management REST endpoints with ownership + title generation
**Goal:** ChatGPT-style thread list/create/rename/delete/history, each enforcing ownership, plus cheap-model auto-titles.

**Tasks:**
- Implement thin REST endpoints (a Nest controller under `/api/agent`): `GET /threads` (list mine), `POST /threads` (create), `PATCH /threads/:id` (rename), `DELETE /threads/:id`, `GET /threads/:id/messages` (history).
- Back them with the Memory API: `listThreads({ filter: { resourceId }, perPage: false })`, `createThread({ resourceId })`, memory store `updateThread({ id, title })`, `deleteThread({ threadId })`, and `recall({ threadId, resourceId })` for history. Convert history for the client via `toAISdkV5Messages()`.
- Enforce ownership using the reserved keys so cross-user access returns 403; add an explicit ownership check in the service as defence in depth.
- Enable title generation: set memory `generateTitle` to use `AGENT_MODEL_LITE` with concise instructions. **[CONFLICT RESOLVED in stage 2]** it is the **top-level** `options.generateTitle`, taking `boolean | { model, instructions? }`. The nested `options.threads.generateTitle` is still in the type definitions but **throws at runtime**: "The threads.generateTitle option has been moved."

**Files:** `backend/src/agent/threads.controller.ts`, `backend/src/agent/threads.service.ts`, `backend/src/agent/dto/{thread,create-thread,rename-thread,thread-messages}.dto.ts`, `backend/test/agent-threads.e2e-spec.ts`.

**Settles for later stages:** the thread ownership contract and the title-generation model wiring.

**DoD:**
- [x] All five endpoints implemented, Zod-validated, documented in Swagger (`docs/04-api-contract.md` §6.3–§6.7; `openapi.json` is 18 paths / 21 operations).
- [x] Cross-user access to another user's thread returns 403 (e2e test with two users, covering all four `:id` routes in one assertion loop).
- [x] New thread's title is auto-generated by the lite model from the first user message (async, does not block the response). Verified twice: with a mock, and manually against real Gemini — `"Predloži mi tri dana u Rimu…"` became `"Trodnevni itinerar za Rim"`.
- [x] Deleting a thread removes its messages and it no longer appears in the list. **Not a cascade:** `@mastra/pg` deletes the messages itself inside one transaction; there is no `ON DELETE CASCADE` to find in the schema.
- [x] Unit + e2e tests for each endpoint — 17 new e2e specs, plus a unit assertion that `generateTitle` sits on the top-level memory option.

**Departures, all forced by the installed version:**
- **`Memory.deleteThread(threadId)` takes a positional string**, not `{ threadId }` as §6 above and §5 both write. The object form is the *store's* method; the two coexist and the type error is easy to misread.
- **`Memory.updateThread({ id, title, metadata })` requires `metadata`**, and the store overwrites rather than merges. A rename must re-supply the value it just read, or it erases whatever Mastra put there. There is an e2e spec for exactly this.
- **History converts with `toAISdkMessages(msgs, { version: 'v6' })`**, not `toAISdkV5Messages()`. Stage 2 pinned the stream to v6; answering history in v5 would hand a `useChat` client two message types for one conversation.
- **Ownership checking is the enforcement, not defence in depth.** Mastra's own documentation states that "the memory system doesn't enforce access control" and that the caller must authorise before querying. The reserved context key constrains the agent path; `listThreads`, `recall`, `updateThread` and `deleteThread` are direct store calls. This *corrects* the framing recorded for stage 2.
- **Pagination applies to message history only**, with `page`/`perPage` and Mastra's `{ total, page, perPage, hasMore }` passed through. **Page 0 is the newest page** — `recall` without an explicit `orderBy` fetches newest-first and reverses the page. The thread list stays unpaginated (`perPage: false`).
- **The shared test mock needed `doGenerate`.** Title generation does not take the streaming path for an unrecognised model, so a mock with only `doStream` throws `Not implemented` — which Mastra catches and logs, leaving the thread quietly untitled while test logging is `silent`. Two-model overrides (`createMastra(config, { model, titleModel })`) keep title calls out of the chat model's `doStreamCalls`.

### Stage 4 — Preferences Zod schema + endpoint + profile injection
**Goal:** A closed, versioned preferences schema owned by `UsersModule`, an update endpoint, and profile injection into the agent context.

**Tasks:**
- Define the versioned Zod schema (`schemaVersion` + ~10 fields): `homeCity`, `homeAirport`, `budgetTier` (`budget|mid|comfort`) + default `currency`, `interests` (enum array: food, culture, history, nature, nightlife, art, shopping, sport), `pace` (`relaxed|moderate|packed`), `mornings` (`early|late`), `dietary` (enum array), `accommodationType` (`hotel|apartment|hostel`), `mobility`/walking tolerance, `avoid` (short free-text list). Store under `travel_profiles.preferences` jsonb.
- Add `PATCH /users/me/preferences` (or extend `PATCH /users/me`) validated by the schema in `UsersModule`; other modules read preferences through `UsersService`.
- Inject the profile into the agent: prefer a system-prompt injection derived from the profile (read via `UsersService`, keyed by `userId` from `requestContext`) OR a native `get_travel_profile` read-only tool. Given token economy and determinism, prefer system-prompt injection built server-side from the DB.

**Files:** `backend/src/modules/users/preferences.schema.ts`, `backend/src/modules/users/users.controller.ts` (endpoint), `backend/src/agent/context/profile-injection.ts`.

**Settles for later stages:** the preferences contract that phase 3's `update_preferences` approval tool will write to.

**DoD:**
- [x] Preferences schema defined, versioned, exported, and validated at the boundary; invalid payloads rejected with the error envelope (`dto/preferences.schema.ts`, `dto/preferences.dto.ts`).
- [x] `PATCH` endpoint persists and round-trips preferences; unknown fields rejected (`z.strictObject`, asserted in unit and e2e).
- [x] Agent responses reflect the profile — asserted on `model.doStreamCalls[n].prompt` with a mock, and on `agent.getInstructions({ requestContext })` with no model at all.
- [x] `userId` for profile lookup comes only from verified context: the loader is keyed by `MASTRA_RESOURCE_ID_KEY`, the same reserved key that scopes memory, and an e2e spec asserts one user's profile never reaches another's turn.
- [x] Unit tests for schema; e2e tests for both endpoints (`test/users-preferences.e2e-spec.ts`, 15 specs).

**Departures, and the reasons they are not the plan's text:**
- **The schema lives in `dto/`, not at the module root.** The plan named `modules/users/preferences.schema.ts`; every existing shared schema fragment sits under `dto/` (`modules/auth/dto/email.schema.ts` and its two siblings) and `docs/03-backend-conventions.md` §1 puts them there.
- **`travel_profiles.home_city` was dropped** (migration `0002_drop_home_city`). Phase 1 added the column and nothing ever wrote it; `homeCity` is one of the preferences fields, and an empty column shadowing a jsonb field of the same name is two places to look for one answer. Phase 3's `home_location geometry` will be *derived* from the preference by geocoding rather than stored beside a second copy of the city.
- **Injection is Mastra's dynamic-instructions mechanism, not a per-call override.** `instructions: async ({ requestContext }) => …`, which the installed docs (`@mastra/core/dist/docs/references/docs-server-request-context.md`, "Dynamic instructions") name for exactly this: *"Personalization: tailor instructions based on user attributes, preferences, or tier."* The `options.instructions` override on `stream()` is documented only as a one-execution override. Practically it was also the smaller change: `ChatService` is untouched, the whole prompt stays in `travel.agent.ts` so stage 6 rewrites one file, and `getInstructions()` still describes what the model actually saw.
- **`createMastra(config, deps, overrides)` gained a required dependencies parameter.** `loadPreferences` is required rather than optional on purpose: an optional dependency can be forgotten, and forgetting this one does not fail — it produces a working agent that has quietly stopped personalising. Required makes it a compile error at the two call sites. `test/support/test-app.ts` moved from `.useValue` to `.useFactory({ inject: [UsersService] })` for the same reason.
- **One dense shape for storage, domain and response.** Every field is always present; an unset scalar is `null` and an unset list `[]`. That is what makes the patch merge a plain spread and "null clears the field" fall out of it instead of needing a rule. Lists are cleared with `[]` rather than `null`, so nothing has to map a null back into an array.
- **Preferences got their own routes** rather than extending `PATCH /users/me`: the account shape and the agent's context are different contracts, and `/users/me` is called far more often than a profile changes.
- **The merge runs in a transaction with `SELECT … FOR UPDATE`.** It is a read-modify-write of one jsonb document, so concurrent patches would otherwise resolve as last-write-wins with nothing to show for the lost one.
- **No `toPreferencesResponse` mapper.** The rule requiring one exists because Drizzle rows carry `Date` objects; here the service returns a document the schema has already parsed, so the mapper would be the identity function. Recorded in `docs/03-backend-conventions.md` §3.

**Found while doing this stage, and left for stage 7:** deleting a thread while its auto-title is still being generated *resurrects* it. The title write-back is `memory.createThread({ threadId, title })` and the store's `saveThread` is an upsert, so a title landing after `DELETE /agent/threads/:id` re-creates the row — titled, empty, and back in the list. It surfaced as an intermittent failure of the stage-3 delete spec once this stage's extra profile read shifted the timing; forensics on a failing run confirmed the mechanism rather than inferring it. The spec now settles the title before deleting and says why. A real fix is a stage-7 decision, not a patch: the write happens inside Mastra after our request has returned, so it needs a tombstone or an `onTitleGenerated` ownership check rather than a guard in `ThreadsService.remove`.

### Stage 5 — Native tools: weather + currency
**Goal:** Two keyless native tools with Zod schemas, progress events, and model-vs-UI payload separation.

**Tasks:**
- `get_weather_forecast` (Open-Meteo): input `{ latitude, longitude, startDate?, endDate? }` (or city + geocode step), output daily/hourly summary; call `/v1/forecast` with `daily`/`hourly`, `forecast_days`, `timezone=auto`. Note the 16-day forecast horizon in the tool description so the model doesn't request beyond it.
- `convert_currency` (Frankfurter/ECB): input `{ amount, from, to, date? }`, output `{ amount, rate, result, date }`; call `/v1/latest` or `/v1/{date}`. Handle the "no weekend/holiday rate → nearest prior business day" case (ECB publishes ~16:00 CET on working days only) and surface the effective date.
- Both tools: `createTool({ id, description, inputSchema, outputSchema, execute: async (inputData, { writer }) => {...}, toModelOutput })`. Emit progress via `writer.custom({ type: 'data-agent-step', ... })`; return rich JSON in `outputSchema` but a compact text summary via `toModelOutput`. Treat progress events as transient (issues #9874/#12985).
- Register both tools on the travel agent.

**Files as built:** `backend/src/agent/tools/{http,open-meteo,frankfurter,progress}.ts` (the shared HTTP seam, the two API clients and the progress emitter), `backend/src/agent/tools/{get-weather-forecast,convert-currency}.tool.ts`, `backend/src/agent/tools/index.ts`; specs in `backend/src/agent/__tests__/` alongside a shared `stub-fetch.ts`. Clients are split from tools so each `.tool.ts` stays about tool concerns and a spec can drive the wire format directly.

**Settles for later stages:** the native-tool baseline (control group) for the MCP comparison; the progress-event and `toModelOutput` conventions.

**DoD:**
- [x] Both tools have Zod input/output schemas; output validated at runtime.
- [x] Weather tool returns a real forecast — verified against the live API, not only a stub: `"Nis"` resolved to Niš, Central Serbia (43.32472, 21.90333, `Europe/Belgrade`) and returned 16 days. Currency tool converts correctly and reports the effective rate date; `250 EUR = 29,360.00 RSD` at 117.44. The weekend case is unit-tested against a stub and is discussed in the departures below — with v2's default providers the live rollback does not occur.
- [x] `toModelOutput` returns a compact summary while the full payload is available to the UI stream.
- [x] Progress events are emitted, `transient: true`, and nothing depends on them. **Partially met, deliberately:** they are asserted in unit specs against a recording writer, *not* observed in the HTTP stream — see the departure on test depth.
- [x] Unit tests with mocked HTTP for both tools (happy path + API error + date-rollback + horizon + malformed payload). 43 new unit specs; the suite is 173 unit + 103 e2e.

**Departures, and the reasons they are not the plan's text:**
- **Frankfurter v2, not v1** — the correction in §5 above. The deciding fact is RSD, which v1 does not carry and does not error about.
- **No nearest-business-day search.** The service already rolls back and names the date it used; repeating the search would only produce a second opinion. The tool surfaces `date` against `requestedDate` instead. This also removed the need for a clock in the currency tool, which is why only the weather tool takes a `now`.
- **The weather tool takes a place name, not coordinates.** The plan left this open ("or city + geocode step"). A model does know roughly where Rome is, but it guesses, and it guesses worse the smaller the town — and a wrong coordinate yields a confident forecast for the wrong valley rather than an error. Geocoding also returns the location's **timezone**, which the forecast needs to slice days locally; `timezone=auto` would resolve against this server's location instead. It costs one extra keyless call. Geocoding is deliberately *not* shared with phase 3's Mapbox MCP work — that is the comparison, not a duplication.
- **Progress events declare `transient: true`.** The plan assumed data parts are non-durable because of upstream issues #9874/#12985. Mastra 1.57 has an explicit flag, so this is declared rather than inherited from a defect that may be fixed. Without it, `data-*` chunks *are* persisted into message history and "Locating Niš…" would replay on every history read.
- **Tools are registered keyed by their `id`.** Mastra derives the `toolName` in the stream and the transcript from the **record key**, not from `tool.id`, so `tools: { weatherTool }` would put `weatherTool` on the wire. Same pattern as the agent record in `mastra.provider.ts`.
- **Tools never throw.** An upstream failure returns a dense result with `ok: false` and a `reason` the agent can say. This is not a style choice: the tool runs inside a response that has already begun streaming, where `AllExceptionsFilter` returns early on `headersSent`, so a throw truncates the reply and cannot produce the error envelope. It is also what Mastra's own built-in tools do.
- **One dense output shape rather than a discriminated union**, matching the decision the travel profile made in stage 4: every field always present, unset scalars `null`, unset lists `[]`.
- **`fetch` is injected, not mocked.** This is the first outbound HTTP in `src/`. The repository contains zero `jest.mock` calls and `jest.esm-interop.js` documents how fragile the Jest setup is, so the seam is a parameter — the same shape as `createTravelAgent`'s `loadPreferences`. `nock`/`msw` were rejected for the ESM risk, `jest.spyOn(globalThis, 'fetch')` for being a global mutation. **axios was proposed and declined**; the rationale and the rejected alternative are in `docs/02-tech-stack.md` §5.
- **`createTravelAgent`'s signature did not change.** Tools are built inside it via `createTravelTools()`, because unlike the models and the profile loader they are never substituted by the e2e suite. `mastra.provider.ts` and `test/support/test-app.ts` are untouched by this stage.
- **Test depth: unit only, by decision.** The written DoD asks for progress events "observed in the stream". Doing that needs a tool-calling mock model and a new e2e; it was scoped out. The consequence is stated rather than hidden: the `writer.custom → toAISdkStream → pipeUIMessageStreamToResponse` path is **not** covered by an automated test, and that is exactly the path §5 flags as historically lossy for custom data parts.
  **Verified manually instead, and it passes.** A Postman run against real Gemini on 2026-08-09 returned all three `data-agent-step` chunks in the stream with their `type` intact — so `toAISdkStream` does not swallow custom data parts in 1.57 and **issue #9874 does not apply to this chain**. The same run is the only evidence for three things no mock can produce: `toolName` on the wire is the record key (`get_weather_forecast`), `toModelOutput` is genuinely applied (the model answered "19°C do 34°C" from the rounded compact table rather than the raw `18.7`/`33.5` in the payload), and stage 4 composes with stage 5 — "u mom gradu" resolved through the injected profile into `{"location":"Niš"}`. The one thing the stream cannot show — that transient chunks are **absent from history**, since `transient` is stripped before the chunk goes on the wire — was settled by querying the store: across `mastra_messages`, `data-agent-step` appears in **0** rows, and the only persisted part types are `step-start`, `text` and `tool-invocation`. Progress events therefore reach the client and vanish, while the tool call and its result persist for the next turn. Automating both checks belongs to stage 6 or 7; the behaviour is no longer in question.
- **No new routes, so no `openapi:export` / `postman:export`.** Recorded because the standing rule is to run both whenever an endpoint changes, and a reader should not have to wonder whether it was forgotten. `dto/thread-messages.dto.ts` already anticipated this stage — its `UiMessageSchema.parts` is permissive so tool parts survive a history read.

### Stage 6 — Scope guardrail: system prompt + classifier input processor + fixed refusals
**Goal:** The three-layer domain restriction, with the cheap-model classifier as a tripwire input processor and fixed refusals.

**Tasks:**
- Write the system prompt: define the agent as a travel planner; enumerate in-scope topics (destinations, itineraries, weather during trips, currency, user preferences, saved trips, greetings/small-talk, and questions about the app's own capabilities which the agent answers itself); forbid inventing features; describe only actual capabilities.
- Implement the classifier input processor: `processInput` builds a small prompt from the current message + last 2–3 messages, calls the lite model, and classifies `in_scope | out_of_scope | ambiguous`. On `out_of_scope`, call `abort('out_of_scope', { metadata: { category: 'scope' } })` so the main model never runs. `ambiguous` and `in_scope` pass through.
- Handle the tripwire in the chat service: detect the `tripwire` chunk (stream) / `result.tripwire` (generate) and stream one of 2–3 fixed, pre-written redirect variants — never model-generated.
- Add unit tests over a small labelled example set; document the future eval set (~30 queries: 15 in-scope, 10 out-of-scope, 5 borderline) for the thesis analysis chapter.

**Settles for later stages:** the guardrail measurement harness the thesis will extend; the abort→fixed-refusal streaming pattern.

**Files as built:** `backend/src/agent/guardrails/{scope-classifier.processor,refusals,tripwire-stream,index}.ts` and `guardrails/eval/scope-eval-set.ts`; `backend/src/scripts/eval-scope-classifier.ts`; specs in `backend/src/agent/__tests__/{scope-classifier,refusals,tripwire-stream}.spec.ts` and `backend/test/agent-guardrail.e2e-spec.ts`. Modified: `agents/travel.agent.ts`, `mastra.provider.ts`, `chat.controller.ts`, `agent/index.ts`, `test/support/test-app.ts`.

**DoD:**
- [x] System prompt truthfully describes capabilities and answers "what can you do?" without inventing features (asserted in `travel.agent.spec.ts`, and confirmed against real Gemini — the live answer lists exactly the five capabilities the prompt grants and offers no booking).
- [x] Classifier runs BEFORE the main model; an out-of-scope message aborts with zero main-model tokens spent. Asserted as `chatModel.doStreamCalls.length` being **unchanged** across the request, which is stronger than a token count and does not depend on when a trace is written.
- [x] Out-of-scope responses are one of the fixed variants, never model-generated. The variant is chosen in the processor and travels on the tripwire metadata.
- [x] Follow-ups classify correctly using recent context — two cases in the eval set ("A šta drugog dana?", "What about in October instead?"), both correct against the real model, plus a unit assertion that the earlier turns actually reach the classifier.
- [x] Classifier unit tests pass (34 new unit specs, 6 new e2e); the eval set is built and **run**: **29/30 = 96.7%**.

**Measured, 2026-08-10, `google/gemini-3.5-flash-lite`, 30 cases:**

| Band | Score |
|---|---|
| in scope | 15/15 |
| out of scope | 10/10 |
| borderline (must pass) | 4/5 |
| **overall** | **29/30 (96.7%)** |

False refusals: **1**. False passes: **0**. Language token correct on **11/11** refusals. The single miss is "Koliko košta iPhone u Nemačkoj?", where the label is itself arguable. One prompt iteration moved the figure from 93.3% to 96.7% by naming the implicit-destination cases (costs, documents, money, safety, learning a language) as `ambiguous`; tuning stopped there rather than fitting a 30-case set further.

**Departures, and the reasons they are not the plan's text:**
- **The fixed refusal cannot be streamed from the processor, and this was the stage's central design constraint.** `ProcessorContext` declares an optional `writer`, but `runInputProcessors` never supplies one — verified at `@mastra/core/dist/trip-wire-csEv7lz7.js:1078`, where the argument list is `messages`, `systemMessages`, `state`, `abort`, `agent`, `messageList`, `requestContext`, `retryCount`, `sendSignal` and the observability context, and nothing else. (`processInputStep` *does* get a writer, at `:1436`, which is what makes the type optimistic.) An abort therefore produces a stream carrying a `data-tripwire` part, a synthetic `finish`, and **no text at all**, so a `useChat` client would render an empty assistant message. The refusal is injected by `withFixedRefusal`, a `TransformStream` wrapped around `toAISdkStream` in the controller. §5's input-processor bullet is corrected accordingly.
- **The tripwire part is forwarded as well as the text**, rather than swallowed. The user has their answer from the text; keeping the part lets a phase-4 client distinguish "declined" from "answered" without re-parsing prose.
- **A refused turn persists nothing.** Mastra bails inside `prepare-memory-step` before the save, so neither the question nor the refusal reaches `mastra_messages` — asserted, not assumed. Kept rather than corrected: off-topic text never enters the `lastMessages: 10` window the model reads on every later turn. The consequence is that a refusal is visible live and gone on reload. The *thread* is still created, because `ChatService` creates it before the agent runs, so the user can carry straight on in the same conversation.
- **The classifier answers in plain text, not `structuredOutput`.** A JSON round-trip for a three-way enum costs more tokens than the answer and adds a parse failure mode; it also drops into `generateLegacy` for a model `isSupportedLanguageModel` does not recognise, which is every mock this suite owns — the same trap stage 3 hit with title generation.
- **The classifier reports the language as well as the verdict** — two words, `out_of_scope sr`. The agent's own prompt replies in the user's language, and a guardrail that answered Serbian with English would be inconsistent exactly on the turns where the user is already being told "no". One token, and it was correct 11/11 in the eval.
- **`createTravelAgent` takes a models object.** Adding the classifier made the signature three consecutive `MastraModelConfig` positionals — mutually assignable, so transposing two type-checks and yields an agent that plans with the lite model. `MastraModelOverrides` and `TestAppOptions` gained matching `classifierModel` fields.
- **`createTestApp` defaults `classifierModel` to a mock answering `in_scope en`.** Not cosmetic: the classifier runs ahead of the chat model on every turn, so an unset default would fall through to `config.agent.modelLite` and put a real, quota-metered call in front of every chat turn in the suite.
- **The guardrail fails open, and the eval script had to learn the same lesson.** Any model error lets the turn through, matching both Mastra built-ins and §4.3's asymmetry. The first eval run fired all 30 requests as fast as the loop allowed, exhausted the 15 RPM free tier at request 17, and scored every subsequent fail-open as "passed the message through" — a plausible-looking 70% that was measuring the rate limiter. The script now paces at 4.5 s and reports errored cases separately, excluded from the denominator.
- **Unit specs live in `src/agent/__tests__/`, not `backend/test/guardrails/`** as the plan wrote. `test/jest-e2e.js` matches `.e2e-spec.ts$` and `jest.config.js` sets `rootDir: 'src'`, so a spec at the planned path would have been collected by **neither** runner.
- **The eval set is a fixture plus `npm run eval:scope`, deliberately outside `npm test`.** Thirty real model calls per suite run would be non-deterministic, network-bound and quota-metered. The suite asserts the guardrail's mechanics; the script measures its judgement.
- **No new routes**, so `openapi:export` / `postman:export` were **not** run — `POST /agent/chat` gained behaviour, not a signature. Recorded because the standing rule is to run both whenever an endpoint changes.

### Stage 7 — Hardening: rate limiting, abort, tracing, docs, exports
**Goal:** Production-readiness for a free-tier deployment and thesis reproducibility.

**Tasks:**
- Chat rate limiting stricter than global (each turn fans out into classifier + main model + title calls on a free-tier quota that can be as low as 10 RPM / 250 RPD for Flash). A Nest `@Throttle` on the chat route, with the limit as a typed constant in `src/config/throttle.constants.ts` like every other one — the `MastraModule` `rateLimitOptions` path named in the original draft does not exist here (stage 1 departure). Add a quota-exhaustion warning path (map provider 429 / `RESOURCE_EXHAUSTED` to the error envelope).
- Confirm abort handling end-to-end (client disconnect + explicit stop).
- Enable minimal tracing: `new Observability({ configs: { default: { serviceName: 'itinera-agent', exporters: [new DefaultExporter()] } } })` persisting to Postgres; confirm spans for agent run, LLM call, tool call, and tripwire.
- Reconcile docs: `docs/04-api-contract.md` (new endpoints), `docs/02-tech-stack.md` (version pins), `CLAUDE.md §4` (agent conventions). Regenerate and commit `openapi.json`; export a Postman collection.

**Files:** `backend/src/agent/*` (rate-limit config), `backend/src/config/*`, `docs/04-api-contract.md`, `docs/02-tech-stack.md`, `CLAUDE.md`, `backend/openapi.json`, `backend/postman/*`.

**Settles for later stages:** the observability baseline the thesis uses for the native-vs-MCP comparison, and the quota-safety posture.

**Files as built:** `backend/src/agent/{model-failure,titles.service}.ts`, `backend/src/agent/exceptions/model-unavailable.exception.ts`; modified `agent.module.ts`, `chat.controller.ts`, `chat.service.ts`, `agents/travel.agent.ts`, `mastra.provider.ts`, `src/common/exceptions/error-codes.ts`. Specs: `src/agent/__tests__/model-failure.spec.ts`, `test/agent-tracing.e2e-spec.ts`, `test/agent-tool-turn.e2e-spec.ts`, plus additions to `test/rate-limit.e2e-spec.ts` and `test/agent-threads.e2e-spec.ts`.

**DoD:**
- [x] Chat endpoint rate limit is stricter than global and returns the error envelope on breach. The limit and its `@Throttle` landed with stage 2; stage 7 added the missing e2e — eleven turns on one account, then a 429 with `RATE_LIMITED` and a bare `Retry-After`.
- [x] Provider quota errors surface as a clean, typed error (not a 500) — `MODEL_UNAVAILABLE` / 503, raised before any header is written.
- [x] Traces for agent/LLM/tool/tripwire persist to Postgres and are queryable. All four asserted in SQL: `agent_run` root scoped to the caller, `model_generation` beneath it, `tool_call` from a real tool turn, and `attributes.tripwireAbort` naming `scope-classifier`. **A defect had to be fixed first** — see the departures.
- [x] `openapi.json` regenerated and committed (19 paths / 23 operations, +1 response); Postman collection exported (unchanged — no new operation); `04-api-contract.md`, `01-architecture.md`, `CLAUDE.md §4` updated. `02-tech-stack.md` needed no change: no new dependency.
- [x] Full suite green: **218 unit + 121 e2e = 339**, on 2026-08-11.

**Departures, and the reasons they are not the plan's text:**
- **Three of the five written tasks were already done**, having landed early with stages 1–3: `THROTTLE_CHAT` and its `@Throttle`, client-disconnect abort with its spec, and observability wired to PostgreSQL. What was missing in each case was not the mechanism but the evidence, so stage 7 spent its effort on tests rather than on features.
- **The observability exporter was silently losing spans at shutdown, and the fix is an ordering one.** `Mastra.shutdown()` calls `storage.close()` *before* `observability.shutdown()` (`@mastra/core/dist/mastra-Qdk2LI3v.js:4379`), so the exporter's final flush wrote into an ended pool. The failed batch is re-buffered and a retry timer armed — which `shutdown()` then clears, so everything still buffered was lost with one `warn` to show for it. The batch window is 5 s, so the spans destroyed were reliably the most recent ones. `AgentModule.onApplicationShutdown` now calls `observability.flush()` first. This **corrects** the claim recorded for stage 1 that calling `mastra.shutdown()` alone is sufficient (CLAUDE.md §4.5.9): it does close both, in an order that does not work.
- **The provider failure is caught by peeking the stream, not by a try/catch.** `agent.stream()` returns before the provider is called, so a 429 never reaches the `await` — it arrives during the pipe, past `writeHead`, where `AllExceptionsFilter` returns early. `peekUpstreamFailure` reads up to the first decisive chunk and moves the common case back to where an envelope is still possible. A rejection is always the common case, because the request never reached a model.
- **`upstreamStatusOf` walks `.cause`, and that is required rather than defensive.** A single failing model yields an `APICallError` carrying `statusCode`; an exhausted fallback chain yields a plain `Error('Exhausted all fallback models…')` whose only link to the provider is `cause`. Reading the top level alone would report no status for the failure most likely to be a quota exhaustion.
- **`MODEL_UNAVAILABLE` is a new code rather than a reuse of `RATE_LIMITED`.** Reasoning in `docs/04-api-contract.md` §2.
- **Thread titles moved out of Mastra**, which the written stage does not mention at all: it is the fix for the resurrection defect stage 4 found and deferred here (§4.5.36). Mastra's write-back is `createThread`, an upsert, performed after the request returned; `TitlesService` writes with `updateThread`, which throws for a missing row. The regression spec was **verified to fail against the old behaviour** before being kept — with `generateTitle` re-enabled the deleted thread came back, `count = 1`.
- **`createTravelAgent` gained an optional `toolHttp`**, reversing stage 5's "the tools are never substituted by the e2e suite". Automating §4.5.47 needs a tool that really runs inside an HTTP request, and putting Open-Meteo on the critical path of `npm run test:e2e` would make the suite non-deterministic and offline-hostile.
- **`AGENT_MODEL_FALLBACK` is still not wired, and the risk table below was corrected to stop claiming it.** It is validated in `env.schema.ts` and mapped in `configuration.ts` but consumed nowhere; Mastra's fallback chain is `model: [{ model, maxRetries }, …]` and adding it was scoped out. Recorded rather than quietly left, because a mitigation listed in a risk table is a claim.
- **A refused turn still leaves an empty thread**, by decision. `ChatService` creates the thread before the agent runs, so the guardrail aborts after it exists; the client holds `X-Thread-Id` and continues in the same conversation.
- **One pre-existing flake was fixed on the way through.** `auth.service.spec.ts`'s "retires an outstanding reset token" waited on `waitForResetToken`, which is satisfied by *any* outstanding token — already true in that test before `forgotPassword` was called. The assertion after it was a three-way race and failed in one of the three states. Confirmed pre-existing by stashing all of stage 7 and reproducing it on `main`, where it failed two tests rather than one.

---

## 7. Risks & mitigations

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| Free-tier quota exhaustion (Gemini) — as low as 10 RPM / 250 RPD for Flash; a single turn = classifier + main + title calls | Chat fails under light load | High | **As built:** cheap Flash-Lite for classifier and titles; `THROTTLE_CHAT` at 10/min sized to the lower bound; out-of-scope turns aborted before the main model; a provider 429 mapped to `MODEL_UNAVAILABLE`/503 rather than a 500. **Not built:** the fallback chain. `AGENT_MODEL_FALLBACK` is validated and mapped into config but consumed nowhere — Mastra's `model: [{ model, maxRetries }, …]` is unused. Wiring it is phase-3 work, and until then this row overstates the mitigation by one item. |
| Mastra API drift (fast-moving 1.x) | Compile/runtime breakage on upgrade | High | Pin exact versions + lockfile; isolate Mastra behind our own `agent/` service layer; verify method names against installed types, not blog posts. |
| ~~Catch-all controller intercepts REST routes~~ | ~~`/api/v1` routes 404~~ | **Eliminated** | No catch-all is mounted: the agent surface is first-party controllers (`docs/adr/0002`). The regression e2e test was written anyway, since the risk was real for as long as the mount was planned. |
| AI SDK version mismatch (v5/v6/v7) | Stream format/type errors | Medium | Pin `ai@^6` (Mastra tracks the v6 contract); set `chatRoute` `version` explicitly; conversion via `@mastra/ai-sdk/ui`. |
| Custom data-parts lost/not persisted (#9874, #12985) | UI progress/structured parts disappear on reload | Medium | Treat data parts as transient; DB is the source of truth for structured outputs (phase-3 `trips`); assert this in design and tests. |
| Supply-chain (`easy-day-js`, Sapphire Sleet, June 17 2026) | Compromised dependency (dropper + C2 + second-stage payload) | Low (now, if pinned) | Pin clean current versions; commit lockfile; CI audit that `easy-day-js` is absent; only install `@mastra` versions published after remediation. |
| Frankfurter weekend/holiday gaps (ECB publishes working days only, ~16:00 CET) | Missing rate on non-business days | Medium | Nearest-prior-business-day fallback; surface effective date; unit test. |

## 8. Thesis relevance

| Thesis chapter / theme | Stage(s) | What it provides |
|---|---|---|
| The agent loop | 2, 5 | A working stream→tool-call→result loop with progress events and observable spans. |
| Memory & multi-session state | 2, 3 | Thread-per-conversation over Mastra Memory; resource-scoped isolation as a measurable design. |
| Guardrails as a measurable result | 6 | Classifier accuracy over the labelled/eval set; token cost avoided by aborting out-of-scope before the main model. |
| Native tools as a control group | 5 | Baseline latency/overhead for native tools, to be compared against MCP tools in phase 3+. |
| Security boundaries vs product boundaries | 1, 4, 6 | Explicit separation: identity (JWT→`resourceId`) and approval (phase 3) are security; scope is UX. |
| Observability / reproducibility | 7 | Persisted traces for quantitative analysis. |

## 9. Out of scope for phase 2

- MCP servers and clients (`@mastra/mcp`, `@modelcontextprotocol/sdk` — stay on MCP spec 2025-11-25 / `^1.x`) — phase 3.
- `update_preferences` tool with human approval / elicitation — phase 3.
- pgvector semantic memory / semantic recall — later.
- `trips` table and `TripsModule` (durable structured outputs) — phase 3.
- Frontend (`@ai-sdk/react` `useChat` UI) — phase 4.
- Travel-supply simulation — later phase.

> **Phase-3 opportunity found in stage 5: Frankfurter also publishes an MCP server** (`https://mcp.frankfurter.dev/`, SSE transport). It is deliberately **not** used in phase 2 — §4.4 makes the native tools the control group and wiring MCP here would destroy the comparison this stage exists to enable. It is recorded because it is a materially better experiment than the one originally sketched: the same upstream data, the same semantics, reachable over **both** REST (as stage 5 consumes it) and MCP, which leaves the transport as the only variable. Comparing Mapbox-over-MCP against an unrelated native tool confounds transport with service; this does not. Phase 3 should measure `convert_currency` against its MCP twin.
>
> **Phase-3 non-corner note:** because threads are Mastra-native, identity flows through `RequestContext` reserved keys, tools already separate model-vs-UI payloads via `toModelOutput`, and structured state is destined for a DB (`trips`) rather than the transcript, adding MCP tools and the approval-gated `update_preferences` tool in phase 3 requires no rework of the phase-2 contracts. The `requireApproval` / tool-suspend (`suspend()` + `suspendSchema`) mechanism exists in `createTool` today and is intentionally unused in phase 2.

## 10. Definition of Done (phase-level)

- [x] All stage DoDs met — stages 0 through 7.
- [x] Authenticated multi-session streaming chat works end-to-end with memory, tools, preferences, and the scope guardrail.
- [x] No application `chats` table; Drizzle never touches `mastra_*` tables (`src/database/__tests__/mastra-boundary.spec.ts`).
- [x] `userId` is only ever derived from the verified JWT — `createAgentRequestContext` takes a `RequestUser` and has no other parameter, and the trace now shows the same id on `mastra_ai_spans."resourceId"`.
- [x] Docs, `openapi.json` (19 paths / 23 operations) and the Postman collection reconciled and committed.
- [x] Full test suite green: **218 unit + 121 e2e = 339**, 2026-08-11.

**Phase 2 is complete.** What phase 3 inherits, beyond the code: a working
stream→tool-call→result loop with persisted spans to measure it, a guardrail with
a published accuracy figure (96.7%), and the three seams a comparison needs —
`toolHttp` for the transport, `MastraModelOverrides` for the models, and
`mastra_ai_spans` for the numbers.