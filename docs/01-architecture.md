# 01 — Architecture

> System architecture, repository layout, and backend module structure.
> **Backend-focused, and deliberately so.** The frontend now exists and phase 4
> is complete, but its structure, laws and conventions live in
> [`06-frontend-conventions.md`](06-frontend-conventions.md) — this document owns
> the system and the backend, that one owns the client. What is corrected here is
> only where this file made a *claim* about the frontend (§2, §2.1).
>
> Status: living document. Last updated 2026-08-20 (plan 04 stage 6).

---

## 1. System context

```
┌──────────────────────────────────────────────────────────────────────┐
│  BROWSER                                                             │
│  frontend/ — Vite + React 19 + TypeScript + Tailwind + shadcn/ui     │
│  • auth screens        • streaming chat        • map / itinerary     │
└───────────────┬──────────────────────────────────────────────────────┘
                │ HTTPS  ·  REST (JSON)  +  streaming responses
                │ Authorization: Bearer <access token>
                │ Cookie: refresh_token (httpOnly, auth routes only)
┌───────────────▼──────────────────────────────────────────────────────┐
│  backend/ — NestJS 11 on Express 5                                   │
│                                                                      │
│  /api/v1/auth      AuthModule      register, login, refresh, reset…  │
│  /api/v1/users     UsersModule     profile of the signed-in user     │
│  /api/v1/health    HealthModule    liveness / readiness              │
│  /api/v1/trips     TripsModule     saved itineraries       (phase 3+)│
│  /api/v1/bookings  BookingsModule  simulated reservations   (phase 5)│
│  /api/v1/agent     AgentModule     agent + streaming chat   (phase 2)│
│                                                                      │
│  Cross-cutting: global JwtAuthGuard · Zod validation · Swagger ·     │
│                 throttling · structured logging · exception filters  │
└───┬─────────────────────┬────────────────────┬───────────────────────┘
    │                     │                    │
    ▼                     ▼                    ▼
┌─────────────┐   ┌────────────────┐   ┌──────────────────────────────┐
│ PostgreSQL  │   │ SMTP           │   │ MCP servers        (phase 3+)│
│ 18          │   │ Mailpit (dev)  │   │ • Mapbox MCP     (external)  │
│ + PostGIS   │   │ gospaleks.rs   │   │ • travel-profile (own)       │
│ + pgvector  │   │ (production)   │   │ • travel-supply  (own, ph.5) │
└─────────────┘   └────────────────┘   └──────────────────────────────┘
                                       ┌──────────────────────────────┐
                                       │ Native tools       (phase 2+)│
                                       │ Open-Meteo · Frankfurter FX  │
                                       └──────────────────────────────┘
                                       ┌──────────────────────────────┐
                                       │ LLM provider       (phase 2+)│
                                       │ Google Gemini / OpenRouter   │
                                       └──────────────────────────────┘
```

The backend is a **single deployable process**. The agent is not a separate
service: the Mastra runtime is constructed inside NestJS and reached through the
application's own controllers, so authentication, logging, and configuration are
shared rather than duplicated. Mastra's own HTTP adapter is deliberately not
mounted — [`adr/0002`](adr/0002-first-party-agent-http-surface.md).

---

## 2. Repository layout

Backend and frontend are **independent projects**. There is no workspace tool,
no shared package, and no root `package.json`. Each project has its own
dependencies, lockfile, lint configuration, and build.

```
itinera/
├─ CLAUDE.md                   # session entry point for Claude Code
├─ README.md                   # human-facing: what this is, how to run it
├─ docker-compose.yml          # PostgreSQL (PostGIS + pgvector), Mailpit
├─ .gitignore
│
├─ infra/
│  └─ db/
│     ├─ Dockerfile            # only if no image carries PostGIS and pgvector
│     └─ init/                 # runs once on an empty volume; creates itinera_test
│
├─ docs/                       # source of truth — see CLAUDE.md §2
│  ├─ 00-project-overview.md
│  ├─ 01-architecture.md       # this file
│  ├─ 02-tech-stack.md
│  ├─ 03-backend-conventions.md
│  ├─ 04-api-contract.md
│  ├─ 05-security-model.md     # threat model for the agentic surface
│  ├─ 06-frontend-conventions.md  # the client's own laws — see the note below
│  ├─ 07-agent-skills.md
│  ├─ adr/                     # architecture decision records (as needed)
│  ├─ eval/                    # measured results — generated, do not hand-edit
│  └─ plans/                   # 01 … 04, all complete
│
├─ backend/                    # NestJS API — see §3
│
└─ frontend/                   # Vite + React 19 SPA — structure in 06, not here
```

### 2.1 Consequence of independent projects: the API contract

Without a shared package, the two projects cannot share Zod schemas directly.
The contract flows in one direction instead:

```
backend Zod schemas  →  nestjs-zod  →  OpenAPI document  →  openapi.json
                                                              │
                              ┌───────────────────────────────┴──────────┐
                              ▼                                          ▼
                    frontend: hand-written Zod                  Postman collection
                    schemas per feature, verified
                    against the live backend
```

**This diagram used to say `openapi-typescript` + `openapi-fetch`, and that is
not what was built.** Plan 04 decision D5 chose a hand-written Zod schema layer
per feature, and a generated client is explicitly out of that phase's scope. The
reason is recorded there and holds up: `openapi.json` is **not** a usable
description of this API's failures — every `>= 400` response in it is
description-only with no `content` and no schema, and there is no `ErrorResponse`
among its component schemas, so a generated client types every error body as
`unknown`. The streaming chat endpoint is not describable by it either. A
generated client would therefore have covered the easy half of the contract and
left the two halves that actually bite.

Rules that follow:

- **The backend is the single source of truth for the API contract**, and
  `openapi.json` is how it is published. What changed is the *consumer*, not the
  direction.
- **The frontend hand-writes its request and response types, as Zod schemas
  under each feature's `api/schemas.ts`** — and because they are hand-written,
  they are **verified against the live backend** rather than trusted. Every stage
  of phase 4 ran that verification (17 + 25 + 38 + 50 checks), which is what the
  generated client would otherwise have given for free on the parts it can
  describe. Schemas written from a *document* rather than from the wire have been
  wrong twice in this project; `CLAUDE.md` §4.8.13 is the case that cost the most.
- `openapi.json` is **generated and committed** at `backend/openapi.json`, so a
  contract change is visible in code review as a diff.
- Regenerating it is part of the definition of done for any endpoint change.

---

## 3. Backend structure

```
backend/
├─ src/
│  ├─ main.ts                     # bootstrap: logger, helmet, CORS, Swagger, listen
│  ├─ app.module.ts               # composition root — global guards, pipe, filter
│  ├─ app.setup.ts                # routing conventions shared with the export script
│  ├─ swagger.ts                  # the single DocumentBuilder configuration
│  │
│  ├─ config/
│  │  ├─ env.schema.ts            # Zod schema for process.env — fail fast
│  │  ├─ configuration.ts         # typed config factory
│  │  ├─ logger.config.ts         # pino options, including redaction
│  │  └─ config.module.ts
│  │
│  ├─ common/
│  │  ├─ decorators/              # @Public, @CurrentUser
│  │  ├─ filters/                 # AllExceptionsFilter
│  │  ├─ exceptions/              # DomainException hierarchy, ERROR_CODES
│  │  ├─ utils/                   # crypto helpers, time helpers
│  │  └─ types/                   # RequestUser + the Express.User augmentation
│  │
│  ├─ database/
│  │  ├─ database.module.ts       # global module exporting the Drizzle client
│  │  ├─ database.service.ts      # ping() — connection-level, not per-aggregate
│  │  ├─ drizzle.provider.ts      # pg Pool + drizzle(pool, { schema })
│  │  ├─ schema/
│  │  │  ├─ index.ts              # re-exports everything (Drizzle needs one object)
│  │  │  ├─ users.ts
│  │  │  ├─ refresh-tokens.ts
│  │  │  ├─ verification-tokens.ts
│  │  │  ├─ travel-profiles.ts
│  │  │  ├─ trips.ts
│  │  │  └─ bookings.ts
│  │  ├─ migrations/              # generated by drizzle-kit + handwritten SQL
│  │  └─ seeds/
│  │
│  ├─ modules/
│  │  ├─ auth/                    # phase 1 — see docs/plans/01
│  │  │  ├─ strategies/           # JwtStrategy, JwtRefreshStrategy
│  │  │  ├─ guards/               # JwtAuthGuard (global), JwtRefreshGuard
│  │  │  ├─ decorators/           # @RefreshToken, @ClientContext
│  │  │  ├─ dto/ · exceptions/
│  │  │  └─ refresh-cookie.ts     # the only place the cookie's attributes exist
│  │  ├─ users/                   # phase 1 — owns users AND travel_profiles
│  │  ├─ mail/                    # mail.service.ts + templates/ (typed functions)
│  │  ├─ health/                  # controller + indicators/ (database, smtp)
│  │  ├─ trips/                   # phase 3 — owns trips; /api/v1/trips
│  │  │  ├─ dto/                  #   itinerary.schema.ts — the closed plan shape
│  │  │  └─ exceptions/           #   not-found, access-denied, unreadable
│  │  └─ bookings/                # phase 5 — owns bookings; /api/v1/bookings
│  │     ├─ dto/                  #   summary vs full: the snapshot is read once
│  │     └─ exceptions/           #   not-found, access-denied, snapshot-unreadable
│  │
│  ├─ scripts/
│  │  ├─ export-openapi.ts        # writes openapi.json without starting the server
│  │  ├─ migrate.ts               # migrations + Mastra's own tables; --test targets e2e
│  │  └─ send-preview-emails.ts   # renders every template into Mailpit
│  │
│  ├─ agent/                      # phase 2 — not a module under modules/, a sibling
│  │  ├─ agent.module.ts          #   lifecycle: init at boot, flush then shutdown last
│  │  ├─ request-context.ts       #   the identity contract — hard rule 4 lives here
│  │  ├─ mastra.provider.ts       #   MASTRA_INSTANCE, the single Mastra object
│  │  ├─ model-failure.ts         #   provider 429/outage → a typed 503, before the pipe
│  │  ├─ stream-response.ts       #   the HTTP edge: convert, peek, then pipe
│  │  ├─ controllers/             #   /api/v1/agent — first-party, see adr/0002
│  │  │  ├─ agent.controller.ts   #     GET /agent/status
│  │  │  ├─ chat.controller.ts    #     chat, approval and resume — each route beside its twin
│  │  │  └─ threads.controller.ts #     threads, history, pending-approval/-selection
│  │  ├─ services/                #   grouped, unlike a feature module — see 03 §1
│  │  │  ├─ index.ts              #     the seven services; there is no controllers barrel
│  │  │  ├─ agent.service.ts      #     the entry point into the Mastra runtime
│  │  │  ├─ chat.service.ts       #     opens a turn; threads.service.ts owns ownership
│  │  │  ├─ approvals.service.ts  #     the two HITL services, one discovery between them
│  │  │  ├─ selections.service.ts #     …and their predicates, which must not be merged
│  │  │  ├─ suspended-runs.service.ts  # that shared discovery — §4.10.39
│  │  │  └─ titles.service.ts     #     names a thread with a write that cannot resurrect it
│  │  ├─ agents/                  #   the travel agent and its instructions
│  │  ├─ context/                 #   what the prompt is built from — profile injection
│  │  ├─ config/                  #   storage (PostgresStore) and observability
│  │  ├─ guardrails/              #   the scope guardrail — runs before the main model
│  │  │  ├─ scope-classifier.processor.ts  # Mastra input processor; aborts via tripwire
│  │  │  ├─ refusals.ts           #     the fixed redirects, per language
│  │  │  ├─ tripwire-stream.ts    #     writes the refusal into the UI message stream
│  │  │  └─ eval/                 #     the labelled set behind npm run eval:scope
│  │  ├─ tools/                   #   native tools — the only outbound HTTP in src/
│  │  │  ├─ http.ts               #     the transport seam: injected fetch, timeout, Zod
│  │  │  ├─ open-meteo.ts         #     geocoding + forecast clients
│  │  │  ├─ frankfurter.ts        #     exchange-rate client (API v2)
│  │  │  ├─ progress.ts           #     transient data-agent-step chunks
│  │  │  └─ *.tool.ts             #     get_weather_forecast, convert_currency
│  │  └─ dto/
│  └─ mcp/                        # MCP: clients out, and one server of our own
│     ├─ mcp.constants.ts         #   server names, allowlists, budgets, timeouts
│     ├─ mcp.config.ts            #   server definitions (pure, testable)
│     ├─ mcp.service.ts           #   the MCPClient, lazily connected
│     ├─ mcp.module.ts            #   exports MCP_TOOL_LOADER, owns shutdown
│     ├─ eval/                    #   the native-vs-MCP measurement's inputs
│     │  ├─ currency-eval-set.ts  #     the labelled set behind npm run eval:mcp
│     │  └─ spans.ts              #     reads mastra_ai_spans; the only reader in src/
│     ├─ travel-profile/          #   the server this project exposes
│     │  ├─ travel-profile.constants.ts  # tool ids, resource URIs, prompt names
│     │  ├─ travel-profile.types.ts      # the two data seams: profile + trips
│     │  ├─ travel-profile.source.ts     # real bindings (UsersService, TripsService)
│     │  ├─ travel-profile.demo.ts       # demo bindings (stdio only)
│     │  ├─ tool-context.ts              # callerFrom — the one identity read
│     │  ├─ elicitation.ts               # confirmWrite, shared by both write tools
│     │  ├─ profile.tools.ts             # get_traveler_profile, update_preferences
│     │  ├─ trip.tools.ts                # list_past_trips, save_trip
│     │  ├─ profile.resources.ts         # the composed MCPServerResources
│     │  ├─ trip.resources.ts            # traveler://trips/{id} + its enumeration
│     │  ├─ profile.prompts.ts           # plan_trip, refine_itinerary
│     │  └─ travel-profile.server.ts     # MCPServer — not in the barrel
│     └─ travel-supply/           #   the second server's surface (plan 05)
│        ├─ travel-supply.constants.ts  # tool ids, the selection mode
│        ├─ supply-source.ts            # THE seam — one interface, one switch
│        ├─ supply.schemas.ts           # StayOption, its card projection, and
│        │                              #   the suspend / resume payloads
│        └─ travel-supply.tools.ts      # search_stays — suspends or returns
│
├─ test/                          # e2e specs
├─ drizzle.config.ts
├─ openapi.json                   # generated, committed
├─ Dockerfile
├─ .env.example                   # committed, mirrors config/env.schema.ts
└─ package.json
```

### 3.1 Layering rules

Three layers per feature module, with a strict dependency direction:

```
Controller  →  Service  →  Repository  →  Drizzle
   HTTP        business       data           SQL
```

| Layer | Responsibility | Must not |
|---|---|---|
| **Controller** | HTTP shape only: route, status code, validation, Swagger decorators, cookie handling | Contain business rules or touch the database |
| **Service** | Business rules, orchestration, transactions, domain exceptions | Know about HTTP, `Request`, `Response`, cookies, or status codes |
| **Repository** | Database queries for one aggregate, returns domain objects | Contain business rules or throw HTTP exceptions |

A service that needs to signal failure throws a **domain exception**; a global
filter maps it to an HTTP status. This keeps services testable and reusable —
important because phase 2 calls the same services from agent tools, where there
is no HTTP request at all.

### 3.2 Module boundaries

- A module owns its database tables. Another module reaches that data through
  the owning module's **service**, never by querying its tables directly.
- `UsersModule` owns `users` **and `travel_profiles`**, and exports
  `UsersService` — the only way into either table from outside.
- `AuthModule` owns `refresh_tokens` and `verification_tokens`, and imports
  `UsersModule`. It never queries `users` — though it does inject `DRIZZLE` to
  **open** transactions that span both modules, handing the executor down rather
  than issuing the statement itself. See §4.3.
- **Why `travel_profiles` sits with users rather than in a module of its own.**
  Registration writes the account and its empty profile in one transaction. A
  transaction spanning two modules would mean handing a `DrizzleTransaction`
  across a module boundary, which is exactly the coupling this ownership rule
  exists to prevent. Phase 2 stage 4 gave the profile real content — a closed,
  versioned preferences document and the two `/users/me/preferences` routes — and
  it stayed here, because the argument above is about the registration
  transaction and that has not changed. A module of its own remains cheap to
  extract later; unwinding a cross-module transaction would not be.
- **`TripsModule` owns `trips`** and exports only `TripsService`. It has two
  consumers rather than one: its own controller, and `AgentModule`, whose
  `mastra.provider.ts` binds the service into the `save_trip` and
  `list_past_trips` tools. Going through the service rather than the repository
  is what makes the ownership check unavoidable — `TripsService.requireOwned` is
  the single place a trip is proved to belong to the caller, so there is no path
  by which an agent tool could read a row without it.
- **`BookingsModule` owns `bookings`** and exports only `BookingsService`, with
  the same two consumers for the same reason — its own controller, and
  `AgentModule` binding it into the supply tools through
  `createUserBookingStore`. It is the one module here that **imports another
  domain module**: `TripsModule`, because a booking may be filed against a trip
  and a `tripId` that came from a model must be proved to belong to the caller
  before it is written. That proof is `TripsService.requireOwned`, so this module
  asks the module that owns the table rather than querying it — the same posture
  `AuthModule` takes towards `users`.
- **There is no `POST /bookings`, and it is the structural half of a security
  claim** rather than a missing endpoint. A booking is written only by
  `create_booking`, which is approval-gated, so the human gate is the *sole*
  path into the table (`docs/05-security-model.md` §4). `DELETE` moves a status
  to `cancelled` and never removes a row.
- **Why `trips` is its own module where `travel_profiles` is not.** The argument
  that keeps profiles inside `UsersModule` is the registration transaction, and
  it does not apply here: a trip is created long after the account, by a
  different actor, in a transaction of its own. Nothing writes a user and a trip
  together, so there is no cross-module transaction to avoid.
- `MailModule` is a leaf: it depends on nothing but configuration, and everything
  may depend on it.
- `DatabaseModule` and `ConfigModule` are global.
- **`AgentModule` owns no table.** Mastra owns everything prefixed `mastra_`
  and builds it from its own schema; the Drizzle schema never mentions those
  names, and a spec enforces it
  (`src/database/__tests__/mastra-boundary.spec.ts`). The module owns the
  *lifecycle* instead: it initialises the store at boot and shuts Mastra down
  after the HTTP server closes. It reads application data through
  `UsersService`, like any other module — since stage 4 that is literal rather
  than aspirational: `AgentModule` imports `UsersModule`, and `mastraProvider`
  injects `UsersService` to give the agent the profile loader it renders into
  the system prompt. Since plan 03 stage 5 it imports `TripsModule` the same way,
  for the same reason.
- **`McpModule` owns the connections to third-party MCP servers**, and exports a
  loader function rather than the client. That shape is the boundary: nothing in
  `AgentModule` knows a transport exists, so the e2e suite substitutes the loader
  without constructing an `MCPClient` — which matters more than it sounds,
  because `MCPClient`'s constructor throws when two instances share a
  configuration and `createTestApp` builds a dozen applications. The module owns
  a lifecycle too, and it is not optional: `@mastra/mcp` installs
  `SIGTERM`/`SIGHUP` handlers on first connect, so `onApplicationShutdown`
  disconnects before `AgentModule` flushes observability. NestJS runs those
  hooks children-first, and `AgentModule` imports this one, so the order follows
  from the import.
- **`mcp/travel-profile/` is the server this project *exposes*, and it owns no
  table either.** It reads and writes through two interfaces — a
  `TravelProfileSource` and, since stage 5, a `TravelTripSource` — each bound to
  the owning module's service for the agent and to an in-memory demo document for
  the stdio entry point. The split is the security boundary rather than a
  convenience: an MCP request over stdio carries no identity at all, so the stdio
  process is given no import path to `UsersService`, `TripsService`, Drizzle or
  `pg`, and a spec walks the import closure to keep that true for code not yet
  written. That spec matches on file *role* (`*.service.ts`, `*.repository.ts`,
  …) rather than on module name, so it does not have to be edited when a fourth
  module appears. The reasoning and the rejected alternatives are
  [ADR-0003](adr/0003-stdio-first-custom-mcp-server.md). The server is
  deliberately **not** registered on the Mastra instance: that attaches no
  transport and mounts no route, and the agent gets its tools from
  `Agent({ tools })` regardless.
- **Two interfaces rather than one**, because the bindings differ: the real
  profile source needs `UsersService` and the real trip source needs
  `TripsService`, so one combined interface would force the provider to build a
  single object out of two Nest providers and would make either half
  unsubstitutable on its own.
- **`mcp/travel-supply/` is the second server's surface, and it exists to be
  replaced.** The simulated catalogue is the part most likely to be swapped for
  a real provider after the defence, so the supply enters the system through
  exactly one interface (`SupplySource`) and one environment variable
  (`SUPPLY_PROVIDER`). Two rules make that structural rather than aspirational,
  and both are static specs written **before** the code they guard: nothing
  outside this directory may import `travel-supply/simulation/`, and nothing
  inside it may call `Math.random` — a catalogue that is not reproducible under
  `SEED` is a mock rather than a simulation, and that difference is a claim the
  thesis makes.

  **Off means absent, never a null object.** `SUPPLY_PROVIDER=off` resolves to
  `TravelAgentDeps.supplySource === undefined`, so the tools are never built. A
  null-object source would still put them in the agent's set, still ship their
  JSON Schema to the provider on every turn, and still make the generated prompt
  claim a capability the deployment does not have — which is the failure mode
  `renderToolGuidance` was written to prevent. `travel.agent.spec.ts` asserts
  that the tool set and the prompt are byte-identical with the switch off, and
  that spec was proven to fail when the switch is eroded.

  Unlike `travel-profile`, the agent and a future stdio entry point may share
  **one** binding of this interface, because a catalogue holds no per-user data.
  ADR-0003's demo/real split applies to `bookings`, which is per-user, and that
  gets its own store when it arrives.
- **`mcp/eval/` is inputs and readers for a measurement, not a runtime
  concern.** `currency-eval-set.ts` is a labelled fixture in the same spirit as
  `agent/guardrails/eval/`; `spans.ts` is the **only code in `src/` that reads
  `mastra_ai_spans`**. It is here rather than under `src/database/` for a
  reason that is easy to trip over: `mastra-boundary.spec.ts` scans
  `src/database/` and forbids any mention of a `mastra_` table there, so putting
  a span reader in the obvious place would fail the suite. Neither file is
  imported by any module; both are reached only from `src/scripts/eval-mcp.ts`.
- **`agent/tools/` is the backend's only outbound HTTP**, added in stage 5. It
  calls two keyless third-party services (Open-Meteo, Frankfurter) and no
  internal one; a tool that needs application data goes through the owning
  module's service exactly as a controller would. Since stage 4, Frankfurter is
  reachable a *second* way — over MCP, through `@mastra/mcp`'s own transport —
  but that path does not go through this directory at all, and the twin is
  registered only by the measurement harness, never by `buildMcpServers`
  ([ADR-0004](adr/0004-measure-mcp-overhead-at-the-tool-boundary.md)). The transport lives in one
  file, `tools/http.ts`, which uses the runtime's own `fetch` and takes it as a
  **parameter** so specs run with no network. Two rules bind anything added
  here:
  - **A tool never throws.** It returns a result carrying `ok: false` and a
    reason the agent can say. A tool runs inside a response that has already
    begun streaming, and `AllExceptionsFilter` returns early once
    `response.headersSent` (§6 and `docs/04-api-contract.md` §6.2), so an
    exception would truncate the reply rather than produce the error envelope.
    This is the one place where the "services throw domain exceptions" rule of
    §3.1 does **not** extend outward: the tool boundary converts, it does not
    propagate.
  - **A tool is not a module.** It owns no table, holds no state, and is
    constructed by `createTravelTools()` inside `createTravelAgent`.

### 3.3 How identity reaches the agent

The agent runs on behalf of a user, and which user is the one thing the model
must never influence (CLAUDE.md hard rule 4). The path is deliberately short:

```
Authorization: Bearer …
   → JwtAuthGuard → JwtStrategy.validate()      signature only, no database (adr/0001)
   → req.user = { id, email }
   → @CurrentUser() in AgentController
   → createAgentRequestContext(user)            src/agent/request-context.ts
   → RequestContext { MASTRA_RESOURCE_ID_KEY }
   → AgentService → Mastra
   → get_traveler_profile's execute()           reads the key back; takes no input at all
```

`createAgentRequestContext` accepts a `RequestUser` and nothing else. There is
no parameter for a request, a body or a `resourceId`, so a client-supplied
identity is not filtered out — it has nowhere to enter. Everything downstream
reads the caller from the context rather than from its own arguments, which
keeps the trust boundary in one function.

The last line of that path arrived with the travel-profile server, and it is the
first tool that reads *one specific user's* row. Two things make hard rule 4
structural there rather than asserted. `get_traveler_profile` declares an
**empty input schema**, so there is no argument through which a model could name
a user; `update_preferences` reuses the same closed `strictObject` patch schema
`PATCH /users/me/preferences` validates against, which rejects an unknown key
rather than stripping it. And when the key is absent — which is every MCP request,
since `@mastra/mcp` builds a fresh `RequestContext` from the transport — the
source answers `null` and the tool declines, instead of falling back to anything.

The personalisation of the prompt hangs off the same key. `MASTRA_RESOURCE_ID_KEY`
is what the agent's `instructions` function reads to load a travel profile, so the
profile in the prompt and the conversation in memory are scoped by one value from
one source. The context itself stays a **single key**: `RequestContext` values are
written into `mastra_ai_spans` by `serializeForSpan()`, so preferences carried
there would be persisted with every trace. They are loaded at prompt-resolution
time and go no further.

The conversation continues from there:

```
ChatService.run(context, message, threadId?)
   → thread created, or loaded and checked against resourceIdFrom(context)   403 / 404
   → agent.stream(message, { memory: { thread, resource }, requestContext, abortSignal })
   → ScopeClassifierProcessor.processInput()                                  src/agent/guardrails/
        → lite model on the last 3 messages → "<verdict> <language>"
        → out_of_scope? abort() → TripWire, and the main model never runs
   → tools resolved per model step                                            src/agent/agents/
        → createTravelTools(...)                                              native, constructed
        → McpService.listTravelTools()                                        memoised; lazy connect
        → wrapMcpTools(...)                                                    src/agent/tools/mcp-tools.ts
             budget keyed on the RequestContext, so it spans the whole turn
   → instructions resolved per request from requestContext                    src/agent/agents/
        → UsersService.findPreferences(resourceId)                            the same id, no second source
        → withToolGuidance(INSTRUCTIONS, mcpToolIds)                          src/agent/context/
        → withTravelProfile(..., preferences)                                 src/agent/context/
   → MastraModelOutput
   → toAISdkStream(output, { from: 'agent', version: 'v6' })                 UI message chunks
   → withFixedRefusal(stream)                                                 src/agent/guardrails/
        → a data-tripwire chunk becomes text-start/text-delta/text-end
   → peekUpstreamFailure(stream)                                              src/agent/model-failure.ts
        → provider rejected? ModelUnavailableException → 503 envelope
   → pipeUIMessageStreamToResponse({ response, stream })                      SSE to the client
   → TitlesService.ensureTitle(...)  (unawaited, skipped when refused)        src/agent/services/titles.service.ts
```

A turn that calls the one **write** tool does not finish there. `update_preferences`
declares `requireApproval`, so Mastra suspends the run before `execute` and the
stream ends in an approval request; the rest of the turn happens on a second
request:

```
POST /agent/chat/approval { threadId, approved, toolCallId? }
   → createAgentRequestContext(user)                                          the same one function
   → ThreadsService.requireOwned(context, threadId)                           403 / 404
   → agent.listSuspendedRuns({ threadId, resourceId })                        src/agent/services/approvals.service.ts
        → read from mastra_workflow_snapshot, not from process memory
   → agent.approveToolCall | declineToolCall({ runId, toolCallId,
                                               requestContext })
        → resumeStream({ approved }, …) — input processors do NOT re-run
   → update_preferences' execute() finally runs, reading the same reserved key
   → prepareAgentStream → sendAgentStream                                     src/agent/stream-response.ts
```

**The client never names the run**, and that is the identity argument rather than
a convenience. It names a conversation, and the lookup is filtered by the
`resourceId` the JWT produced — so answering somebody else's approval has no
field to travel through, exactly as `get_traveler_profile` has no field through
which a user could be named. The `runId` does reach the browser inside the
stream, because a client rendering the AI SDK's own approval UI needs it; nothing
reads it back.

Two consequences worth stating. Because the lookup is storage-backed, a pending
approval survives a redeploy and can be answered by a different instance — and
since there is no in-memory fast path, every approval exercises that. And because
`requestContext` is passed to the resume, identity re-enters through the *same*
one function on the second request as on the first; omitting it would leave the
tool unable to identify a caller, which is safe but silently saves nothing.

**The peek is where the last error envelope is still possible.** `agent.stream()`
returns before the provider has been called, so a quota rejection does not
surface from the `await` — it surfaces while the stream is being piped, by which
point `AllExceptionsFilter` returns early on `headersSent` and the only thing
left to do is truncate. Reading the stream up to its first decisive chunk moves
that failure back to the near side of `writeHead`, where it can be a 503 with a
code a client can branch on. On a healthy turn it waits for the first chunk the
client was waiting for anyway.

**Titles are written by us, with an update rather than an upsert.** Mastra's own
title generation is disabled per call. It performed its write-back with
`createThread`, whose store call is an unconditional upsert, and it runs after
the request has returned — so a title landing after the user deleted the thread
re-created it. `TitlesService` writes with `updateThread`, which throws for a row
that no longer exists, so the race stops having a bad outcome instead of merely
becoming less likely. The model and instructions stay declared on the agent's
memory config, so there is still exactly one place that says which model names a
thread.

**A turn can also pause for a *choice* rather than for permission, and that is a
second route rather than a variant of the first.** `search_stays` suspends the
run with a list of options; the traveller picks one and the run continues:

```
POST /agent/chat/resume { threadId, toolCallId?, resumeData }
   → createAgentRequestContext(user)                                          the same one function
   → ThreadsService.requireOwned(context, threadId)                           403 / 404
   → SuspendedRunsService.list({ threadId, resourceId })                      src/agent/services/suspended-runs.service.ts
        → the same storage query the approval route makes, one service
        → branch on requiresApproval FIRST                                    src/agent/services/selections.service.ts
   → resumeSchema looked up by the tool name FROM THE SNAPSHOT                src/mcp/travel-supply/selection.ts
   → resumeData validated twice, both before the stream begins
        → against that resumeSchema
        → against the option ids the run actually offered
   → agent.resumeStream(resumeData, { runId, toolCallId, requestContext })
   → search_stays' execute() resumes, re-checks availability at the same price
   → prepareAgentStream → sendAgentStream                                     src/agent/stream-response.ts
```

Four things about it are decisions rather than mechanics.

**The branch on `requiresApproval` comes first, and merging the two predicates
would fail silently.** On a `listSuspendedRuns` entry `args` and
`suspendPayload` are **mutually exclusive** — an approval carries the first, a
suspension the second — so a shared predicate written to match `args` skips
every suspension and reports that nothing is pending. That is why there is no
`ResumeService`-shaped abstraction over both: what the two genuinely share is
only the *finding*, which is `SuspendedRunsService`.

**`resumeData` is validated twice, and the second check has no framework
equivalent.** Mastra validates against `resumeSchema` too, but it does so *inside*
the resumed run — past `writeHead`, where `AllExceptionsFilter` returns early on
`headersSent` — so its verdict arrives as an error object buried in a tool result
rather than as an error envelope. Validating first is the only way a malformed
body is a 400. The second check, that the chosen id is one the run actually
offered, exists only here.

**The schema is looked up in a static registry, never through
`agent.listTools()`.** That call resolves the agent's dynamic `tools` function,
which awaits the MCP loader — so on a cold process, rejecting a malformed body
would first spawn `npx -y @mapbox/mcp-server` and wait for a registry download.
The registry is also *more* correct than the alternative: only tools this project
wrote can suspend, so it can only ever find right answers. It is a `Map` rather
than an object literal, because the key comes from a stored snapshot and
`literal['constructor']` is truthy.

**The client never names the run here either**, and the identity argument is the
one the approval route already makes. `pending-selection` is its recovery twin,
and it answers **200 with `{ pending: null }`** rather than 404, for the same
reason `pending-approval` does: one question, one response shape. A run waiting
on an approval is `null` on the selection route and vice versa — the routes are
told apart by the run, not by the caller.

**Tools that arrive over MCP are wrapped before the model ever sees them.**
`src/mcp/` owns *reaching* a server — the client, the stdio configuration, the
lazy connect, the allowlist — and exports exactly one thing to the rest of the
application: a loader function. `src/agent/tools/mcp-tools.ts` owns *how such a
tool behaves inside a turn*, and it exists because a third-party tool was not
written under this project's rules. Three of them matter:

- **It must never throw.** `@mastra/mcp`'s own `onToolError: 'return'` is set
  and does not suffice — it inspects a result that came back, while the call
  itself still rejects on transport failure, timeout and abort. A throw here
  truncates the reply, for the same `headersSent` reason as everything else in
  this section.
- **It must be bounded.** Mapbox has no upstream spending cap, so the number of
  calls one turn may make is enforced here. The counter is keyed on the turn's
  `RequestContext` rather than held in a closure, because the agent's `tools`
  field is resolved once per *model step* — a closure bounds a step, which for
  a looping agent bounds nothing. It is keyed **per server** as well as per
  turn: the servers have unrelated cost models, and one shared counter would let
  a free currency lookup spend a paid map lookup.
- **It must be able to be absent.** No Mapbox token means no server, no tools,
  and a system prompt that stops claiming the capability. That is the state the
  whole test suite runs in.
- **It must say which service failed.** Every user-visible string the wrapper
  produces — the progress labels, the budget refusal, the failure sentences — is
  resolved from the tool's server prefix rather than written literally. It was
  literal (`'map'`) while Mapbox was the only server, which would have had a
  failed currency conversion telling the user the *map* service could not
  answer. The currency label is deliberately the same word the native
  `convert_currency` tool already passes to `describeUpstreamFailure`, so the
  two arms of the stage 4 comparison fail in identical wording.

**Why the refusal is written at the very end of that chain and not where it is
decided.** An input processor cannot emit into the stream: Mastra passes it no
`writer` (`processInputStep` gets one, `processInput` does not), and an abort
produces a stream carrying a `data-tripwire` part, a synthetic `finish` and no
text whatsoever. The classifier therefore chooses the refusal, attaches it to the
tripwire's metadata, and `withFixedRefusal` — a `TransformStream` around the UI
stream — turns it back into assistant text several layers later. For every turn
that is not refused the wrapper is a pass-through.

The guardrail is a **product** boundary, not a security one, and the two are
separated on purpose: identity (hard rule 4, above) and phase 3's approval gate
are the security boundaries, and the classifier deliberately **fails open** —
any model error lets the turn through, because refusing a real traveller because
of a provider hiccup is the more expensive failure.

**The ownership check in `ThreadsService` is the enforcement, not a second
opinion.** An earlier version of this paragraph called it a duplicate of what the
reserved context key already enforces inside Mastra; that is true only of the
*agent* path. `MASTRA_RESOURCE_ID_KEY` constrains the turn the model runs —
which conversation it reads and writes — and nothing else. The four REST
operations reach the store directly: `listThreads`, `recall`, `updateThread` and
`deleteThread` act on whatever thread id they are handed, and Mastra's own memory
documentation states plainly that "the memory system doesn't enforce access
control" and that the caller must authorise before querying. So for
`GET /agent/threads`, the history endpoint, the rename and the delete,
`requireOwned` is the only thing standing between a user and someone else's
conversation. It also produces this project's error envelope — 403 for another
user's thread, 404 for one that does not exist — where the framework would
produce something else or nothing at all.

Two consequences of streaming that the rest of the API does not have. The
response cannot carry application fields, because its body belongs to the AI
SDK's protocol — the thread id travels in an `X-Thread-Id` header instead. And a
failure after the first byte cannot be an error envelope, because the status
line is gone; `AllExceptionsFilter` detects that case and closes the response
instead of throwing `ERR_HTTP_HEADERS_SENT` on top of the original fault.

This is also why no framework router is mounted: Mastra's generic agent and
memory routes accept `resourceId` as an ordinary request field, and the
adapter that was supposed to override it does not
([`adr/0002`](adr/0002-first-party-agent-http-surface.md)).

---

## 4. Authentication architecture

```
POST /api/v1/auth/login
        │
        ▼
ZodValidationPipe ── email trimmed and lower-cased, then validated
        │
        ▼
AuthService.validateCredentials ── argon2id, or a dummy verify ──► user
        │
        ▼
TokenService
   ├─ access token  (JWT, ~15 min)  ──► response body ──► kept in memory by SPA
   └─ refresh token (JWT, ~7 days)  ──► httpOnly cookie, Path=/api/v1/auth
                                        SHA-256 hash stored in refresh_tokens

Subsequent requests
        │  Authorization: Bearer <access>
        ▼
Global JwtAuthGuard ── JwtStrategy verifies signature and expiry
        │
        ▼
req.user = { id, email }        ← @CurrentUser() in controllers
        │
        ▼  (phase 2+)
Mastra request context: requestContext.set('userId', req.user.id)
        │
        ▼
Agent tool: reads userId from the request context, NEVER from model input
```

### 4.1 Token design

| | Access token | Refresh token |
|---|---|---|
| Lifetime | 15 minutes | 7 days |
| Transport | `Authorization: Bearer` header | httpOnly, Secure, SameSite cookie |
| Storage on client | Memory only, never `localStorage` | Browser cookie jar, not readable by JS |
| Storage on server | None (stateless) | SHA-256 hash row, for rotation and revocation |
| Rotation | N/A | Every use; the old token is immediately invalidated |
| Reuse detection | N/A | Presenting an already-rotated token revokes the whole token family |

The refresh cookie path is `/api/v1/auth` — wide enough that `logout` can read
and clear it, narrow enough that it is not sent with ordinary API calls.

Access-token verification reads **no database** — the signature and expiry are
the whole check, and that is a decision with consequences worth reading:
[ADR-0001](adr/0001-no-database-lookup-when-verifying-an-access-token.md).
Concretely, revocation means "no new access token can be minted", bounded by
`JWT_ACCESS_TTL`, not "no existing access token works".

Five details of the implementation are not derivable from the table:

- **The refresh payload carries a random `jti`.** Two tokens minted for the same
  user inside the same second would otherwise be byte-identical — same claims,
  same `iat`, same `exp`, therefore the same signature and the same SHA-256 —
  and would collide on the unique index over `token_hash`.
- **`family_id` is generated by PostgreSQL** (`uuidv7()` in the insert), like
  every other identifier in the schema, so the column stays time-ordered and no
  identifier is minted in application code.
- **Rotation claims the token with one conditional statement:**
  `UPDATE … SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL
  RETURNING …`. If it returns a row, the caller won the claim; if it returns
  nothing but the row exists, the token had already been spent, which is the
  reuse signal. A "select, check, then update" sequence would let two concurrent
  requests both read a token as valid and both mint a replacement. Expiry is
  judged from the returned row rather than from the JWT's own `exp`, so a token
  replayed after expiry still reaches the reuse check — the family it belongs to
  may well still be live.
- **`JwtRefreshStrategy` sets `ignoreExpiration: true`**, for exactly that
  reason. Rejecting an expired cookie at the guard would stop it before the reuse
  check runs, which would make stealing a refresh token undetectable simply by
  waiting a week. Expiry is judged once, from the row.
- **Both strategies pin `algorithms: ['HS256']`.** Accepting whatever algorithm a
  token claims is the algorithm-confusion foot-gun — `"alg":"none"`, or a public
  key treated as an HMAC secret, would otherwise verify.

### 4.2 Why this shape

- **Stateless access tokens** scale horizontally and work naturally with
  streaming responses, which is what phase 2 needs.
- **Access token in memory** removes the XSS exfiltration path that
  `localStorage` opens; the 15-minute lifetime bounds the damage if it leaks.
- **Refresh token in an httpOnly cookie** is unreadable by JavaScript; rotation
  plus family revocation turns a stolen token into a detectable event rather
  than silent long-term access.
- **Identity as a trust boundary** matters more here than in a typical CRUD API,
  because in phase 2 a language model influences which tools run. Deriving
  `userId` exclusively from a verified token means no model output, and no
  prompt injection, can cross from one user's data to another's.

### 4.3 Single-use token pattern (verification and password reset)

Both email verification and password reset use the same mechanism:

1. Generate 32 cryptographically random bytes, encode base64url → this is the
   value that goes in the emailed link.
2. Store only its SHA-256 hash in `verification_tokens`, with a type, an expiry,
   and a `used_at` column.
3. On redemption: hash the presented value, look it up, check type, expiry, and
   that `used_at` is null; mark it used inside the same transaction as the
   action it authorises.

Step 3 is a single `UPDATE … WHERE token_hash = $1 AND type = $2 AND used_at IS
NULL AND expires_at > now() RETURNING user_id`, for the same reason rotation is:
checking and marking in one statement leaves no window in which two simultaneous
redemptions both see an unused token. Unknown, wrong type, expired and already
spent are indistinguishable to the caller — all four are `INVALID_TOKEN` — so
nothing is lost by not telling them apart. `VerificationTokenService.redeem`
accepts an optional executor, which is how the reset flow runs the redemption,
the password write and the session revocation as one transaction.

Plain hashing (not argon2) is correct here: these tokens have 256 bits of
entropy and are short-lived, so they are not brute-forceable — the slow hash
that passwords need would only add latency.

**Who opens the transaction.** The token lives in `AuthModule` and the row it
authorises a write to usually does not — email verification flips
`users.email_verified`, and password reset writes `users.password_hash`. So
`AuthService` injects `DRIZZLE`, calls `db.transaction()`, and passes the
executor to both `VerificationTokenService.redeem` and the owning module's
service (`UsersService.markEmailVerified`, `UsersService.setPassword`). That is
not a hole in the module boundary in §3.2: `AuthModule` still issues no statement
against `users`; it supplies the transaction and `UsersModule` runs the query
inside it. Every service method that can be enlisted this way takes the executor
as an optional trailing parameter, exactly as repository methods do.

Password reset is the four-statement version of that shape: redeem the token,
write the new hash, mark the address verified, and **revoke all refresh tokens**
for that user — the last on the assumption that a reset may be a response to
compromise. Marking the address verified belongs in the same transaction rather
than in a follow-up because it is justified by the same evidence: the token was
delivered to the mailbox and redeemed, which is precisely what an
`email_verification` token proves. Access tokens already issued are unaffected
(`docs/adr/0001`), so "all sessions" means refresh tokens and the window is
bounded by `JWT_ACCESS_TTL`.

`change-password` runs the same transaction without the redemption: it verifies
the current password through `AuthService.validateCredentials` — inheriting
login's exception and its timing equalisation rather than reaching for
`PasswordService` directly — then writes the hash and revokes every refresh token
*except* the one presented on the request.

---

## 5. Streaming and authentication *(phase 2 note, decided now)*

The agent endpoint streams. The browser `EventSource` API cannot send custom
headers, so it cannot carry a bearer token. The decision is therefore:

> **Streaming uses `fetch`-based streaming, not `EventSource`.**

`useChat` from `@ai-sdk/react` already uses `fetch` internally, so the
`Authorization` header works normally and no cookie-based fallback — with its
CSRF surface — is needed. Never place a token in a query string: query strings
leak into server logs, proxies, browser history, and `Referer` headers.

---

## 6. Request lifecycle

```
Request
  → pino-http                   request id, method, path, duration, redaction
  → Helmet, CORS
  → ThrottlerGuard              rate limiting
  → JwtAuthGuard                global; bypassed by @Public()
  → ZodValidationPipe           body, query, params validated at the boundary
  → Controller → Service → Repository → PostgreSQL
  ← ZodSerializerInterceptor    response schema strips anything not declared
  ← AllExceptionsFilter         domain exception → HTTP status → error envelope
Response
```

The two guards are registered in that order in `AppModule`, and the order is
load-bearing: an unauthenticated flood is rejected before it costs a signature
verification. Guards also run **before** pipes, which is why no guard in this
codebase reads a request body — a guard would see the raw one, not the normalised
one, and `users.email` is lower-case by CHECK constraint.

Request logging is `pino-http`'s job alone. It already records method, path,
status, duration and a per-request id, so a separate `LoggingInterceptor` would
be a second system logging the same events — the kind of duplication this
project rejects elsewhere for schemas. The id it generates is echoed in the
`X-Request-Id` response header and carried into the error envelope, so one
value ties a user's report to the log line.

Auth is **deny by default**: `JwtAuthGuard` is registered globally and routes opt
out with `@Public()`. The reverse — remembering to protect each new route — is
the failure mode that produces accidentally open endpoints.

---

## 7. Local infrastructure

`docker-compose.yml` at the repository root runs only what cannot run in
process:

| Service | Image | Ports | Purpose |
|---|---|---|---|
| `db` | Built from `infra/db/Dockerfile`: `postgis/postgis:18-3.6` plus `postgresql-18-pgvector` | 5432 | Application data, and later Mastra memory and vector search |
| `mailpit` | `axllent/mailpit` | 1025 (SMTP), 8025 (UI) | Captures every outgoing email in development; nothing leaves the machine |

The database image is built rather than pulled because no published image carries
both extensions — `postgis/postgis` ships PostGIS alone and `pgvector/pgvector`
ships pgvector alone. PostGIS is the harder of the two to build from source, so
it is the base and pgvector is installed from the PGDG apt repository the image
already trusts. Installed versions: PostGIS 3.6.4, pgvector 0.8.5.

The `db` service also mounts `infra/db/init/`, whose scripts run once on an empty
data volume and create `itinera_test` for the end-to-end suite. Tests truncate
tables, so a separate database — not a schema — keeps them structurally unable to
reach development data.

The API itself runs on the host in watch mode during development. A `Dockerfile`
exists for the demo build, but day-to-day work does not containerise the API —
the rebuild loop is not worth the isolation.

Extensions are enabled by the **first migration**, not by the image:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
```

This keeps the schema reproducible on any PostgreSQL that has the extensions
available, and makes the requirement explicit in version control. It is also
what makes the managed deployment work unchanged: Neon offers both extensions,
so the same migration that builds a local database builds the deployed one.

### 7.1 Deployed topology

Development is one machine and one origin. The deployment is three services and
two origins, and the difference is load-bearing rather than incidental — the
full runbook is [`08-deployment.md`](08-deployment.md), and the one decision
that shapes everything else is
[`adr/0007`](adr/0007-one-registrable-domain-for-the-deployed-system.md).

| Piece | Runs on | Hostname |
|---|---|---|
| SPA | Vercel | `itinera.gospaleks.rs` |
| API | Azure Container Apps (Consumption profile, scales to zero — ADR-0009) | `itinera-api.gospaleks.rs` |
| PostgreSQL | Neon | — |

Both hostnames are subdomains of **one registrable domain**, which is what keeps
the request from the SPA to the API cross-*origin* but same-*site*. The refresh
cookie is `sameSite: 'strict'`, so a split across two registrable domains would
stop it being sent at all and every session would end silently fifteen minutes
after sign-in. Nothing in `src/` changes for the deployment as a result — the
CORS configuration phase 4 already added (`exposedHeaders`) covers the
cross-origin half.

The one genuinely new piece of configuration is `TRUST_PROXY`. The platform's
ingress terminates TLS and forwards, so without a hop count Express reports the
platform's address as `req.ip` and the global throttler buckets every caller
together. It defaults to `0`, because setting it where there is no proxy lets a
client dictate its own `X-Forwarded-For` and reset its own rate-limit bucket.

Two operational properties follow from the hosting rather than from the design,
and both are stated in `08-deployment.md` because they are invisible in code:
the Neon compute suspends after five minutes and has a monthly allowance, so no
platform probe touches `/health/ready`, which would keep the database awake
around the clock — and since the API itself scales to zero, nothing may poll
it on a timer either, or it never sleeps; and migrations run as a separate step in the deployment workflow, out of
the same image that is about to be deployed, because putting them in the
container entrypoint would race replicas and turn a failed migration into a
crash loop that hides its own cause.

Changes reach production through one workflow, `release.yml`, run from `dev`
(ADR-0008): it versions the release from its Conventional Commits, deploys the
API, waits until `/health/live` reports that version — the image carries it as
`APP_VERSION` — and only then moves `main`, which is what Vercel deploys the SPA
from. So the frontend cannot go live ahead of the backend it calls.

---

## 8. Data model

```
users ──────1:1────── travel_profiles
  │
  ├──1:N──── refresh_tokens        (rotation, family-based revocation)
  ├──1:N──── verification_tokens   (email verification, password reset)
  ├──1:N──── trips                 (saved itineraries; phase 3 stage 5)
  └──1:N──── bookings              (simulated reservations; phase 5 stage 4)
                 │
                 └──N:1──── trips  (nullable, ON DELETE SET NULL)
```

Primary keys are `uuidv7()`, generated by PostgreSQL 18 natively. Unlike random
v4 identifiers they are time-ordered, so inserts append to the end of the primary
key index rather than scattering through it, and rows sort by creation time.

| Table | Notes |
|---|---|
| `users` | `email` is stored lower-cased, enforced by `CHECK (email = lower(email))` rather than by convention, so the unique index genuinely guarantees one account per address; `password_hash` is nullable so a future social-login user can exist without one; `email_verified` is a boolean, false by default and non-blocking |
| `travel_profiles` | `user_id` is both primary key and foreign key — the 1:1 relationship and the ownership boundary are expressed in the schema itself. Created automatically at registration so no later code has to handle a missing profile. `preferences` is one `jsonb` document governed by a closed, versioned Zod schema at the service boundary rather than by columns, so a new preference costs no migration; the `home_city` column phase 1 carried was dropped in migration 0002 once `homeCity` became one of its fields. PostGIS and pgvector columns are added by hand-written SQL migration, and `home_location` will be derived from `preferences.homeCity` rather than stored beside it. |
| `refresh_tokens` | `token_hash`, `family_id`, `expires_at`, `revoked_at`, plus context (`user_agent`, `ip`) for the future "active sessions" view |
| `verification_tokens` | `token_hash`, `type` (enum), `expires_at`, `used_at` |
| `trips` | `title`, `status` (`trip_status` enum), `itinerary` `jsonb`, timestamps. The plan is one document governed by a closed, versioned Zod schema at the service boundary, exactly as `preferences` is. **There are deliberately no `destination`, `start_date` or `end_date` columns** — all three live inside the document and `GET /trips` derives them with jsonb operators. That is migration `0002_drop_home_city`'s lesson applied before the mistake rather than after it. No PostGIS either: item coordinates are plain numbers in the document, and a `geometry` column would be the same second copy. `on delete cascade` from `users`, so account cleanup needs no statement of its own. |

**Mastra's tables are in the same database and have no foreign key to `users`.**
`mastra_threads.resourceId` holds a user id, but it is a plain text column:
Mastra owns those tables (§9.5), creates them itself, and cannot be given a
constraint pointing at an application table without breaking that boundary. Two
consequences, one live and one not:

- **Deleting an account leaves its conversations behind.** There is no cascade,
  so `mastra_threads` and `mastra_messages` rows outlive the user they belonged
  to, holding whatever the user said in them. Nothing in the product deletes an
  account yet, so this is a gap in a path that does not exist rather than a live
  leak — but it becomes one the moment account deletion is built, and it is the
  reason `createTestApp().close()` deletes those rows itself by raw SQL keyed on
  `resourceId` (the e2e suite creates and destroys users constantly, and orphans
  accumulated).
- **The intended fix is application-level, not a constraint.** Whichever service
  deletes a user calls `ThreadsService` to remove that user's threads first, in
  the same way `AuthService` opens a transaction and lets `UsersModule` run the
  statements against its own table (§4.3). A cascade would require Mastra's
  schema to know about ours, and a periodic reap job would leave a window in
  which deleted users' conversations are still readable by anything with
  database access.

---

## 9. Constraints carried from earlier decisions

These exist for reasons documented in `02-tech-stack.md`. They are listed here
because they constrain architecture directly.

1. **NestJS must run on the Express platform.** The original reason —
   `@mastra/nestjs` is Express-only — lapsed when that package was removed
   (ADR-0002), but every `app.use()` in `main.ts` is Express middleware and the
   streaming chat endpoint writes to the Express `Response`.
2. **No framework-supplied router is mounted.** The agent surface is
   first-party controllers under `/api/v1/agent`. `MastraModule` registers a
   catch-all `@All('*')` at the global prefix and cannot derive `resourceId`
   from the authenticated user; see
   [`adr/0002-first-party-agent-http-surface.md`](adr/0002-first-party-agent-http-surface.md).
3. **Express 5 changed wildcard syntax.** NestJS 11 runs on Express 5, so a bare
   `*` route throws; named wildcards (`/*splat`) are required.
4. **MCP stays on specification `2025-11-25` and SDK `1.x`.** The `2026-07-28`
   revision is out of scope for implementation.
5. **Mastra owns its own tables** in the same database. The Drizzle schema
   covers only application tables; migrations must never try to reconcile
   Mastra-managed ones.
