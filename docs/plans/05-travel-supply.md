# Plan 05 — Travel supply, option selection and simulated booking

**Document path:** `docs/plans/05-travel-supply.md`
**Project:** Itinera (bachelor's thesis practical component, Faculty of Electronic Engineering, University of Niš — "Agentski AI sistem zasnovan na velikim jezičkim modelima i Model Context Protocol-u za inteligentno planiranje putovanja", supervisor prof. dr Dragan Stojanović)
**Status:** Planned (not started)
**Author:** Lead engineer
**Last updated:** 22 August 2026

---

## 1. Purpose

Phase 5 closes the last step of the core user journey that nothing in the system yet demonstrates: `docs/00-project-overview.md` §3.1 item 6, *"where the agent is not confident, it presents options instead of choosing — the user picks."* It does so by adding a second custom MCP server, `travel-supply`, over a **simulated** catalogue of stays and activities, and by using Mastra's tool **suspend/resume** so that a search pauses the run with three or four options, the interface renders them, the user chooses, and the run continues with the choice. The chosen option is then booked through the approval gate phase 3 built.

After this phase the system shows the three levels of bounded autonomy side by side in one conversation — step visibility (phase 2), option selection (this phase) and action approval (phase 3) — and the thesis can state that the *definition-bound-to-a-source* pattern of ADR-0003 is a reusable design rather than a one-off, because a second server is built on it.

Two constraints from the repository owner shape every stage and are recorded here so a session does not optimise against them:

1. **This is simulation, and it need not be perfect.** When an API fact does not hold at install, the stage records a departure and either finds an alternative or narrows scope. Every stage names its *cut-first* item — the thing that goes if the part-time budget runs out — so the cut is a decision made now, not a scramble made later.
2. **The supply must be easy to switch off and easy to replace.** If the project continues after the defence, the simulated catalogue is the part most likely to be swapped for a real provider (the owner named a Booking.com MCP server as a candidate, which as far as is known is neither free nor publicly available — **[verify later, not in this phase]**). So the supply enters the system through one interface and one environment switch, and no tool, route, schema or screen may reach the simulation directly.

The register matches plans 02–04: precise, evidence-first, honest about what is *described* versus *implemented*. Section 5 lists which API facts were verified against current documentation and which can only be confirmed against the installed packages; stage 0 exists to discharge the latter before any feature code is written.

## 2. Status & prerequisites

**Phases 1–4 are COMPLETE** (`CLAUDE.md` §4). Facts this plan builds on, none of them re-derivable from a single file:

- **Identity.** `createAgentRequestContext(user)` is the only writer of `MASTRA_RESOURCE_ID_KEY`; tools read it and never take a `userId` (hard rule 4). `resumeStream` honours `requestContext` and passing it is mandatory (§4.6.36).
- **Approval.** `update_preferences` and `save_trip` carry `requireApproval: true`. The client never sends a `runId`: `POST /agent/chat/approval` finds the run through `listSuspendedRuns({ threadId, resourceId })` (§4.6.35). `GET /agent/threads/{id}/pending-approval` serves `args` from the snapshot. One `tool-call-approval` chunk becomes two v6 parts (§4.6.38). A declined call emits no chunk (§4.8.56). Input processors do not run on a resume (§4.6.37).
- **Concurrency.** Any tool with `requireApproval` *or a suspend schema* forces `toolCallConcurrency` to 1 for every turn (§4.6.41). The travel agent already pays this, so **nothing in this phase adds a concurrency cost**.
- **Streaming.** `prepareAgentStream` / `sendAgentStream` in `src/agent/stream-response.ts` are the two functions every streaming route must go through (§4.6.40). A tool never throws (§4.5.39); an MCP tool is wrapped by `wrapMcpTools` to keep that true (§4.6.9).
- **Tool results.** `ToolResultShieldProcessor` marks the result of any tool not in the allowlist of this project's own tool ids (ADR-0005). New first-party tools must be added to that allowlist or their results are marked as third-party content.
- **Custom server pattern (ADR-0003).** Tool definitions are parameterised by a source; the agent binds them to real data in-process, the stdio entry point binds them to a demo source and has **no import path** to `UsersService`, Drizzle or `pg` — enforced by `stdio-entrypoint.spec.ts`, which rejects `*.service.ts` / `*.repository.ts` / `*.module.ts` / `*.controller.ts` under `modules/` (§4.6.60). `new MCPServer({ id })` throws in CommonJS; omit `id` and call `setId()` (§4.6.23). stdout is the protocol (§4.6.24). A resource is readable only if `listResources` enumerates it (§4.6.56).
- **MCP path ignores `requireApproval`** (§4.6.21). By construction the same is true of anything that pauses a run — see decision 4.4.
- **Schemas reachable by a tool are wire formats for a provider's function-calling API** (§4.6.69): no `z.literal`, no non-string enums; `tool-schema-portability.spec.ts` guards the class.
- **Frontend.** `06-frontend-conventions.md` is the authority. The approval card is driven by the *tool part* (`part.approval !== undefined`), rehydrated after reload by patching the transcript from the snapshot (`withPendingApproval`, §4.8.54–55). Answers travel in `sendMessage`'s per-request `body` (§4.8.58). `?stream=<scenario>` fixtures are copied from live wire output and are the no-quota development path. Transient data parts never reach `message.parts` (§4.8.42).
- **Quota.** The chat tier is 5 requests/min, 20/day. Every live verification in this plan states its cost in turns.
- **Suite.** Backend 702 specs (503 unit + 199 e2e), `openapi.json` 23 paths / 30 operations; frontend 7 files / 40 specs. A session that finds different numbers is looking at its own work.

**Locked versions (do not change):** as in plan 03 §2 — `@mastra/core@1.57.0`, `@mastra/mcp@1.15.0` (exact, hard rule 5), `@modelcontextprotocol/sdk@1.30.0`, `@mastra/ai-sdk@1.7.2`, `ai@6.0.244` backend / `ai@6.0.256` + `@ai-sdk/react@3.0.259` frontend. MCP spec revision 2025-11-25.

**New dependencies:** **none planned** on either side. The PRNG is ~10 lines (decision 4.6). Hold expiry is lazy (decision 4.7), so `@nestjs/schedule` is not added. Any stage that finds it needs a package proposes it under hard rule 1 first.

## 3. Scope

### 3.1 Deliverables (numbered)

1. **`SupplySource` seam + `SUPPLY_PROVIDER` switch** — one interface over search/availability/hold/book, one environment variable (`off | simulated`), tools registered only when the provider is on, and the prompt telling the truth either way.
2. **Seeded deterministic catalogue** — stays and activities over a curated real skeleton (destinations, neighbourhoods, coordinates), synthetic content with season / weekend / lead-time / length-of-stay price dynamics and deliberate failure cases (sold out, over budget, minimum stay).
3. **`travel-supply` MCP server** — a second Mastra `MCPServer` exposing tools (`search_stays`, `search_activities`, `check_availability`, `hold_option`, `create_booking`), resources (`supply://destinations`, `supply://bookings/{id}`) and one prompt (`choose_stay`), over stdio against a demo source, Inspector-proven.
4. **Option selection via tool suspend/resume** — `search_stays` (and `search_activities`) suspend the agent run with 3–4 options; `POST /agent/chat/resume` continues it with the user's choice; `GET /agent/threads/{id}/pending-selection` serves the options for a reloaded page.
5. **Simulated booking** — `bookings` table, approval-gated `create_booking` linked to a trip, `hold_option` with lazy TTL expiry, `GET/DELETE /bookings` REST.
6. **Frontend** — option cards from the suspend part, a resume path through the same `useChat`, rehydration after reload, a bookings page, the booking shown on the trip detail, scripted fixtures for all of it.
7. **Documents** — ADR-0006 (two levels of human control: selection and approval), `05-security-model.md` updated for the new write surface, `04-api-contract.md`, `01-architecture.md`, `02-tech-stack.md`, `CLAUDE.md` §4.10/§4.11, a `docs/eval/` note if anything is measured.

### 3.2 Explicitly deferred (out of Phase 5 — see §9)

- Flights (the whole `search_flights` / IATA / airline skeleton). Stays and activities only, by decision with the owner.
- A real supply provider (Booking.com or any other). The seam exists so one can be added; none is.
- Live **MCP elicitation** in chat. Option selection here is a framework-level suspend; elicitation stays Inspector-proven (plan 03 decision 4.5).
- Streamable HTTP *serving* of either custom server (plan 03 stage 7 closure stands).
- Browser automation. The option cards and the resume path are verified the way the approval card was — a throwaway harness against the live backend plus a manual browser pass.
- Payments of any kind, even simulated card forms. A booking is a row with a status.

## 4. Decisions settled by this plan

### 4.1 The supply is a source behind a switch, and the simulation is one binding (→ reversibility)

`src/mcp/travel-supply/supply-source.ts` defines `SupplySource` — `searchStays`, `searchActivities`, `checkAvailability`, `hold`, `book`, `listDestinations` — and **nothing outside `src/mcp/travel-supply/` may import the simulation**. Two bindings exist: `createSimulatedSupplySource(seed, clock)` for the agent *and* the stdio entry point (there is no per-user data in a catalogue, so unlike `travel-profile` both paths may share the binding — the demo/real split of ADR-0003 applies to `bookings`, not to the catalogue), and later, `createBookingComSupplySource()` or similar, which does not exist. `SUPPLY_PROVIDER` in `env.schema.ts` is `z.enum(['off', 'simulated']).default('simulated')`; with `off`, `createTravelSupplyTools` is not called, no supply tool is in the agent's set, `renderToolGuidance` omits the supply sentence, `GET /agent/status` reports `capabilities.supply: false`, and the frontend hides the bookings navigation and the supply affordances. **Rationale:** the owner wants to be able to switch the feature off and to replace it with a real provider. A seam the tools are written against is what makes both a one-line change; a switch that removes the tools rather than stubbing them is what keeps the prompt honest (§4.6.13's lesson). The `bookings` table and its REST stay on either setting — a booking is the user's record regardless of who supplied the option.

### 4.2 Option selection is a tool suspend, not a tool output (→ ADR-0006)

`search_stays` declares `suspendSchema` (the options) and `resumeSchema` (`{ selectedOptionId }`), and its `execute` returns `await suspend(payload)` when no selection is present. The run pauses, the client renders cards, and `POST /agent/chat/resume` calls `agent.resumeStream(resumeData, { runId, toolCallId, requestContext })`. **Rationale:** the owner made framework-level suspend/resume mandatory, and it is the right call for the thesis — it is the mechanism the framework provides for exactly this, it is model-independent (the model cannot decide to skip the pause), it persists through `mastra_workflow_snapshot` like an approval, and it is a *second* HITL primitive distinct from approval: selection shapes *what* the agent does next, approval gates *whether* a change is committed. That distinction is ADR-0006. **Fallback, recorded now:** if stage 0 cannot prove the chunk→part chain on the installed build (§5, risks 1–3), `search_stays` returns its options as ordinary tool output with `toModelOutput` instructing the model to present them and wait, and the selection arrives as the next user message. Same cards, same data; what is lost is the framework guarantee, and the thesis says so.

### 4.3 Selection and approval share one route family but not one route

`POST /agent/chat/resume` is a new route rather than an extension of `/approval`. Both find the run through `listSuspendedRuns({ threadId, resourceId })` and both pipe the continuation through `prepareAgentStream` → `sendAgentStream`; the shared part is extracted into `ResumeService.requireSuspendedCall(context, threadId, toolCallId?)`, which returns the suspended call and whether it `requiresApproval`. **Rationale:** the two requests carry different bodies (`{ approved }` vs `{ resumeData }`), are validated by different `strictObject`s, and answer different suspension kinds; one route with a discriminated body would have to reject an approval answer to a selection call in a handler rather than at the schema. The branch on `toolCall.requiresApproval` is asserted both ways: approving a selection call and resuming an approval call are **400**, not silent no-ops. The client still never sends a `runId` (§4.6.35).

### 4.4 The MCP server cannot pause a run, so the stdio binding returns instead of suspending

Over MCP, `tools/call` is one request and one response; there is no channel on which a `tool-call-suspended` could reach a remote client, exactly as `requireApproval` is unread on that path (ADR-0003 finding 2). So `createTravelSupplyTools({ source, selection })` takes `selection: 'suspend' | 'return'`: the agent's copy suspends, the MCP server's copy returns the full option list as the tool result. **Rationale:** one definition with one switch is the honest way to ship a server whose search tool means the same thing on both paths while admitting that only one path can pause. The thesis states this as the third instance of the transport-asymmetry theme (ADR-0002/0003 and §4.6.41): a framework HITL primitive that exists on the in-process path and is structurally absent on the protocol path. `npm run verify:supply-server` asserts that `tools/call search_stays` over stdio returns options and does not hang.

### 4.5 Real skeleton from a curated, offline, attributed dataset — never from Mapbox

Destinations (~10, European, including Niš and Belgrade), their neighbourhoods and centre coordinates live in `src/mcp/travel-supply/data/destinations.ts`, hand-curated from GeoNames (CC BY 4.0, attributed in the file header and in `02-tech-stack.md`). Stay and activity coordinates are seeded offsets from a neighbourhood centre within a radius. The seed script is **offline**: no network call at seed time. **Rationale, and it is a legal one:** Mapbox's Product Terms (1 Oct 2025, §2.7) forbid using geocoding results "to develop a general database of points-of-interest, locations, addresses", and temporary geocoding results may not be stored at all; the permanent tier is paid and still carries the POI-database prohibition. A seed that stores Mapbox results would violate the terms of the one paid-capable account this project has. Open-Meteo geocoding (CC BY 4.0 per its terms, CC BY-NC per its GitHub — either satisfies a thesis) is used only by an optional `verify:supply-skeleton` script that checks the curated coordinates against a second source; Overpass/OSM (ODbL) is not used, because a stored POI table is close enough to a derivative database that share-alike could attach. Mapbox stays what it is: the runtime map and the live geospatial tools.

### 4.6 Deterministic generator: `splitmix32` over a SHA-256-derived seed, multiplicative price factors

`src/mcp/travel-supply/simulation/prng.ts` implements `splitmix32` (full 2³² period, ~8 lines, no dependency) seeded from the first four bytes of `sha256(`${SEED}:${destination}:${checkIn}:${nights}:${kind}`)` via `node:crypto`. Price is `base × season(month) × weekend(dow) × leadTime(daysUntilArrival) × lengthOfStay(nights) × noise(seeded)`, each factor a small table or clamped linear curve with its parameters in one typed constants file. Failure cases — sold out, minimum-stay, over budget — are rolls from the same stream, so they are reproducible. **Rationale:** the question this answers at a defence is "why is this a simulation and not a mock": the same query returns the same result on any machine, the dynamics are the standard revenue-management levers (season, day-of-week, booking curve, LOS), and the agent meets problems it must reason around. `SEED` is an environment variable so the demo can be re-rolled and a thesis figure can cite the seed it was produced with. `Math.random` is forbidden in `src/mcp/travel-supply/` by a static spec, the way `process.env` is elsewhere.

### 4.7 Holds expire lazily; a booking is a row with a status

`hold_option` creates a `bookings` row in status `held` with `expires_at = now + 15 min`; `create_booking` (approval-gated) flips an unexpired hold to `confirmed` or books directly if no hold exists. Expiry is evaluated on read inside the same transaction (`held AND expires_at < now()` → treated and written as `expired`). **Rationale:** PostgreSQL has no row TTL, a sweeper needs `@nestjs/schedule` (a dependency with no other consumer, hard rule 1) and multi-instance locking this deployment will never need, and a hold that expires the moment someone looks at it is indistinguishable from one that expired on a timer for every purpose this demo has. **`hold_option` is the cut-first item of stage 4**: `create_booking` alone is the booking story; the hold is the nicer one.

### 4.8 Verification budget is part of the plan

Every live check is priced in chat turns against the 20/day tier, and every stage's DoD lists which boxes rest on a mock model, which on a throwaway harness against the live backend, and which on a person in a browser (§4.8.39's honesty, carried forward). Stage 0 spends **0** turns; the whole phase is budgeted at **≤ 12** live turns, which is less than one day's quota spread across stages.

## 5. Key API facts verified (August 2026)

Checked against current Mastra / AI SDK / MCP documentation and GitHub issues, not old posts. `[API DRIFT]` where reality differs from older material; `[verify at install]` where only the installed bundle can settle it. **Stage 0 discharges every `[verify at install]` below before stage 3 starts.**

> **Reconciled 2026-08-23, at the end of stage 0.** Every `[verify at install]` below is now settled — from the installed bundle, from `backend/node_modules/@mastra/core/dist/docs/`, and from `test/agent-suspend.e2e-spec.ts` running against a real database. **Five of them came back differently from what this section assumed**, and the two that matter most are collected here so a session reading only §5 does not miss them:
>
> 1. **A suspend emits ONE part, and never touches the tool part.** `convertMastraChunkToAISDKv6` special-cases `tool-call-approval` and returns *two* parts (`@mastra/ai-sdk/dist/index.js:9194-9213`); `tool-call-suspended` falls through to the single-part switch at `:9022-9033` and yields only `data-tool-call-suspended`. It carries **no `transient` flag**, so it does reach `message.parts` live. But there is no `tool-approval-request` twin, so nothing sets `toolInvocation.state`, and the tool part sits at `input-available` — indistinguishable from a call still running. `ai@6`'s tool-part `state` union has **no `suspended` member**, so this is structural. **Consequence for stage 5:** the card source is not "data part *or* tool part" — it is **live → the data part, reloaded → the snapshot**, with no third option.
> 2. **`args` and `suspendPayload` are mutually exclusive** on a `listSuspendedRuns` entry (`agent-Dj30gJa3.js:34243-34257`): an approval entry has `args`, a suspension has `suspendPayload`. This section says an entry carries both. **Consequence for stage 3:** `ApprovalsService.pendingCallOf` requires `isArgsRecord(call.args)` to match, so the shared predicate decision 4.3 wants to extract would **silently skip every suspension**. `ResumeService` must branch on `requiresApproval` *before* validating the payload.

**Mastra tool suspend/resume (`@mastra/core` 1.x):**
- `createTool({ suspendSchema, resumeSchema, requireApproval, … })`. Docs: `suspendSchema` is "the structure of the payload passed to `suspend()`… returned to the client when the tool suspends"; `resumeSchema` is "the expected structure of `resumeData` when the tool is resumed." Both may be Zod.
- `execute` shape: the human-in-the-loop page uses `execute: async (inputData, context) => { const { resumeData, suspend } = context?.agent ?? {}; … return await suspend?.({ … }) }`. Older material uses `execute: async ({ context, suspend, resumeData })`. ~~**[API DRIFT / verify at install]**~~ **Settled: nested.** `ToolExecutionContext` carries `agent?: AgentToolExecutionContext` (`dist/tools/types.d.ts:454-478`) and `suspend`/`resumeData` live inside it (`:146-160`). The runtime builds `toolOptions` **flat** (`agent-Dj30gJa3.js:24919-25011`) and the `Tool` constructor normalises flat → nested before `execute` sees it (`tool-qGw4ZhYO.js:614-631`); it reads both defensively, but the typed surface is nested and Mastra's own built-ins use it. **A practical trap follows:** annotating the second parameter as a bare `ToolExecutionContext` widens `suspend` and `resumeData` to `unknown` and the whole function fails to assign — leave both parameters uninferred and let `suspendSchema`/`resumeSchema` type them.
- **`suspend()` does not throw.** "Return immediately after calling it (e.g. `return await suspend({ … })`). Code after `await suspend(…)` still runs before the tool pauses." The tool must `return` the suspend call.
- Stream chunk on suspend: **`tool-call-suspended`**, payload under `chunk.payload.suspendPayload` (with `toolCallId`, `toolName`). `generate()` reports `finishReason: 'suspended'` with `output.suspendPayload` and `output.runId`.
- Resume: `agent.resumeStream(resumeData, { runId, toolCallId?, requestContext, … })`. `toolCallId` is optional — "when omitted, the agent resumes the most recent suspended tool call." `requestContext` is merged into the resumed options (already proven for approval, §4.6.36).
- `listSuspendedRuns({ threadId, resourceId })` returns runs "waiting on a tool-call approval **or on a tool that suspended**"; ~~each `toolCalls[]` entry carries `toolCallId, toolName, args, requiresApproval, suspendPayload`~~ — **wrong, and see the reconciliation note above**: the two branches are mutually exclusive, so a suspension entry has `suspendPayload` and **no `args`**. Storage-backed, so it survives restart; it throws `AGENT_LIST_SUSPENDED_RUNS_NO_STORAGE` without a persistent store, and it full-scans workflow runs and filters in memory, so it is not free. Snapshots live in the same `mastra_workflow_snapshot` table approvals use (no migration) and are deleted when the run finishes. ~~**[verify at install]**~~ **Confirmed**: a suspend snapshot round-trips through a second `createTestApp` — `agent-suspend.e2e-spec.ts`, *"is resumable from a second application against the same database"*.
- A tool may declare **both** `requireApproval` and a suspend schema ("if either is true, the call pauses"). Not used here — selection and booking are different tools — but it is the reason decision 4.3 branches on `requiresApproval` per call.
- `autoResumeSuspendedTools`: resumes a suspended tool from the next user message by extracting `resumeData` per `resumeSchema`; requires memory and the same thread; never applies to `requireApproval` tools. **[API DRIFT]** older material calls this `resumeAfterUserMessage` — and ~~"(agent option)"~~ is **also wrong**: it lives on `AgentExecutionOptionsBase` (`agent.types.d.ts:508`), a per-call `stream()`/`network()` option, not in `AgentConfig`. Core defaults it **on** when the client cannot render approval buttons. **Not used** — option cards need a deterministic resume, not an extraction; recorded as further work for free-text choice ("uzmi treću").
- ~~**Known issue, Mastra #10439:**~~ **Fixed in 1.57.0, conditionally.** `skiptOutputValidation = !!(typeof output === "undefined" && suspendData)` (`tool-qGw4ZhYO.js:671-679`), and `validateToolOutput` short-circuits on the flag (`:313-314`). **So a suspending tool MAY declare an `outputSchema`, provided it returns `undefined` after suspending** — which `return await suspend(...)` satisfies, since `suspend` is `Promise<void>`. Returning `null` or a partial object re-enables validation and fails. All three arms are pinned in `supply.tools.spec.ts`. **The design consequence stands anyway, now as a choice:** the suspending tools declare no `outputSchema`, because declaring one would make the "return `undefined`" invariant load-bearing at a distance, and a later edit that broke it would fail validation rather than fail visibly. Shapes are validated by Zod inside `execute`.
- ~~**Known issue, Mastra #11531 / #12042 (Jan 2026, closed via PR #11538)**~~ — **still open for ordinary tools on 1.57.0.** `@mastra/ai-sdk` is a stateless per-chunk transformer (zero hits for `resumed|isResume|resumeContext|re-emit`), and core enqueues a replay `tool-call` only on the **background-task** path (`agent-Dj30gJa3.js:25105-25117`); it repairs the *message list* (`:25203-25214`), not the live stream. Measured on the wire: the continuation carries `tool-output-available` with **no** preceding `tool-input-available`. **`withSelfContainedResume` was NOT built**, and the reason is that this does not break this application: `useChat` keeps the assistant message across both requests (§4.8.57), so the tool part is already in client state from the opening turn. **What stage 5 must therefore not do** is resume from an empty transcript. If that ever becomes necessary, the transform is the answer and its shape is `withFixedRefusal`'s.
- **Mastra #11579** (resumable *streams* after disconnect) is a feature request, not shipped. A reload mid-selection is served from `listSuspendedRuns`, never from reconnecting the original stream — the same path the approval card already takes.

**`@mastra/ai-sdk@1.7.2`, `toAISdkStream(…, { version: 'v6' })`:**
- A suspend emits a **`data-tool-call-suspended`** data part, carrying `{ state, runId, toolCallId, toolName, suspendPayload, resumeSchema }`. All three `[verify at install]` questions are settled: **(a) no `transient` flag** — Mastra never sets one on either the approval or the suspend part, so it *does* reach `message.parts` live (though no `data-*` part survives a history read); **(b) no second part** — there is no `tool-approval-request` twin, because only approval is special-cased; **(c) the tool part stays `input-available` with no `approval`**, and it is never mutated, so it is indistinguishable from a call still running. See the reconciliation note at the top of §5.
- The continuation carries no `start` chunk and merges into the on-screen assistant message (§4.8.57) — **confirmed identical for a selection resume**, asserted on the bytes in `agent-suspend.e2e-spec.ts`. `resumeStream` suppresses it explicitly (`agent-Dj30gJa3.js:25752`, `if (!resumeContext)`).

**AI SDK v6 client (`ai@6.0.256`, `@ai-sdk/react@3.0.259`):**
- Tool part `state` union: `input-streaming | input-available | approval-requested | approval-responded | output-available | output-error | output-denied`; `input-available` carries `approval?: never`. Render switches must stay exhaustive.
- `sendMessage(message?, { body })` — per-request body is the only non-stale channel (§4.8.58 already relies on it). The selection is posted as `sendMessage(undefined, { body: { resumeData } })` through a transport whose endpoint is overridden per request, the way the approval answer is.
- `sendAutomaticallyWhen` stays unused (§4.8.59 — the installed wrapper runs regardless; an explicit `sendMessage()` is the one request).

**`@mastra/mcp@1.15.0`, second `MCPServer`:**
- Multiple servers per process are ordinary (`Mastra({ mcpServers: { a, b } })` is only a registry, §4.6.22 — not used here either). Each server is its own stdio entry point: `src/scripts/travel-supply-stdio.ts`, with the same `console.*` redirection and the same `setId()` workaround as the profile server.
- MCP spec 2025-11-25: tool names are unique **per server**; a `search_stays` on `travel-supply` cannot collide with anything on `travel-profile`. Names: ASCII letters/digits/`_`/`-`/`.`, 1–128 chars.
- Tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) are in the 2025-03-26 revision onward and `createTool` exposes them under `mcp.annotations`; `MCPServer` forwards them. ~~**[verify at install]**~~ **Confirmed at stage 2, twice.** `tools/list` copies `tool.mcp.annotations` onto the advertised spec (`@mastra/mcp/dist/index.js:35139-35140`) — read from the bundle, then asserted on the wire by both `travel-supply.server.spec.ts` and `verify:supply-server` (5/5 tools). The planned values shipped unchanged: searches `readOnlyHint: true, openWorldHint: false`; `hold_option` `idempotentHint: false`; `create_booking` `destructiveHint: true`.
- `suspendSchema` on an MCP-listed tool: no document states what `tools/call` does with `suspend()`; the inference from the `requireApproval` finding is that nothing can pause. **Decision 4.4 removes the question**: the MCP copy never suspends. `verify:supply-server` asserts the call returns. **Settled further at stage 2:** `tools/list` reads only `parameters`, `outputSchema` and `mcp.annotations` (`:35131-35141`) and **ignores `suspendSchema` entirely**, so advertising a suspending tool is safe and its `inputSchema` is unaffected.
- **`structuredContent` is produced only for a tool that declares an `outputSchema`** (`:35267-35297`); without one the result is `JSON.stringify(result)` in a text block. Not in this section before stage 2, and it is the one bundle fact that changes how a verifier must be written: `verify-mcp-server.ts` reads `structuredContent` for `get_traveler_profile`, so a supply verifier written by copying it would report every *search* as having answered nothing. The rule it produced — **a tool that may suspend declares no `outputSchema`** — is in `travel-supply.tools.ts`.

**Gemini function declarations:** `inputSchema` is sent to the model on every turn; `suspendSchema` and `resumeSchema` are not (the latter only feeds `autoResumeSuspendedTools`). So portability (§4.6.69) applies to `inputSchema` only, and the four new input schemas are covered by the existing `tool-schema-portability.spec.ts` automatically — but the suspend payload is *not* free: it is persisted in the snapshot and, if the data part is not transient, in the transcript. Keep options to what a card needs (id, name, neighbourhood, price per night, total, rating, three highlights, lat/lon) — **no** descriptions longer than a sentence.

**PRNG and pricing:** `splitmix32` (Weyl increment `0x9e3779b9`, full period) and `mulberry32` are the standard dependency-free 32-bit generators; neither is cryptographic, which is irrelevant here. Seasonal/weekend/lead-time/LOS are the four levers every hotel revenue-management primer lists; shoulder-season discounts of 10–20 % and a rising close-in premium on high-demand dates are defensible defaults and are the constants' documented starting values.

**Data licences:** GeoNames CC BY 4.0 (attribution); OurAirports public domain (not needed — no flights); OSM/Overpass ODbL with share-alike on derivative databases; Open-Meteo geocoding CC BY 4.0 per terms / CC BY-NC 4.0 per GitHub **[conflict, both satisfied]**, ≤ 10 000 calls/day non-commercial. Mapbox: temporary geocoding results "cannot be stored"; permanent tier paid; Product Terms §2.7 forbid a POI database from geocoding results in either tier.

## 6. Stages

Each stage lists goal, tasks, files, the **cut-first** item, what it settles for later stages, and a DoD checklist that says what each box rests on (mock / live harness / person).

### Stage 0 — Suspend/resume spine verification + seam + switch (0 turns)

**Goal.** Prove, on the installed bundle and with no feature code, that a tool suspend produces a known chunk, that `toAISdkStream` turns it into known parts, that `resumeStream` continues it, and that a second `createTestApp` can rediscover and resume it. Establish the `SupplySource` seam and the `SUPPLY_PROVIDER` switch with the provider `off`, so the agent is unchanged when this phase is disabled.

**Tasks.**
1. Write a throwaway `suspend_probe` tool in `test/support/` (not `src/`) with `suspendSchema`/`resumeSchema`, drive it with `createToolCallingMockModel` through `agent.stream()`, and record in `test/agent-suspend.e2e-spec.ts`: the `fullStream` chunk type and payload shape; the v6 parts on the wire after `toAISdkStream` (type names, `transient` presence, the tool part's `state`); what `listSuspendedRuns` returns (`requiresApproval: false`, `suspendPayload` present); that `resumeStream(resumeData, { runId, toolCallId, requestContext })` completes and what parts the continuation carries; that a second app against the same database resumes it. Every `[verify at install]` in §5 becomes a sentence in the spec's describe names.
2. Probe #10439: the same tool *with* an `outputSchema`; record whether the suspend path fails validation on 1.57.0.
3. Probe #11531: assert the continuation is self-contained (a `tool-input-available` precedes `tool-output-available` for the resumed call, or `useChat` would throw). If it is not, write `withSelfContainedResume` now and keep the spec.
4. Add `SUPPLY_PROVIDER` to `env.schema.ts` / `.env.example` (`off | simulated`, default `simulated`); `SEED` (integer, default `42`). Add `supply-source.ts` with the interface and `createNullSupplySource()`; `createTravelAgent` takes `supplyTools` only when the provider is on. Extend `GET /agent/status` with `capabilities: { maps, supply }` (maps already derivable from §4.6.47's `hasMaps`).
5. Add `src/mcp/travel-supply/__tests__/no-math-random.spec.ts` (static scan, comment-stripping, same pattern as `process-env-boundary.spec.ts`) — it passes trivially now and guards stage 1.
6. Frontend: read `capabilities.supply` from `/agent/status` into the shell; nothing rendered yet.

**Files.** `backend/test/agent-suspend.e2e-spec.ts`, `backend/test/support/suspend-probe.tool.ts`, `backend/src/config/env.schema.ts`, `backend/src/mcp/travel-supply/supply-source.ts`, `backend/src/agent/agents/travel.agent.ts`, `backend/src/agent/agent.controller.ts`, `frontend/src/features/…/api/schemas.ts` (status shape).

**Cut-first.** Nothing — stage 0 is the gate. If task 1 cannot produce a resumable run, decision 4.2's fallback is adopted **here**, stages 3 and 5 are rewritten to the return-and-wait shape before any of them starts, and the plan records it under this stage.

**Settles for later stages.** The exact chunk and part names stage 3 codes against and stage 5 renders; whether the suspend data part is transient (decides whether cards come from the part or from the snapshot); whether suspending tools may carry `outputSchema`; whether a self-contained-resume transform is needed; the seam and the switch every later stage plugs into.

> **Departures from this stage as written, recorded 2026-08-23.**
>
> **0. The fallback was not needed. The spine works.** `agent-suspend.e2e-spec.ts` went green on its first run, 13/13, against the installed bundle: a tool suspends, the run is discoverable from storage, `resumeStream` continues it, and a **second application against the same database** resumes a run the first suspended. Decision 4.2 stands and stages 3 and 5 keep the shape they were planned in.
>
> **1. Stage 0 is larger than this section describes, and the decision that made it so was taken deliberately.** As written, task 4 lands "the interface and `createNullSupplySource()`" and no tools, and task 1 probes with a throwaway tool in `test/support/`. A probe that goes through the *seam* needs a real tool on the far side of it, so stage 0 also ships the **`search_stays` suspend skeleton** — one tool, `SupplySource`-bound, with no catalogue behind it. The trade was chosen because a gate stage that proves the mechanism on the production path is worth more than one that proves it on a parallel path, and because it makes the byte-identity claim in the DoD *testable* rather than vacuous: with the feature off there is now something real that must be absent.
>
> **2. `createNullSupplySource()` is not built, and must not be.** It contradicts this stage's own DoD. A null-object source still produces tools, which still enter the agent's set, still ship their JSON Schema to the provider on every turn (`save_trip` alone is ~1 820 tokens, §4.6.61), and still make `renderToolGuidance` claim a capability the deployment does not have — the exact failure mode §4.6.13 exists to prevent. **Off is absence**: `TravelAgentDeps.supplySource` is optional and `undefined` means the tools are never built.
>
> **3. `capabilities.maps` is read from configuration, not from the resolved tool set.** The accurate-looking version makes `AgentService.getStatus` async and injects `MCP_TOOL_LOADER` — and on a cold process the first `listTravelTools()` spawns `npx -y @mapbox/mcp-server` and waits for a registry download (§4.6.15), so a client polling status at boot would pay minutes for a boolean. `mapboxToken !== undefined` is the same fact one step earlier. The cost is stated in `04-api-contract.md` §6.1: a configured token whose server later fails still reports `true`.
>
> **4. The supply sentence in `renderToolGuidance` was pulled forward from stage 3 task 6.** The byte-identity spec compares the *generated prompt*, so the sentence has to exist for that spec to guard anything. It is gated on a `search_stays` id being present, the way `hasMaps` gates on a `mapbox_` prefix — never on configuration, which would let the prompt and the tool set disagree. The Honesty block's "never claim to have checked prices or availability" is now **conditional**: with supply on it becomes "never claim to have booked anything anywhere", plus a sentence saying the catalogue is simulated. That is the *third* time a line in that block became a lie when a tool shipped (§4.6.75, and `save_trip` in stage 5), so the pattern is now explicit in the code.
>
> **5. `search_stays` was added to `ToolResultShieldProcessor`'s trusted allowlist, with the clause that removes it again.** It is first-party today — a seeded simulation running in-process. The moment `SupplySource` is bound to a real provider, option names and highlights become third-party text rendered into cards and read by the model, and the id must come **out** of that set. Written at the allowlist itself as well as in stage 6's document task, because that is the line the swap has to touch.
>
> **6. The `askUserTool` control was dropped.** It was in the plan so a red probe could not be blamed on a hand-written tool. The probe was green, so there was no failure to disambiguate, and adding it would have been a test of the framework for its own sake. Mastra's `askUserTool` is nonetheless worth naming here: it is a **built-in** single/multi-select suspend tool this plan never mentioned, and it is a reference implementation for stage 3 — its options carry only a label and a description, so it is not a substitute for `search_stays`, but it confirms the pattern is one Mastra ships rather than one this project invented.
>
> **7. Three things went wrong in the writing, and each is a finding rather than a slip.** The `Math.random` scan's first version failed on its own test name, so the scan now excludes `__tests__` and says why. The import-boundary scan's first version matched `from '…'` only and **the negative control walked straight past a side-effect `import '…'`** — it now matches the specifier, covering `from`, bare import, `require` and dynamic import. And an e2e assertion that `capabilities.maps` is `false` failed on this machine, because `npm test` loads the same `.env` as development and it carries a Mapbox token: the assertion now compares against `loadConfiguration()`, since a test whose result depends on whose laptop it runs on is worse than no test.

**DoD checklist.**
- [x] `agent-suspend.e2e-spec.ts` green with a mock model, asserting chunk type, part names, snapshot rediscovery, cross-app resume, and the continuation's shape (**mock**) — **13 specs, green first run**.
- [x] The `outputSchema` probe and the self-contained-resume probe each have a recorded outcome in §5 (**mock**) — #10439 **fixed conditionally**, #11531 **still open**; both struck through in §5 with the evidence.
- [x] With `SUPPLY_PROVIDER=off`: the agent's tool set and generated prompt are byte-identical to before this stage — `travel.agent.spec.ts` → *the supply switch*, four specs, **proven to fail** when the switch is eroded (**mock**).
- [x] `GET /agent/status` reports `capabilities`; `openapi.json` regenerated (still **23 paths / 30 operations** — only the response schema changed), Postman exported.
- [x] Zero live turns spent. Suite is **741** (528 unit + 213 e2e), up from 702. `tsc --noEmit -p tsconfig.json` still **12** pre-existing errors, in the same six files (§4.6.8).

### Stage 1 — Seeded deterministic catalogue

**Goal.** A `SupplySource` binding that answers searches from an in-memory, seeded, reproducible catalogue with realistic price dynamics and deliberate failure cases, with no database and no network.

**Tasks.**
1. `data/destinations.ts`: ~10 destinations — id, name, country, centre lat/lon, 3–5 neighbourhoods with centres, a season profile (peak months), base price band. Curated from GeoNames with the attribution header. Include Niš, Belgrade, Rome, Lisbon, Prague, Vienna, Athens, Barcelona, Budapest, Ljubljana (adjust freely; the count matters, the list does not).
2. `simulation/prng.ts` (`splitmix32`, `seedFrom(parts: string[])` via `node:crypto`), `simulation/pricing.ts` (the four factors + noise, constants in `simulation/pricing.constants.ts` with doc comments citing the RM levers), `simulation/catalogue.ts` (generates N stays per destination deterministically from the destination seed: name from templated vocabularies per type — hotel / apartment / hostel — neighbourhood, seeded offset ≤ 800 m, rating, amenities, minimum stay, a capacity calendar), `simulation/activities.ts` (categories aligned with the preferences `interests` enum: food, culture, history, nature, nightlife, art, shopping, sport; duration, price, time-of-day, seeded coordinates).
3. `simulated-supply-source.ts`: `searchStays({ destinationId, checkIn, nights, guests, budgetPerNight?, type? })` ranks by fit to the caller's budget and returns up to 4 with **one deliberately imperfect** when the budget is tight (over budget or sold out) so the agent has something to explain; `searchActivities({ destinationId, date?, interests? })`; `checkAvailability(optionId, checkIn, nights)`; `hold`/`book` delegate to a `BookingStore` injected in stage 4 (stage 1 ships a memory store for the demo path).
4. A `clock` parameter everywhere a date is compared (lead time, expiry) — never `new Date()` inside the simulation, so specs are deterministic and a demo can be frozen.
5. Unit specs: same seed ⇒ same results (byte-equal JSON); different seed ⇒ different; weekend > weekday for the same stay; closer check-in ⇒ higher price on a peak month; a sold-out case is reachable and reproducible; `no-math-random.spec.ts` now has something to guard.

**Files.** `backend/src/mcp/travel-supply/{data,simulation}/*`, `simulated-supply-source.ts`, `__tests__/*.spec.ts`.

**Cut-first.** The capacity calendar (per-day availability). Without it, "sold out" is a seeded roll per query rather than a consequence of earlier holds — acceptable for a demo, and the thesis would state it.

**Settles for later stages.** The option shape (`StayOption`, `ActivityOption` Zod schemas in `supply.schemas.ts`, shared by tools, MCP resources, the bookings table's snapshot column and the frontend) and the seed contract.

> **Departures from this stage as written, recorded 2026-08-23.**
>
> **1. The provider is still not bound, and that is stage 3's job now.** As
> written, `mastra.provider.ts:235`'s own comment says stage 1 replaces its
> `supplySource: undefined` with a ternary on `config.supply.provider`. It does
> not. `travel.agent.ts` builds the tools with `selection: 'suspend'` the moment
> a source exists, and `SUPPLY_PROVIDER` defaults to `simulated` — so binding one
> now would ship, on every developer's machine, an agent whose `search_stays`
> pauses a real chat turn with nothing able to answer it: the resume route is
> stage 3 and the cards are stage 5. That is §4.10.2's hang, which is worse than
> the feature being absent. The marker was retargeted rather than left to rot
> (conventions §11.1). **Consequence:** `config.supply.seed` still has no
> production reader at the end of stage 1, and that is intended.
>
> **2. The capacity calendar is cut** — this stage's own named cut-first item.
> `sold_out` is a seeded roll per (option, dates), reproducible but not a
> consequence of earlier holds. Holds arrive in stage 4, so a per-day inventory
> would have had no writer. The sentence for the thesis: *availability is
> simulated per query rather than tracked as inventory; the catalogue models
> demand, not occupancy.*
>
> **3. `verify:supply-skeleton` is not built, and its job was done another way.**
> A script that geocodes ten fixed coordinates can only ever pass after the first
> run, and a check that cannot fail is a check nobody runs. What it would
> genuinely have caught is a transposed or mistyped coordinate at curation time —
> so `destinations.spec.ts` asserts that every district sits within 15 km of its
> city centre, offline and inside `npm test`. **Proven to fail** by transposing
> Niška Banja's lat/lon.
>
> **4. Activities were built here rather than deferred**, because stage 0 had
> typed `SupplySource.searchActivities` as `Promise<StayOption[]>` with an inline
> query object — a placeholder. Carrying that into stage 2, which advertises the
> method over MCP, would have published a wrong shape. Corrected to
> `SearchActivitiesInput → Promise<ActivityOption[]>`.
>
> **5. `createSimulatedSupplySource` takes no clock**, though this plan (§4.1 and
> task 3) and stage 0's own doc comment inside `supply-source.ts` all promised
> `(seed, clock)`. `SupplyContext.now` already carries the clock *per call* and
> `travel-supply.tools.ts` already builds it — a constructor clock would be a
> second source of truth that the context's overrules anyway. It takes an
> **object** (`{ seed, maxStayOptions? }`), so stage 4 can inject a
> `BookingStore` without renaming call sites. The stale comment was corrected.
>
> **6. `hold` and `book` return `null` and no memory store was built** — against
> this stage's task 3, and **in agreement with stage 4's own file list**, which
> creates `booking-store.ts` and `memory-booking-store.ts`. Nothing calls either
> method: `TRAVEL_SUPPLY_TOOL_IDS` holds one id. An interface with no second
> binding is speculative structure. A spec pins that both resolve to `null` and
> neither throws.
>
> **7. Task 3's `searchStays({ destinationId, …, type? })` signature is stale
> twice over.** Stage 0 shipped `destination` as a **free-text place name** —
> which is *why* name resolution is a stage-1 task at all — and `kind`, not
> `type`. `SearchStaysInput` wins.
>
> **8. Nine simulation files, not four.** `prng`, `calendar`, `geo`, `pricing` +
> its constants, `catalogue` + its constants, `quote`, `activities` + its
> constants. Each earns it by being pure and separately testable: `pricing.ts`
> draws no random number, `catalogue.ts` reads no date, `quote.ts` is the only
> place the two meet. That separation is what makes each fail-first mutation
> redden *one* spec by name instead of half the suite.
>
> **9. The catalogue quotes in EUR and ignores `SupplyContext.currency`**, a
> question this plan never settles. The bands are euro-denominated, so stamping a
> requested code onto them would put a figure on a card wrong by two orders of
> magnitude, and converting is `convert_currency`'s job against a real central
> bank. A spec pins that a context asking for RSD still returns `EUR`.
>
> **10. A consequence stage 3 must handle, created here.** `checkAvailability`
> returns a **sold-out option** rather than `null` — `null` means "this id names
> nothing", and the tool has to be able to say what happened to the option the
> traveller actually picked. But `travel-supply.tools.ts:299` currently treats
> only `null` as gone, so a resume on a sold-out choice would report `ok: true`.
> Stage 3 must add `option.availability !== 'available'` to that branch.
>
> **11. Three defects were found by specs rather than by reading, and one was a
> real bug in shipped code.**
> - **The normaliser silently ate Greek.** Its kept-alphabet allowlist was
>   `[a-z0-9]` plus Cyrillic, so Athens's `Αθήνα` alias reduced to the **empty
>   string**, claimed the empty key, and `resolveDestination('')` answered
>   *Athens* — every unrecognised query would have resolved to one arbitrary
>   city. Greek is now in the set and an empty key is refused outright. The
>   refusal is currently unreachable and is kept anyway, the same shape as
>   `parseStoredItinerary`'s null branch (§4.6.58): the next alias in an unlisted
>   script reopens it.
> - **A max-radius check cannot catch the `cos(lat)` bug.** Dropping the
>   longitude divisor makes offsets *smaller*, not larger, so the maximum moved
>   797 m → 790 m and the obvious assertion stayed green while every district was
>   squashed into an ellipse. Measured: the east/north extent ratio is 1.00–1.03
>   correct, and 0.73 at Niš / 0.80 at Athens / **0.69 at Vienna** without it —
>   worse the further north, which is the signature. The spec now asserts the
>   *shape*, plus a second one that the radius is actually reached.
> - **Two specs measured the wrong quantity and failed honestly.** The
>   rating/price correlation was first pooled across cities and kinds, where the
>   tilt (which is applied within a kind's band in one city) does not exist;
>   regrouped, it is 3.875 vs 4.098 over 1 054 pairs. And the "one flagged
>   option" claim first used a Rome budget of €60, which nothing in Rome meets —
>   that is the *fill* path, not the reserved-slot path. At €150 it is three
>   available and one at €272, which is the demo the rule exists for. Both cases
>   are now specs.
>
> **12. `npm run lint` was already red on `main`**, from a stage-0 leftover:
> `poisoned-supply.spec.ts` had an `async` test with no `await`. Fixed here
> because a gate that is already failing cannot show what this stage broke.

**DoD.**
- [x] Determinism, dynamics and failure-case specs green (**unit, no network**) — **111 new unit specs**, every mechanical claim proven to fail first.
- [x] `StayOption` / `ActivityOption` schemas exported and used by the source; `toStayCard` / `toActivityCard` projections exist for the suspend payload, written field by field so widening what is persisted is a visible act.
- [x] Attribution for GeoNames in the data file and in `02-tech-stack.md` — in a new **§3.10**, not §5, which is a trap table (departure 8 of stage 6's task list; recorded here).
- [x] ~~Optional `npm run verify:supply-skeleton`~~ — **not built**, replaced by the offline 15 km invariant. Departure 3.

### Stage 2 — `travel-supply` MCP server + stdio entry point + Inspector

**Goal.** A second standards-compliant custom server, proven independently of the agent, over the simulated source with a memory booking store — the demo path, the way `travel-profile` has one.

**Tasks.**
1. `travel-supply.tools.ts`: `createTravelSupplyTools({ source, selection })` producing `search_stays`, `search_activities`, `check_availability`, `hold_option`, `create_booking` (`requireApproval: true`, inert over MCP as for `update_preferences`, declared once — §4.6.39's honesty). `selection: 'return'` here. Annotations per §5. Every tool never throws (`ok: false` + `reason`). `toModelOutput` on searches gives the model a compact table; the UI gets the full option list.
2. `travel-supply.server.ts`: `MCPServer` (no `id` in the constructor, `setId('travel-supply')`), resources `supply://destinations` (static list) and `supply://bookings/{id}` as a template **plus** enumerated concrete URIs per booking (§4.6.56 — a template alone is unreadable), prompt `choose_stay` (destination, dates, budget, style → the instruction to search, present options, wait).
3. `src/scripts/travel-supply-stdio.ts`: same `console.*` redirection, no NestJS, no DB. `stdio-entrypoint.spec.ts` is generalised to take the entry-point path, and a second case covers this script.
4. `verify-supply-server.ts` (`npm run verify:supply-server`): pinned Inspector CLI 1.0.1; `tools/list` (asserts names, annotations present), `resources/list` + `read`, `prompts/list` + `get`, `tools/call search_stays` (asserts it **returns**, with ≥ 1 option, and does not suspend), `tools/call create_booking` (asserts it goes through **ungated** — the pair of evidence §4.6.39 keeps).
5. `travel-supply.server.spec.ts` over `InMemoryTransport.createLinkedPair()` with a real SDK `Client`, as for the profile server.

**Files.** `backend/src/mcp/travel-supply/{travel-supply.tools.ts, travel-supply.server.ts, resources.ts, prompts.ts}`, `backend/src/scripts/{travel-supply-stdio.ts, verify-supply-server.ts}`, `package.json` scripts.

**Cut-first.** `supply://bookings/{id}` resource enumeration. The static destinations resource and the prompt are enough to claim all three primitives on the second server.

**Settles for later stages.** The tool ids and input schemas stage 3 binds in-process; the Inspector artifact for the thesis.

> **Departures from this stage as written, recorded 2026-08-24.**
>
> **1. All five tools shipped, and the memory booking store came forward from
> stage 4.** This stage's own goal sentence asks for the server "with a memory
> booking store — the demo path", while stage 1 departure 6 had left
> `SupplySource.hold`/`book` returning `null` with no store, in agreement with
> stage 4's file list. The conflict was resolved in favour of this stage,
> deliberately: its DoD requires `create_booking` going through **ungated** over
> MCP with `requireApproval: true` declared, and that is the §4.6.39 pair of
> evidence reproduced on a second server — the single most load-bearing thing
> stage 2 can contribute to the thesis. `booking-store.ts` and
> `memory-booking-store.ts` are pure in-memory, need no migration, and are
> injected through the `SimulatedSupplyOptions` slot stage 1 had already written
> the comment for. **Stage 4 is correspondingly smaller**: it adds
> `createUserBookingStore`, the table and the REST, not the interface.
>
> **2. `tool-context.ts` and `elicitation.ts` were promoted to `src/mcp/`**, with
> `ELICITATION_TIMEOUT_MS` and `MCP_INSPECTOR_PACKAGE` moving to
> `mcp.constants.ts` beside them. Neither helper was ever about the profile —
> `callerFrom` reads the Mastra reserved key, `confirmWrite` reads `context.mcp`
> — and a second copy under `travel-supply/` would have been two ideas of one
> three-path rule. `confirmWrite` gained an optional fourth parameter for the
> checkbox label, defaulted to what the profile tools already sent, so no form
> anybody has seen changed. `verify:mcp-server` passing unchanged afterwards is
> the regression evidence.
>
> **3. The cut-first item was not cut.** `supply://bookings/{id}` is built, as a
> template **plus** enumerated concrete URIs — which only makes sense because of
> departure 1. It is what makes the second server's resource surface *dynamic*
> rather than a static file, and it is the second independent confirmation that
> §4.6.56's finding is a property of `@mastra/mcp` rather than of trips.
>
> **4. A second static resource was added that this plan does not list:
> `supply://catalogue/schema`.** Generated from the Zod schemas, it serves the
> JSON Schema of a stay, an activity and a booking plus the four closed
> vocabularies. It was added because the DoD asks for ≥ 2 resources and a fresh
> Inspector subprocess always holds **zero** bookings (§4.6.67) — but it earns
> its place on merit rather than to satisfy a count: a search result shows *a*
> value of `availability`, and only this says there are exactly four, which is
> what tells a client how many cases it must render. Twin of
> `traveler://preferences/schema`.
>
> **5. `tripId` was left out of the reserving tools' input schema**, though
> `SupplyReservationRequest` carries one. Linking a booking to a trip is only
> meaningful with the ownership check that goes with it —
> `TripsService.requireOwned`, which the stdio process has no import path to and
> which nothing calls until stage 4. An input the server accepts and ignores
> reads as a working feature. Stage 4 adds it with the check.
>
> **6. `SupplyReservation.status` gained `expired`.** The lazy expiry needs
> somewhere to put its answer, and a lapsed hold is *reported* rather than
> omitted: a booking that vanishes from a traveller's list is worse than one that
> says what became of it. `cancelled` was **not** added — it has no writer until
> stage 4's `DELETE /bookings/{id}`.
>
> **7. Two API facts were settled from the bundle before any code was written,
> and one of them shapes the verifier.**
> - **`MCPServer` does forward tool annotations** (`dist/index.js:35139-35140`),
>   discharging §5's `[verify at install]`; asserted on the wire in both the
>   in-memory spec and `verify:supply-server`.
> - **`structuredContent` exists only for a tool that declares an
>   `outputSchema`** (`:35267-35297`); without one, `content[0].text` is
>   `JSON.stringify(result)`. This is not cosmetic: `verify-mcp-server.ts` reads
>   `structuredContent` for `get_traveler_profile`, and a verifier written by
>   copying it would have reported every *search* as having answered nothing.
>   The rule that follows is now in the code: **a tool that may suspend declares
>   no `outputSchema`** — so the two searches declare none (activities may
>   suspend at stage 3) and the other three do.
> - Also confirmed: **`tools/list` ignores `suspendSchema` entirely**, so
>   advertising a suspending tool over MCP is safe and its `inputSchema` is
>   unaffected.
>
> **8. The stdio closure spec moved and was generalised**, from
> `travel-profile/__tests__/stdio-entrypoint.spec.ts` to
> `mcp/__tests__/stdio-entrypoints.spec.ts`. It is a `describe.each` over two
> entry points now; everything but the per-server expectations was already a pure
> function of the entry path. Leaving it under one server's directory would have
> made that server's tests the authority on the other's. It also pins
> `user-booking-store.ts` — a file stage 4 will create — as **forbidden** in the
> supply closure, so the day it lands, this is what stops it being wired into a
> subprocess that has no user and opens no connection.
>
> **9. The `config/` rule forced the demo seed to be a constant.** That closure
> check forbids anything under `config/`, and `process-env-boundary.spec.ts`
> forbids the raw environment outside it — so `DEMO_SUPPLY_SEED` is written down
> rather than looked up, the same shape as `DEMO_PROFILE`. It matches `SEED`'s
> default, so the catalogue browsed in the Inspector is the one a developer sees
> in chat.
>
> **10. The Honesty block became a lie for the fourth time, and it was fixed in
> the same commit as the tools.** "Never claim to have booked anything anywhere"
> survived stage 0 on the reasoning that a booking would be a row rather than a
> reservation — but an agent told never to claim it has booked anything cannot
> tell a traveller their booking was made. The replacement holds both halves: the
> record is real, and it reserves nothing with anybody. `SUPPLY_GUIDANCE` also
> grew to describe the four new tools and the order they go in, which no single
> tool description can state because it is a relationship between three of them.
> The `SUPPLY_PROVIDER=off` byte-identity spec is untouched and still green.
>
> **11. A real defect was found by a spec rather than by reading, and it is a
> JavaScript trap rather than a Mastra one.** `availabilityFailure`,
> `activityFailure` and `reservationFailure` were first written as `const` arrow
> functions **below** the factory's `return` statement — where the neighbouring
> helpers are `function` declarations, which hoist. A `const` there is never
> initialised at all, so every failure path threw `Cannot access
> 'reservationFailure' before initialization`. The never-throw wrapper then
> turned that into an `isError` result, so it was invisible on the happy path:
> the two specs that caught it are the ones exercising a *failure*. Both are the
> kind of test that is easy to leave out.

**DoD.**
- [x] `verify:supply-server` passes: 5 tools with annotations, **2** resources, 1 template, 1 prompt, `search_stays` returns, `create_booking` ungated over MCP (**live subprocess, 0 model turns**) — every check green on 2026-08-24.
- [x] In-memory SDK client spec green (**unit**) — `travel-supply.server.spec.ts`, 23 specs, including the dynamic booking enumeration the CLI structurally cannot show.
- [x] `stdio-entrypoints.spec.ts` covers both entry points; the supply script's closure contains no `*.service.ts` / `*.repository.ts` / Drizzle / `pg` / `config/` (**static**) — **proven to fail** by importing `config/configuration` into the demo binding.
- [x] `tool-schema-portability.spec.ts` covers the five new input schemas with no edit (it walks every tool) (**unit**) — its floor was raised 7 → 11, because at 7 the guard would have gone on passing with four schemas silently unchecked.
- [x] `npm run mcp:travel-supply` and `npm run verify:supply-server` documented in `CLAUDE.md` §7.

### Stage 3 — Option selection end-to-end on the backend

**Goal.** The agent's `search_stays` suspends with options; `POST /agent/chat/resume` continues it with the user's choice; a reloaded page can recover the options; everything scoped by the JWT.

**Tasks.**
1. Bind the tools in-process with `selection: 'suspend'`; `execute` validates the option list, projects `toCard()`, and `return await suspend({ kind: 'stay', options, prompt })`. On resume it reads `resumeData.selectedOptionId`, re-resolves the option through `source.checkAvailability` (the user may have waited; the hold/TTL story starts here) and returns the chosen option as the tool result (or `ok: false, reason: 'no_longer_available'` with the remaining options). Same for `search_activities` with multi-select (`selectedOptionIds`).
2. Add the five tool ids to `ToolResultShieldProcessor`'s trusted allowlist (they are this project's; leaving them out marks every option list as third-party content).
3. `ResumeService.requireSuspendedCall(context, threadId, toolCallId?)`: wraps `listSuspendedRuns`, 404 when nothing is pending, returns `{ runId, toolCall }`. `ApprovalsService` is refactored to use it (behaviour byte-identical; the approval e2e is the regression test). **Corrected by stage 0 — there is no existing function to extract.** The equivalent today is `ApprovalsService.findPending` (`:77`) plus the private `pendingCallOf` (`:222`) and `NoPendingApprovalException`, so this is real work rather than a rename. And **`pendingCallOf` must not be carried over as written**: it requires `isArgsRecord(call.args)` to match, and a suspension entry has **no `args`** (§5 reconciliation), so the shared predicate would silently skip every selection. Branch on `requiresApproval` *before* validating the payload. One thing this stage gets for free: `resumeStream` validates the target itself — `#validateSuspendedToolCallTarget` throws `AGENT_RESUME_TOOL_CALL_NOT_SUSPENDED` for a `toolCallId` that is not suspended and `#loadAgenticLoopSnapshotOrThrow` for an unknown `runId`, both **before** `prepareAgentStream` and therefore before `writeHead`, so they *can* become a proper error envelope.
4. `POST /agent/chat/resume` — body `strictObject({ threadId, toolCallId?, resumeData })`; 400 if the call `requiresApproval`; `resumeData` validated against the tool's `resumeSchema` server-side (the schema is looked up by `toolCall.toolName` from the agent's tool set — never trusted from the client); `agent.resumeStream(resumeData, { runId, toolCallId, requestContext })` → `prepareAgentStream` → `sendAgentStream`, `X-Thread-Id` set unconditionally (input processors do not run on resume, §4.6.37). Own `@Throttle` (10/min, same as approval).
5. `GET /agent/threads/{id}/pending-selection` — serves `{ toolCallId, toolName, suspendPayload }` from the snapshot for a reloaded page; 404 when none. (Kept separate from `pending-approval` for the same reason as decision 4.3; both read through `ResumeService`.)
6. `renderToolGuidance`: a supply sentence when the tools resolved ("you can search simulated stays and activities; a search pauses for the traveller's choice") and the honesty section updated — the prompt must not promise real availability.
7. e2e `agent-selection.e2e-spec.ts` with `createToolCallingMockModel`: suspend → parts on the wire → pending-selection → resume → continuation merges → the chosen option is in the tool result the model sees (`doStreamCalls[n].prompt`); resume by another user is 404 (unexpressible, not rejected); resuming an approval call is 400; resume with an option id not in the snapshot is 400; a second app resumes a run the first suspended.

**Files.** `backend/src/agent/{resume.service.ts, resume.controller.ts, approvals.service.ts}`, `backend/src/agent/agents/travel.agent.ts`, `backend/src/agent/guardrails/tool-result-shield.processor.ts`, `backend/src/agent/context/tool-guidance.ts`, `backend/test/agent-selection.e2e-spec.ts`, `openapi.json`, `postman/`.

**Cut-first.** `search_activities` multi-select suspend. Activities then return as ordinary output and the agent proposes them in prose; stays alone carry the selection demonstration.

**Settles for later stages.** The resume wire contract (§4.10 for the frontend); the `pending-selection` shape; the rule that `resumeData` is validated against the tool's own `resumeSchema` on the server.

> **Departures from this stage as written, recorded 2026-08-25.**
>
> **1. Three of the seven tasks were already done, and the stage is correspondingly smaller.** This section was written before stages 0 and 2 ran, and both pulled work forward. Task 2 (the five supply ids in `ToolResultShieldProcessor`'s allowlist) landed in stage 0; task 6 (the supply sentence in `renderToolGuidance` and the rewritten Honesty block) landed across stages 0 and 2; and the DoD's fifth box — the shield spec asserting the five ids are trusted and that a namespaced `somesupplier_search_stays` is **not** — was already green before this stage started. Task 1 was built in stage 2 apart from the two defects in departure 2. What stage 3 actually did is the bind, those two fixes, two services, two routes, the e2e and the documents.
>
> **2. `checkAvailability` returns a sold-out option rather than `null`, and the resume branch was reading it wrong.** `resumeWithChoice` tested `if (!option)`, but the source answers `null` only for an id it cannot parse; for one it can, it returns the option **re-quoted, including one that has become `sold_out`** (`simulated-supply-source.ts`, `quoteOption`). So a sold-out room was accepted as the traveller's confirmed choice and would have been handed to stage 4's `create_booking`. The test is now on `availability !== 'available'`. Stage 1's departure 10 and `CLAUDE.md` §4.10 both warned about exactly this, which is the reason it was found on the first day rather than in stage 4 — **the warning worked**, and it is worth noting because that is the whole point of writing them.
>
> A second defect sat behind it. The failure branch returned `options: []` where this section asks for "the remaining options", and `toModelOutput` ignored `options` on the `!ok` path anyway — so an agent instructed by `GONE` to "offer the remaining ones" had none to offer and no way to see them. Both were fixed together: `gone()` re-searches and filters out the chosen id, and the renderer lists what is left. All three specs were **proven to fail first**.
>
> **3. There is no `ResumeService`, because the shared part turned out to be smaller than the plan assumed.** Task 3 asks for `requireSuspendedCall` with `ApprovalsService` refactored onto it. What is genuinely common between an approval and a selection is only the *finding* — prove the thread is the caller's, ask storage with the resource id from the JWT, sort newest-first — so that is `SuspendedRunsService.list()`, and each family keeps its own predicate in its own service. The plan's own §5 reconciliation note is why: `args` and `suspendPayload` are mutually exclusive, so a shared predicate would have silently skipped every selection. `ApprovalsService.pendingCallOf` already led with `requiresApproval`, so it needed no correction — only the note saying it must not be merged.
>
> **4. `resumeData` is validated against a static registry, never against `agent.listTools()`.** The plan says the schema is "looked up by `toolCall.toolName` from the agent's tool set". Doing that literally resolves the agent's *dynamic* `tools` function, which awaits `loadMcpTools()` — so on a cold process a resume request would spawn `npx -y @mapbox/mcp-server` and wait for a registry download before it could reject a malformed body (§4.6.15), the same cost that made `capabilities.maps` read configuration (§4.10.9). `travel-supply/selection.ts` holds the contracts instead. It is also *more* correct: only tools this project wrote can suspend, so a registry can only ever find the right answer. It is a `Map` rather than an object literal because the key comes from a stored snapshot and `literal['constructor']` is truthy — measured, all four of `constructor`/`toString`/`__proto__`/`hasOwnProperty` resolve on a literal and none on a `Map`.
>
> **5. `pending-selection` answers 200 with `{ pending: null }`, not the 404 task 5 specifies.** Its twin `pending-approval` already does, and `approval.dto.ts` carries the argument: "is anything waiting?" is one question and deserves one response shape (§4.5.28). Two neighbouring routes with two contracts is a difference a client learns for nothing, and the client that would pay for it is this project's own frontend in stage 5.
>
> **6. No `resume.controller.ts`.** `POST /agent/chat/resume` joined `chat/approval` in `ChatController`, and `GET :id/pending-selection` joined `pending-approval` in `ThreadsController`. A second controller on the same `agent` prefix is legal and confusing, and each new route belongs beside its twin.
>
> **7. Another traveller gets 403, not the 404 task 7 predicts.** Thread ownership is proved before the run is ever looked up, and `requireOwned` has answered 403 for someone else's thread since phase 2. The unexpressibility claim is still true and is simply the *inner* of two checks: even for a thread they owned, `listSuspendedRuns` is filtered by the resource id from the caller's own JWT. The e2e asserts the 403 and says why.
>
> **8. `search_activities` multi-select is CUT**, as this stage's named cut-first item, with the owner's agreement. Activities return as an ordinary tool result and the agent proposes them in prose; stays alone carry the selection demonstration. The thesis sentence: *option selection is demonstrated on accommodation, where a choice between four priced alternatives is a real decision; activities are returned as a shortlist because selecting several of them is the same mechanism with a longer answer, not a different one.* `SelectionContract.chosenIds` returns an **array** precisely so multi-select is a second registry entry rather than a change to the service that consumes it.
>
> **9. The provider is bound, and the browser consequence is accepted rather than solved.** `mastra.provider.ts` now builds `createSimulatedSupplySource({ seed })` when `SUPPLY_PROVIDER` is `simulated`, which is the default — so from this commit a stay search pauses a real chat turn, and the cards that answer it are stage 5. Until then the frontend shows a tool call that never finishes (§4.10.2). Chosen deliberately over deferring the bind again, because this stage's live-turn DoD needs the production path; frontend work meanwhile uses `SUPPLY_PROVIDER=off` or the `?stream=` fixtures.

**DoD.**
- [x] `agent-selection.e2e-spec.ts` green, including the four negative cases (**mock**) — **20 specs, green first run**, and more than four negatives: an unoffered id, unreadable `resumeData`, a body naming a user, another traveller, an empty thread, a second answer, and an approval-pending run in the *same tool set*.
- [x] Approval e2e unchanged and green after the `ResumeService` refactor (**mock**) — `agent-approval.e2e-spec.ts` was not edited at all, which is the evidence.
- [x] Two live turns against real Gemini: one search that suspends, one resume — recorded with the exact part sequence observed (**live, 2 turns**) — 2026-08-25, see below.
- [x] `openapi.json` 25 paths / 32 operations (two new routes), both export scripts run; `04-api-contract.md` §6 gains the resume route (§6.11) and the pending-selection route (§6.10) with the 400/404 vocabulary.
- [x] `tool-result-shield.spec.ts` asserts the five supply tools are trusted and an unknown `supply_`-prefixed name is not (**unit**) — already green from stage 0/2; verified rather than written.

> **The live run, 2026-08-25, `google/gemini-3.6-flash`. Two turns, exactly as budgeted.**
>
> **Turn 1** (`POST /agent/chat`, 49.9 s) — *"Putujem u Lisabon 10. oktobra, ostajem 3 noći, nas dvoje. Budžet oko 90 evra po noći. Gde da odsednem?"*
>
> ```
> start → start-step → tool-input-start → tool-input-delta → tool-input-available
>   → data-agent-step ×3 → tool-output-available → finish-step
>   → start-step → tool-input-start → tool-input-delta → tool-input-available
>   → data-tool-call-suspended
> ```
>
> Four things in that one line are worth keeping. The model called **`get_weather_forecast` first** and `search_stays` second, unprompted — the two steps are visible, and the transcript confirms both tool names. **Risk 4 is discharged**: the real provider accepted `SearchStaysInputSchema` and called the tool, which is the failure class §4.6.69 describes and which no mock can detect. The stream **ends on the suspend part** — there is no `finish`, because the turn has not finished. And the payload is the designed one: `query` echoing the resolved `{destination: "Lisabon", checkIn: "2026-10-10", nights: 3, guests: 2}`, a prompt sentence, and four options — of which the fourth was **`over_budget`, flagged with `"140 EUR a night, above the 90 EUR you mentioned."`** That is stage 1's imperfect-option ranking rule (§4.10.20) working end to end against a live model, and it is the card the agent has to explain.
>
> **Between the turns, at no model cost**: `pending-selection` returned the identical option ids out of the snapshot and **no `runId`**; and all three negative controls answered **400 `VALIDATION_FAILED`** — an id that was never offered, unreadable `resumeData`, and a body carrying `userId`.
>
> **Turn 2** (`POST /agent/chat/resume`, 22.5 s), choosing the second card:
>
> ```
> tool-output-available → finish-step → start-step
>   → text-start → text-delta ×12 → text-end → finish-step → finish
> ```
>
> **No `start` chunk**, so the continuation merges into the assistant message already on screen — §4.10.5 confirmed on a *live* pipeline rather than a mock. And it opens on `tool-output-available` with **no preceding `tool-input-available`**: Mastra #11531 is still open for ordinary tools, exactly as stage 0 measured, and still harmless because `useChat` holds the tool part from the opening turn. Afterwards `pending-selection` was `null` and a second answer was **404**.
>
> The reply itself is the check no assertion could make: the agent named the chosen option with its price and total, described the neighbourhood, and volunteered *"Smeštaji, cene i dostupnost dolaze iz naša simuliranog kataloga… ne pravi se stvarna rezervacija"* — the rewritten Honesty block (§4.10.32) doing its job unprompted, in Serbian, on the first live turn that could exercise it.
>
> **Two facts came out of the database afterwards, neither of them sought.** `data-tool-call-suspended` appears in **zero** `mastra_messages` rows for that conversation, which is the live proof that `pending-selection` is the only reload source rather than a convenience. And once the selection *was* answered the tool part reached `state: "result"` normally — so the frozen `input-available` state is a property of the **pending** window alone, which is a sharper claim than the one written into `04-api-contract.md` §6.10 first, and that sentence was corrected in the same commit.

### Stage 4 — `bookings` table, holds, approval-gated booking

**Goal.** A booking is a durable row the user owns, created only through the approval gate, linked to a trip when one exists, with lazy hold expiry.

**Tasks.**
1. Migration `0004_bookings` (**not `0003`** — `0003_create_trips.sql` exists, and migrations live in `src/database/migrations/`, not `backend/drizzle/`): `bookings(id uuidv7 pk, user_id fk cascade, trip_id fk null set null, kind enum(stay|activity), option_id text, option_snapshot jsonb, check_in date, nights int, guests int, total_amount numeric, currency text, status enum(held|confirmed|expired|cancelled), expires_at timestamptz null, created_at, updated_at)`. `option_snapshot` is the `StayOption`/`ActivityOption` document — the catalogue can be re-rolled or replaced and a booking still says what was booked (reversibility, decision 4.1). No PostGIS column: coordinates are in the snapshot (§4.6.57's rule).
2. `BookingsModule` (`modules/bookings/`): repository, service with `requireOwned` (403/404 as trips), `expireIfDue` evaluated inside `SELECT … FOR UPDATE` on every read, `GET /bookings`, `GET /bookings/{id}`, `DELETE /bookings/{id}` (→ `cancelled`, not a hard delete). No `POST /bookings` — same decision as §4.8.70: the approval-gated tool is the single creation path.
3. `BookingStore` interface in `travel-supply/` with two bindings: `createUserBookingStore(bookingsService)` for the agent, the memory store for stdio (the ADR-0003 split applies *here*, because a booking is per-user).
4. `hold_option` (in-process): creates a `held` row with `expires_at = now + HOLD_TTL_MINUTES` (constant, 15). `create_booking` (`requireApproval: true`): confirms an unexpired hold or books directly; links to `tripId` only if that trip is the caller's (`TripsService.requireOwned`); returns the booking id. Both take no `userId` (structural, hard rule 4). Approval card args show option name, dates, total, currency.
5. `travel-profile`'s `traveler://trips/{id}` resource gains a `bookings` array on read (read-only, no schema change to the trip document).
6. e2e `agent-booking.e2e-spec.ts`: search → select → hold → book suspends for approval → `travel_profiles`/`bookings` unchanged until approved → approve → `confirmed` row; decline → no row; expired hold → `create_booking` answers `ok: false, reason: 'hold_expired'`; another user's trip id → the tool declines (not 403 — a tool has no status vocabulary, §4.6.65).

**Files.** `backend/src/database/schema/bookings.ts`, `src/database/migrations/0004_bookings.sql`, `backend/src/modules/bookings/*`, `backend/src/mcp/travel-supply/{booking-store.ts, user-booking-store.ts, memory-booking-store.ts}`, `backend/test/agent-booking.e2e-spec.ts`, `backend/test/bookings.e2e-spec.ts`.

**Cut-first.** `hold_option` and `expires_at` (decision 4.7). `create_booking` alone, booking directly from the selected option, is the deliverable.

**Settles for later stages.** The booking document the frontend lists and the trip detail shows; the rule that a booking references a snapshot, not a catalogue row.

> **Departures from this stage as written, recorded 2026-08-25.**
>
> **1. Task 4 was already built, and the interface in task 3 with it.** The same pattern as stage 3, for the same reason — earlier stages pulled work forward. `hold_option` and `create_booking` have been in the agent's tool set since stage 2, gated correctly (`travel.agent.spec.ts` asserts the gated set, and `hold_option` is deliberately *not* in it); `book()` already confirms a live hold rather than double-booking; `HOLD_TTL_MINUTES` already exists; and `BookingStore` was fully specified in stage 2, naming `createUserBookingStore(bookingsService)` and pinning the rules. What was missing was only the **store binding** — with `bookingStore` undefined, both tools answered `null` and the agent said "nothing was reserved" to every request. Stage 4 is the table, the module, the second binding, the trip link and the tests.
>
> **2. The cut-first item was overtaken and building it was cheaper than cutting it.** This section names `hold_option` and `expires_at` as what to drop. By the time stage 4 started, the tool was in the agent's set and the memory store implemented the whole hold rule — so cutting would have meant *removing* working behaviour and editing `travel.agent.spec.ts`, or leaving a live tool that always fails. Built instead, with the owner's agreement.
>
> **3. Expiry is one conditional `UPDATE`, not `SELECT … FOR UPDATE`.** Task 2 asks for a row lock. A single set-based statement that both decides and writes is *stronger*: there is no window between the two, so there is nothing for a lock to protect, and it holds no lock across application logic — which the `FOR UPDATE` shape would have done on every read of a list. `transition` is the same idea for one row: it names the status it expects to move *from*, so two concurrent approvals of one hold produce exactly one confirmation and the loser gets `null`. An e2e drives that race and asserts it.
>
> **4. No `kind` column.** The DDL in task 1 has `kind enum(stay|activity)`, but `SupplyReservation.option` is a `StayOption` and `reservationFor` prices through `quoteOption` — activities are not bookable and nothing in this phase makes them so. A one-value enum is the speculative structure this repository refuses; it is the same test that kept `cancelled` **out** of the status union until `DELETE /bookings/{id}` gave it a writer, which it now has. `total_amount` is also `integer` rather than the task's `numeric`: the catalogue quotes whole euros by construction, and a real provider binding would be the moment to revisit it.
>
> **5. The trip link is per binding, which is the third application of the ADR-0003 pattern.** `ReserveOptionInputSchema`'s own comment argues against a `tripId` the server accepts and ignores — correctly — so the field is not on the shared schema. `create_booking` uses `ReserveOptionWithTripInputSchema` **only when `createTravelSupplyTools` is given a `TripLinkVerifier`**, and that verifier's presence does two things at once: it puts `tripId` in the schema *and* performs the check. Over MCP there is none, so the question cannot be asked. One tool name therefore advertises two input schemas depending on where it is reached from, exactly as `search_stays` suspends in-process and returns over MCP. A unit spec asserts the MCP binding's schema has no `tripId`, and was **proven to fail** by making the schema unconditional.
>
> The check happens **twice** and the two do different jobs: the tool checks first so it can name the trip as the problem — `NOT_RESERVED` deliberately does not guess a cause, and without this the agent would tell a traveller their room was gone when their trip id was wrong — and `BookingsService` checks again because it is the thing that writes the row.
>
> **6. Task 5 is CUT: `traveler://trips/{id}` does not gain a `bookings` array.** Two reasons, and the first is this repository's own rule. Over stdio — the only transport either custom server has — the demo booking store **forces `tripId` to null**, because that process has no caller and therefore no trips; so the array would be empty on every read a client could actually make. That is precisely the "advertised capability that always fails" §4.6.25 and §4.6.56 exist to prevent. Second, it would make the *profile* server import from the *supply* module, coupling two servers that are deliberately separate. The link is not lost — `GET /bookings` carries `tripId`, which is where stage 5's trip detail reads it.
>
> **7. `openapi.json` is 27 paths / 35 operations, not the 28/35 this DoD predicted.** Three routes but two paths: `/bookings`, and `/bookings/{id}` carrying both `GET` and `DELETE`. Predicted before the export and confirmed by it.
>
> **8. `createTestApp`'s `supplySource` now also accepts a factory**, because a source wanting the real booking store needs `BookingsService` and only the container has one — the same chicken-and-egg §4.5.32 records for `loadPreferences`. The value form still works and still means "a source with no store", which is right for every spec that is not about booking. This was found the way it should be: `agent-booking.e2e-spec.ts` failed with an approved call and no row.
>
> **9. The scope classifier refused a booking request, and that is a finding rather than a defect of this stage.** The first live turn — *"Rezerviši mi Backpackers Hostel u Lisabonu, id stay_lisbon_01, od 10. oktobra 2026…"* — was classified **`out_of_scope`** and never reached the chat model. Rephrased with the trip named first (*"Putujem u Lisabon od 10. oktobra… možeš li da nam ga rezervišeš?"*) it passed and worked. A bare imperative carrying a raw option id apparently does not read as a travel question. This matters for the phase: `scope-eval-set.ts` was written in plan 02 and contains **no booking or selection phrasings at all**, so the 29/30 in §4.5.54 says nothing about this class of turn. Recorded here and owed to stage 6, which should add supply-shaped cases to the eval set before the accuracy figure is cited for phase 5.

**DoD.**
- [x] Migration applied to dev and test DBs; `mastra-boundary.spec.ts` still green (**static**).
- [x] `bookings.e2e-spec.ts` and `agent-booking.e2e-spec.ts` green, including lazy expiry under a frozen clock and the cross-user cases (**mock**) — 15 + 7 specs. The three expiry assertions were **proven to fail** by no-opping `expireDueHolds`.
- [x] One live turn: a real-model `create_booking` approval round trip (**live, 2 turns**) — 2026-08-25, see below.
- [x] `openapi.json` **27 paths / 35 operations** (see departure 7); exports run; `04-api-contract.md` §8 (bookings) written; `05-security-model.md` §2 asset table gains the bookings row and §4 names `create_booking` beside `update_preferences`/`save_trip`.
- [x] `verify:supply-server` still passes (the memory store is what stdio uses) — every check green, including the ungated MCP write.

> **The live run, 2026-08-25, `google/gemini-3.6-flash`. Two turns.**
>
> **Turn 1** (`POST /agent/chat`) — the model called `check_availability` first and `create_booking` second, unprompted:
>
> ```
> start → start-step → tool-input-available → tool-output-available → finish-step
>   → start-step → tool-input-available → tool-approval-request
>   → data-tool-call-approval
> ```
>
> `pending-approval` served `{"guests":2,"nights":3,"checkIn":"2026-10-10","optionId":"stay_lisbon_01"}` out of the snapshot — and **`GET /bookings` returned zero rows while it was pending**. That is the assertion the whole stage rests on: a gate that writes early is not a gate.
>
> **Turn 2** (`POST /agent/chat/approval`, approved) wrote one `confirmed` row — Backpackers Hostel, Baixa, 3 nights from 2026-10-10, 81 EUR at 27 a night, `expiresAt: null`, `tripId: null`. `GET /bookings/{id}` returned the snapshot with the ranking fields dropped. `DELETE` answered 204 and the row came back **`cancelled`, not absent**.
>
> The agent's own words are the part no assertion covers: it reported the booking id and total, then volunteered *"Ova rezervacija predstavlja samo evidenciju unutar vašeg naloga… ništa nije stvarno rezervisano kod samog hostela niti je izvršeno bilo kakvo plaćanje."* — the rewritten Honesty block (§4.10.32) doing its job on the first live turn that could exercise the booking half of it.

### Stage 5 — Frontend: option cards, resume, rehydration, bookings

**Goal.** The user sees options as cards, picks one, the conversation continues; a reload mid-selection restores the cards; bookings have a page and appear on the trip; all developable without quota.

**Tasks.**
1. **Scripted fixtures first**: `?stream=selection`, `?stream=selection-resume`, `?stream=selection-reload`, `?stream=booking` in `scriptedTransport.ts`, copied from stage 3/4's recorded wire output — not guessed (§4.8.46's lesson about the approval fixture that had never worked).
2. `SelectionCard` (`features/chat/components/`) driven by the rule stage 0 settled — **and it is not the either/or this task was written as.** The suspend data part is persisted (no `transient` flag), so **live** the card comes from `part.type === 'data-tool-call-suspended'`. The tool part is **never** an option: nothing mutates it, so it sits at `input-available`, indistinguishable from a call still running, and `ai@6`'s state union has no `suspended` member to hope for. And no `data-*` part survives a history read. So the rule is **live → the data part, reloaded → `GET …/pending-selection`**, patched in with the `withPendingApproval` shape (§4.8.54) — two sources, one render path, unlike the approval card's single predicate (§4.8.55). Registry `radio-group` in its choice-card form (Base UI `render` prop, never `asChild`; Field wraps the card — §4.8.25's "read the registry source first"), `card` for each option, `carousel` only if four cards do not fit the bubble width at the smallest layout — measure before adding. A small inline map is **not** added: the trip detail already has the lazy Mapbox chunk (502 KB gzip, §4.8.72) and a second mount per option list is not worth it; coordinates are shown as neighbourhood + distance-to-centre text.
3. `useResumeSelection`: `sendMessage(undefined, { body: { threadId, toolCallId, resumeData: { selectedOptionId } } })` through the per-request endpoint override to `/agent/chat/resume`; mark the card answered **after** the request (§4.8.60's ordering), disable it on `output-available`; `useChat`'s `addToolOutput` is **not** called (the server produced the output — calling it would write a second one).
4. `ActivityIndicator` phases: a suspended call is skipped like a gated one (§4.8.105 — the card carries its own state).
5. Bookings: `features/bookings/` with `api/schemas.ts` + query hooks as public surface (§4.8.61); `BookingsPage` (list, `Empty` state, cancel via `ConfirmationDialog` — the one place it is right, §4.8.51); booking rows on `TripDetailPage`; nav entry only when `capabilities.supply` is true. The model caveat line (§4.8.107) gains a sentence on the bookings page: *simulated — nothing is reserved anywhere*.
6. Vitest: `selection.test.tsx` renders the card from a fixture part and asserts the choice is posted to the resume route with the snapshot's `toolCallId` (through the axios/fetch seam, no module mock); `activityPhase.test.ts` gains the suspended-call case.
7. Live verification harness (throwaway, `ssrLoadModule` as in §4.8.49): search → cards → resume → continuation merges into the same bubble → reload → cards restored from `pending-selection` → resume → booking approval → bookings list. Cost **4 turns**. Then one manual browser pass by the owner.

**Files.** `frontend/src/features/chat/{components/SelectionCard.tsx, hooks/useResumeSelection.ts, lib/activityPhase.ts, transport/scriptedTransport.ts}`, `frontend/src/features/bookings/*`, `frontend/src/config/{apiRoutes.ts, appRoutes.ts}`, `frontend/src/test/*`, `docs/06-frontend-conventions.md` §14.11 (selection law).

**Cut-first.** Rehydration after reload (task 2's second branch) — **and stage 0 raised its price, so read this before cutting it.** The consequence is not "a refreshed page loses the cards": because nothing mutates the tool part, a reloaded page shows a tool card stuck at `input-available` *forever*, and `activityPhase` reports **"Gathering data…"** permanently beside it. That is a hang, not an absence — the failure mode §4.8.104 was fixed for. If it is cut, `withPendingSelection` must at minimum mark the part terminal so the screen does not lie.

**Settles.** The selection law in `06`; the fixture set for anyone developing the chat later.

> **Departures from this stage as written, recorded 2026-08-25.**
>
> **0. The stage is split, and 5a is complete.** As written this is the largest stage in the phase — the cards, the resume, the rehydration, a whole new feature folder, four fixtures, Vitest and a live harness — and risk 6 names exactly that shape. With the owner's agreement it is now **5a — selection in the chat** (this block) and **5b — bookings** (the page, cancelling, rows on the trip, nav gating, the `?stream=booking` fixture). 5a stands alone: after it, both human-control primitives are on screen, which is the phase's thesis claim rendered rather than asserted.
>
> **1. One card source, not two.** Task 2 says "live → the data part, reloaded → `GET …/pending-selection`". It is one source: `withPendingSelection` **synthesises** a `data-tool-call-suspended` part from the endpoint, so the restored transcript carries the part the live stream produced and `MessagePart` has a single branch. That is what `withPendingApproval` already does in the other direction — it builds an `approval-requested` tool part rather than teaching the card a second shape. Its `runId` is `""`, which is honest rather than a placeholder, and answering a rehydrated card **live** is what proved nothing reads it.
>
> **2. Suppressing the tool part is what actually ends the hang, and it needed a helper nobody planned.** Nothing marks a suspended tool part, so it renders as a running `ToolCard` *underneath* the cards and keeps `activityPhase` at `"gathering"`. `features/chat/lib/suspendedParts.ts` — `suspendedCalls(message)` returning a `Map` — serves three consumers: `MessagePart` suppresses the call, `activityPhase` skips it as it already skips a gated one (task 4, implemented as a lookup rather than a new state), and the card reads whether its choice went through. **Answered state comes from the tool's own output**, because the server may confirm a different option from the one clicked if that one has gone.
>
> **3. Fixtures are recorded from the wire at zero quota, by a spec that also asserts them.** Task 1 says "copied from stage 3/4's recorded wire output — not guessed". `backend/test/selection-wire.e2e-spec.ts` drives the real tool through the real `toAISdkStream` with a mock model and writes `frontend/…/__fixtures__/selection-wire.json` under `RECORD_WIRE=1`; its six assertions run always, so a backend change reddens *there* rather than rotting a fixture silently. Three scenarios rather than four — `?stream=booking` belongs to 5b.
>
> **4. The choice-card already existed in the registry, and reading the source is what found it.** Task 2 says "registry `radio-group` in its choice-card form". `radio-group` was **not installed** (it is now, at zero dependency cost — pure source over `@base-ui/react`), and its item is a 16 px circle, not a card. The card is `FieldLabel > Field`: the installed `ui/field.tsx` carries `has-[>[data-slot=field]]:border` and `has-data-checked:bg-primary/5`, so the surface *and* the "chosen card stays marked" DoD item are free. A `cn()` ternary there would have duplicated working CSS and broken two styling rules.
>
> **5. `frontend-design`'s premise does not apply inside a finished design system**, and `07-agent-skills.md` §4 now has a row saying so. What survives is its copy discipline — an action keeps its name through the flow (*Choose this* → *Chosen*), be specific rather than clever (a flagged option shows the catalogue's own sentence) — and its quality floor.
>
> **6. Four live turns, not two, and they bought more than the plan asked.** Search → cards → choose → merge, then a second conversation left **unanswered** and reloaded. The reload restored all four options from `pending-selection` with **no "Gathering data…" and no running tool card**, and the rehydrated card then resumed successfully. Reloading an *answered* selection degrades honestly instead: two finished tool cards and the agent's own prose naming what was chosen. Phase total **8 of ≤ 12**.
>
> **7. A brief "Thinking…" shows under the cards before the response body closes.** A suspend's stream ends on the data part with no `finish`, so `useChat` is still `streaming` for a moment after the cards paint and `activityPhase` falls through to `"thinking"` — the same fallthrough a pending approval has had since phase 4. It clears on its own within a second. Recorded rather than fixed: making it `null` would change settled approval behaviour to suit a state nobody sees for long.

**DoD (5a).**
- [x] Three scripted scenarios render and complete without a backend (**dev, 0 turns**) — `?stream=selection`, `-resume`, `-reload`.
- [x] Vitest **8 files / 56 specs** green; `pathLiteralBoundary` and `envBoundary` untouched because the new paths went into `src/config/` (**unit**). The suppression guard was **proven to fail** by deleting it.
- [x] Live: search → cards → choose → merge, and a reload mid-selection restoring the cards, recorded 2026-08-25 (**live, 4 turns**).
- [x] Browser pass done in-session with Chrome DevTools rather than left to a person: cards keyboard-navigable as a radio group, chosen card stays marked, no tool card and no shimmer beside them.
- [ ] `SUPPLY_PROVIDER=off` byte-identity and the `ChatPage` chunk delta — **owed to 5b**, where the bundle is measured once for both halves.

**Stage 5b — bookings.** Complete; see below.

> **Departures for stage 5b, recorded 2026-08-26.**
>
> **1. One backend change the plan did not anticipate: the city.** `GET /bookings` carried the option's name, kind and neighbourhood but **not** its destination, so a row read "Backpackers Hostel, Baixa" and never said Lisbon. The snapshot has it — `option_snapshot` stores the whole `StayOption`, which carries `destinationName` — so it is one more `->>` projection, the same derived-in-SQL pattern the other three use, plus a nullable field on the summary. `openapi.json` stays **27 paths / 35 operations**; only a response schema grew. It is deliberately **not** on `option` in the full response: a card is rendered in a conversation that has just named the destination, which is why `StayOptionCardSchema` never had it.
>
> **2. The card was rebuilt after the first version, at the owner's request, and the second one is the design record.** The first was honest and too plain — "Nov 5, 2026 · 2 nights · 2 guests" as a run of text with the price floating under it, which read as a form field and left the reader to reconstruct the interval. The rebuilt card makes **the span the structure**: two dated anchors with the nights on the rule between them, which is the vernacular of every ticket and is *true* rather than decorative. Same move as `TripCard`'s day strip — encode the shape of the thing rather than describing it. `06` §14.12 is the law it produced.
>
> **3. The one accent is a hold counting down, and that was settled by looking.** `confirmed` was a solid `default` badge at first and pulled harder than the ticking clock beside it, inverting the point of the whole page. All four statuses are now quiet; only a live hold is coloured.
>
> **4. The countdown refetches and never relabels**, which is the design's spine rather than a detail. Expiry is not a client fact — the server settles a lapsed hold *as it answers a read* — so the client's whole job is to notice, and `useLapsedHoldRefresh` invalidates once for the page. Past the deadline the row falls back to a plain **Held** badge, the last thing the server actually said, which is also what stops it going blank if a server clock runs behind a browser's. Verified live to the second: `Held — 1 sec left` at one sample and **Expired** at the next, with no intermediate state.
>
> **5. The caveat is a full-width band above the page header**, at the owner's suggestion, rather than the muted line in the list the plan described. Better: something true of the whole screen belongs to its chrome, and above the title it is read before what it qualifies. Still not an `Alert`, for §14.9's reason.
>
> **6. `useNow` is a new hook, and `useRetryCountdown` could not be reused.** That one is imperative and decrements a *duration* from a trigger, which drifts and comes back wrong from a backgrounded tab; a hold has an **absolute deadline**, so the honest derivation is `expiresAt − now` recomputed from the real clock. One interval for the page, not one per row.
>
> **7. `?stream=booking` was not built.** The plan wanted a fixture so the booking approval could be developed without quota — but `create_booking` renders through `ApprovalCard`, which has had `?stream=approval` since phase 4 stage 4 and needs only a different tool name in the same shape. A third fixture for a component already covered would be a fixture nobody opens. The *booking* half of the flow is proved end to end by stage 4's live run and by `agent-booking.e2e-spec.ts`.
>
> **8. No `/bookings/:id` route**, as planned, and no detail hook either — `apiRoutes.bookings.detail` is registered because the endpoint exists and the registry is the catalogue of the API rather than of what this client calls today.

**DoD (5b).**
- [x] `GET /bookings` carries the city; `openapi.json` still **27 / 35**, both exports run.
- [x] Bookings page lists, groups `Active`/`Past`, and cancels; empty state points at chat — all seen in the browser.
- [x] A hold counts down and **refetches** at zero rather than relabelling — observed crossing the deadline live.
- [x] Booking rows on the trip detail, above the itinerary, absent for a trip with none.
- [x] Nav entry gated on `capabilities.supply`: with `SUPPLY_PROVIDER=off` the sidebar reads **Chat, Trips, Profile** and nothing else.
- [x] Vitest **9 files / 70 specs**; `pathLiteralBoundary` and `envBoundary` untouched because the new paths went into `src/config/`. The round-up rule was **proven to fail** by rounding down.
- [x] `ChatPage` **101.80 kB gzip**, up from 97 kB before stage 5 — **+4.8 KB** for the whole selection feature, against a budget of 15. `BookingsPage` is 1.18 kB gzip.
- [x] Browser pass done in-session with Chrome DevTools, 2026-08-26: all four statuses, the countdown crossing zero, cancel through `ConfirmationDialog` (2 → 3 cancelled, toast reading "Booking cancelled"), the trip rows, and the nav with supply both on and off. **Zero model turns** — phase total stays **8 of ≤ 12**.

### Stage 6 — Hardening, documents, ADR-0006

**Goal.** Make the phase defensible and leave the repository in the state §5.2 requires.

**Tasks.**
1. **ADR-0006 — Two levels of human control: selection and approval.** Context: one HITL primitive was not enough to express "present options" without conflating it with "commit a change". Decision: tool suspend for selection, `requireApproval` for commitment, separate routes, one discovery service. Alternatives: a single route with a discriminated body; options as tool output (the fallback); live MCP elicitation (deferred, out-of-band to the UI stream). Consequences: `toolCallConcurrency` already 1 so no new cost; the MCP path cannot pause (decision 4.4); the fallback is a documented downgrade.
2. `05-security-model.md`: new asset row (bookings), boundary 6 gains `create_booking`; a paragraph on the **selection payload as a new injection surface** — options come from the supply source, which today is first-party, but the moment a real provider binds, option names and highlights are third-party text rendered into cards and read by the model; the shield's allowlist must then *drop* the supply tools. Written now so the swap cannot forget it.
3. `01-architecture.md` §3 module map (`modules/bookings`, `mcp/travel-supply`), §4 request flow for resume; `02-tech-stack.md` §5 (GeoNames attribution, Mapbox ToS note, PRNG choice, "no `@nestjs/schedule`" with the reason); `00-project-overview.md` §4.4 marked built, §5 data table rows (stays/activities simulated, bookings simulated) confirmed, and the Booking.com candidate recorded under "under consideration" with the seam named; `CLAUDE.md` §4 (phase 5 complete, §4.10 facts settled, §4.11 what phase 6 inherits), §7 commands, §8 map.
4. `docs/eval/README.md`: one paragraph on what this phase does **not** measure (selection latency is dominated by a human) and one optional figure if cheap — the suspend payload's persisted size per option list, from `mastra_workflow_snapshot`, which is the concrete cost of option selection the thesis can state.
5. Reconcile every `[verify at install]` in §5 to a struck-through or confirmed line; every stage carries its departure block; `tsc` pre-existing error count still 12 (§4.6.8).
6. Demo script in this plan's appendix: the one-sitting walk (search → pick → hold → book → bookings page → trip), priced at **≤ 4 turns**, added to the phase-4 demo walk rather than replacing it.

**Files.** `docs/adr/0006-…md`, `docs/adr/README.md`, the documents above, `backend/README.md`, `frontend/README.md`.

**Cut-first.** The eval paragraph's optional figure.

> **Departures from this stage as written, recorded 2026-08-26.**
>
> **1. Half of the task list was already done — the fifth stage running on this plan.** Task 2 in full: `05-security-model.md` already carried the bookings asset row, `create_booking` on trust boundary 6, and the entire block-quoted note on the selection payload as a future injection surface. Most of task 3: `02-tech-stack.md` §3.10 (GeoNames, `splitmix32`, the `@nestjs/schedule` reasoning), `01-architecture.md`'s module map and ERD row, `00-project-overview.md`'s §5 data rows and the Booking.com candidate. Task 5 entirely — all nine `[verify at install]` occurrences are the header, the reconciliation note, or struck through, and every stage carries a departure block. Task 6 — Appendix A exists. **This is the working agreement paying off rather than luck**: a document changes in the commit that changes the code it describes, so the end of a phase is a sweep instead of a debt. The corollary is now in `CLAUDE.md` §4.10.79 and it is aimed at phase 6: *read the audit before the task list.*
>
> **2. The scope-eval gap was a defect, not a documentation task, and the fix is one line.** §4.10.53 recorded that a live booking request was classified `out_of_scope`. The set gained **six** cases (30 → **36**: 19 in scope, 11 out of scope, 6 borderline), including the refused turn verbatim, and the classifier's in-scope list gained one line naming booking, holding and cancelling **and the option identifier explicitly** — "accommodation" was already there, so the identifier is the likely culprit. Re-measured on 2026-08-26: **35/36 = 97.2 %**, in scope **19/19**, out of scope **11/11**, borderline 5/6, **0 false passes**, language 12/12. The one failure is the same borderline case that failed at 29/30. **The out-of-scope member of the new band is the load-bearing one** — *"rezerviši mi termin kod zubara"* — without which a fix that taught the model one verb would have scored perfectly while making the guardrail worse.
>
> **3. Stage 1's cut-first item is confirmed cut, in code rather than from memory.** `simulation/quote.ts` draws `sold_out` against a probability scaled by the demand index, so there is no capacity calendar and holds do not deplete inventory. The thesis sentence is in `00-project-overview.md` §4.4: *the simulation is faithful about pricing dynamics and deliberately not about contention, which is the right trade for a demonstration and the wrong one for a benchmark.*
>
> **4. The eval's optional figure was kept, and the honest framing turned out to be the more interesting half.** `docs/eval/README.md` §3 now says what phase 5 **does not** measure and why: a suspend's wall clock spans a human deciding, and ADR-0004's tool boundary does not exist for it at all, because a suspending tool *returns nothing* — there is no interval whose two ends are both the system's. What is honest is the storage cost of a pending choice, taken from `mastra_workflow_snapshot`.
>
> **5. `backend/README.md` was stale for the whole phase** — zero mentions of supply, bookings, resume or selection — which no earlier stage noticed because nothing reads it during development. It gained the second MCP server, the two pause routes, the bookings and lazy-expiry paragraphs, and the two new configuration variables. Worth recording as a gap in the working agreement: the *numbered documents* were kept current stage by stage and the README was not.

**DoD.**
- [x] ADR-0006 committed and registered in `adr/README.md` §5.
- [x] The scope-eval gap closed: six supply cases, the classifier's one-line fix, re-measured at **35/36** with the band split and both error kinds recorded (§4.10.76).
- [x] Every document in task 3 updated; `CLAUDE.md` §2 marks plan 05 complete and names **no active plan**; §4.11 written.
- [x] Stage 1's cut-first item recorded as **cut**, with the sentence the thesis will use.
- [x] Full suites green and counted: backend **720 unit + 261 e2e = 981**, frontend **9 files / 70 specs**; `openapi.json` re-exported with **no diff** at 27 paths / 35 operations, Postman regenerated; `verify:mapbox`, `verify:mcp-server` and `verify:supply-server` all pass on 2026-08-26; `tsc` still **12**.
- [x] The `SUPPLY_PROVIDER=off` byte-identity spec still green — six assertions, so five stages of work did not erode the switch.
- [x] **The demo walk was driven in-session on 2026-08-26 and it completed**, at **4 live turns** exactly as budgeted. Phase total **12 of ≤ 12**. Recorded below.

> **The demo walk, 2026-08-26, `google/gemini-3.6-flash`, 4 turns.**
>
> **Turn 1** — *"Putujem u Lisabon od 10. do 13. oktobra 2026, dvoje nas je, budžet oko 90 evra po noći. Nađi mi smeštaj."* The run suspended and the panel rendered: *"Choose where to stay in Lisabon. 3 nights from 2026-10-10 for 2 guests."* The thread auto-titled itself *Smeštaj u Lisabonu oktobar*.
>
> **Turn 2** — the card selected and *Choose this* pressed. It flipped to **Chosen.**, the continuation merged into the same bubble, the agent called `check_availability`, confirmed the dates, and volunteered both the over-budget caveat and the simulation disclosure unprompted: *"podaci o smeštaju i cenama dolaze iz simuliranog kataloga, a rezervacija kroz ovaj sistem beleži plan u vašem profilu i ne predstavlja stvarnu rezervaciju kod smeštajnog objekta niti uključuje naplatu."*
>
> **Turns 3–4** — *"Rezerviši mi taj smeštaj."*, deliberately the bare Serbian imperative whose class was refused at stage 4. **It passed the classifier and reached the chat model**, which is stage 6's fix verified on the production path rather than only in the eval harness. `create_booking` suspended with the approval card; **`GET /bookings` held 3 rows with no `stay_lisbon_06` among them while it was pending, and 4 with `stay_lisbon_06` confirmed at 420 EUR after** — the gate proven on both sides for the second time in this phase.
>
> **Step 4, zero turns.** The bookings page showed the new row grouped under `Active`, with its city. With `SUPPLY_PROVIDER=off` and a restart, `GET /agent/status` reported `supply: false` and the sidebar read **Chat, Trips, Profile**. The agent's own answer was *not* spent a turn on: the byte-identity spec already proves the tools are absent and the prompt is identical to phase 4's in that mode, which is a stronger claim than one model answer.
>
> **One finding, and the first diagnosis of it was wrong — which is the part worth keeping.** Turn 1 produced **one** card instead of four. The snapshot showed the model had sent `{"kind":"apartment", …}`, and this block first recorded that as a filter *the model volunteered unprompted*, proposing that `kind` be dropped from `search_stays`' input schema. **That was wrong, and the correction came from reading the demo script rather than from re-running anything:** the demo account's travel profile carries `accommodationType: "apartment"`, and the profile is injected into the system prompt — so the model was **applying the traveller's stated preference**, which is phase 2's personalisation working exactly as designed. What is real is the *interaction*, and neither feature is at fault: **a narrow preference over a small catalogue produces a result set smaller than the card count**, and Lisbon holds one apartment. The selection mechanism was correct throughout, over-budget flag and explanation included — it faithfully offered a choice of one. Further work therefore belongs to the **catalogue or the search**, not the schema: widen when a preference-filtered set falls below the card count, and say that the preference was relaxed. The transferable lesson: **a finding read out of a snapshot without checking what the prompt already said can blame the model for obeying.**
>
> **Two operational notes for whoever repeats this.** `SUPPLY_PROVIDER=off` as a shell prefix does **not** reach the process through npm's Windows shim — put it in `.env`. And `.env` is not a watched source, so `start:dev` will not restart for it; the process must be killed, and killing the npm wrapper leaves the Nest child holding port 3000.

## 7. Risks & mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Suspend chunk→part chain differs on `@mastra/ai-sdk@1.7.2` from documented behaviour (transient part, missing second part, unexpected `state`) | Medium | High for stage 5 | Stage 0 records the real shape with 0 turns; stage 5 has one render path parameterised by that finding; fallback 4.2 exists. |
| 2 | #11531-class: resumed stream not self-contained, `useChat` throws | Medium | High | Stage 0 probe; `withSelfContainedResume` transform prepared in the same stage if needed, same shape as `withFixedRefusal`. |
| 3 | #10439: suspending tool with `outputSchema` fails validation | Medium | Low | No `outputSchema` on suspending tools; validate inside `execute`; revisit if the probe is clean. |
| 4 | Real model does not call `search_stays` (prefers prose, or the schema is rejected as in §4.6.69) | Medium | Medium | Input schemas are plain objects of strings/numbers/enums-of-strings; `tool-schema-portability.spec.ts` walks them; stage 3's two live turns are the proof. The prompt's supply sentence names the tool. |
| 5 | Quota: a selection is **two** turns minimum, a booking four | High | Medium for verification | Every live check priced; scripted fixtures carry development; total phase budget ≤ 12 turns. |
| 6 | Scope: part-time budget runs out mid-phase | High | Medium | Every stage names its cut-first item; stages 0–3 alone are a complete thesis story (second server + selection); 4–5 are depth. |
| 7 | Mapbox ToS breach by a convenient seed script | Low | High (account) | Decision 4.5; the seed is offline; `verify:supply-skeleton` uses Open-Meteo only and stores nothing. |
| 8 | The switch erodes — a later change reaches the simulation directly | Medium | Medium (reversibility lost) | Stage 0's byte-identity spec with the provider `off`; a static import-boundary spec: nothing outside `mcp/travel-supply/` imports `simulation/`. |
| 9 | A real provider later needs per-request credentials the seam does not carry | Low now | — | `SupplySource` methods take a `SupplyContext` (clock, currency, **and** an opaque `credentials?`) from day one so the signature does not change. |
| 10 | `search_activities` multi-select resume semantics are messier than single-select | Medium | Low | Cut-first of stage 3; stays carry the demonstration. |

## 8. Thesis relevance

| Thesis chapter | Stage(s) | What it provides |
|---|---|---|
| Bounded autonomy / HITL | 3, 4, 5 | Two distinct human-control primitives — selection (suspend) and approval — demonstrated in one conversation, with the framework mechanics and their asymmetry on the MCP path (ADR-0006) |
| MCP architecture & primitives | 2 | A **second** custom server with all three primitives; the ADR-0003 source-binding pattern shown to be reusable; tool annotations as the spec's risk vocabulary |
| Transport & identity | 2, 3 | Third instance of the theme: a run can pause in-process and cannot over `tools/call` |
| Simulation of external services | 1 | Seeded, reproducible catalogue with RM-grounded dynamics and injected failures — cf. seed-driven sandboxes (ComplexMCP, τ-bench) in agent evaluation literature; the distinction between simulation and mocking stated with evidence |
| Design for replacement | 0, 6 | The seam-and-switch, and the security consequence of a future real provider recorded before it exists |
| Security | 4, 6 | A third approval-gated write; the selection payload named as a future injection surface |
| Further work | 9 | Real provider (Booking.com MCP — availability and pricing unverified), flights, free-text selection via `autoResumeSuspendedTools`, live elicitation, a capacity calendar, a hold sweeper |

## 9. Out of scope for Phase 5

- Flights, airlines, IATA data — by decision with the owner.
- Any real supply provider. The owner's candidate (a Booking.com MCP server) is recorded in `00-project-overview.md` as *under consideration*; its availability, licensing and pricing are **unverified** and are not researched in this phase.
- Live MCP elicitation in chat (plan 03 decision 4.5 stands).
- Streamable HTTP serving of either custom server (plan 03 stage 7 closure stands).
- Payments, cancellation policies, refunds — a booking has a status and nothing else.
- Browser automation (still a person's job; see §4.9.4).
- Any tool accepting `userId`; reintroduction of `@mastra/nestjs`; MCP SDK v2 (hard rules 3–5, permanent).

## 10. Definition of Done (phase-level)

- [x] A second custom MCP server, `travel-supply`, exposes tools, resources and a prompt over stdio, Inspector-proven with `npm run verify:supply-server`.
- [x] `search_stays` suspends the agent run with options; the user's choice resumes it through `POST /agent/chat/resume`; a reload recovers the options from the snapshot; another user's run is unexpressible.
- [x] `create_booking` is approval-gated and is the only path a booking takes into existence; `bookings` is the user's durable record with a snapshot of what was booked.
- [x] `SUPPLY_PROVIDER=off` leaves the agent, prompt, suite and bundle byte-identical to phase 4's; nothing outside `mcp/travel-supply/` imports the simulation.
- [x] The catalogue is deterministic under `SEED`, carries season/weekend/lead-time/LOS dynamics and reproducible failure cases, and is sourced from an attributed offline dataset — never from Mapbox.
- [x] Every `[verify at install]` in §5 is resolved, every stage has its departure block, every cut-first item is either built or recorded as cut with the sentence the thesis will use.
- [x] ADR-0006 committed; `05-security-model.md`, `04-api-contract.md`, `01`/`02`/`00`, `06` §14.11 and `CLAUDE.md` §4/§7/§8 updated; `openapi.json` and Postman current.
- [x] Live verification total ≤ 12 turns, each recorded with date and outcome.
- [x] Full suites green on the closing date and counted.

---

## Appendix A — Demo walk addition (≤ 4 turns)

1. *"I'm going to Lisbon 10–13 October, two of us, around €90 a night, we like food."* — progress strip (profile, weather, geocode), then **three or four stay cards** with one flagged over budget. *(1 turn)*
2. Pick the second card — the reply continues in the same bubble: *"Holding Casa do Castelo for 15 minutes…"* *(resume; 1 turn)*
3. *"Book it and add it to my trip."* — approval card with option, dates, total. Approve. *(2 turns)*
4. Open **Bookings**: one confirmed row; open the trip: the stay listed on day 1. Set `SUPPLY_PROVIDER=off`, restart, ask the same question: the agent says it cannot search stays — and says so because the tool is absent, not because it was told to.

## Appendix B — Resume wire contract

**Settled.** Recorded from stage 0's mock-driven spec and stage 3's two live turns
(2026-08-25), not from documentation. The canonical version for a client author is
`04-api-contract.md` §6.10 and §6.11; this is the compressed form.

**When the run pauses.** Mastra emits one `tool-call-suspended` chunk;
`toAISdkStream` turns it into exactly **one** v6 part, `data-tool-call-suspended`,
carrying `{ state, runId, toolCallId, toolName, suspendPayload, resumeSchema }`.
There is **no second part** — the two-part treatment is special-cased for
approvals only — and **no `transient` flag**, so it does reach `message.parts`
live. The stream then **ends**: no `finish`, because the turn has not finished.

**The tool part is never touched.** It stays at `input-available` for as long as
the run is pending, which is indistinguishable from a call still running;
`ai@6`'s tool-part `state` union has no `suspended` member, so this is structural
rather than an omission. Once the selection is answered it reaches `result`
normally.

**Nothing `data-*` is persisted.** Confirmed in SQL on the live conversation:
`data-tool-call-suspended` appears in zero `mastra_messages` rows. So a reloaded
page has exactly two sources and they do not overlap — **live → the data part,
reloaded → `GET /agent/threads/{id}/pending-selection`**.

**Recovering it.** `GET /agent/threads/{id}/pending-selection` → **200 either
way**, `{ pending: null }` when nothing waits, otherwise
`{ toolCallId, toolName, suspendPayload, suspendedAt }`. No `runId`. A run waiting
on an *approval* is `null` here and is served by `pending-approval` instead.

**Answering it.** `POST /agent/chat/resume` with
`{ threadId, toolCallId?, resumeData }` — `strictObject`, **no `runId`**, the run
found from the thread and the caller's JWT. `resumeData` is validated twice: once
against the paused tool's `resumeSchema`, looked up by the tool name *from the
snapshot*, and once against the option ids the run actually offered. Both before
the stream begins, which is what makes them envelopes.

**Vocabulary.** 400 `VALIDATION_FAILED` — the pending call wants an approval,
`resumeData` does not fit the tool, the chosen option was never offered, or the
body carries an unknown key. 403 — the thread is another traveller's. 404 —
no such thread, nothing waiting, already answered (the snapshot is deleted), or
the run is waiting on an approval rather than a selection. 503
`MODEL_UNAVAILABLE` — the provider failed the resumed turn before producing
anything.

**The continuation.** Carries **no `start` chunk**, so it merges into the
assistant message already on screen. It opens on `tool-output-available` with
**no preceding `tool-input-available`** (Mastra #11531, still open for ordinary
tools) — harmless because `useChat` keeps the tool part from the opening turn,
but it means **stage 5 must not resume from an empty transcript**. `X-Thread-Id`
is always present: a resumed turn runs no input processors, so it can neither be
refused nor withdrawn.
