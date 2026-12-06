# CLAUDE.md — Itinera

This file is the entry point for every Claude Code session in this repository.
Read the linked documents before planning or writing code.

---

## 1. What this repository is

**Itinera** is an agentic AI travel-planning web application.
It is the practical part of a bachelor's thesis at the Faculty of Electronic
Engineering, University of Niš:

> *"Agentski AI sistem zasnovan na velikim jezičkim modelima i Model Context
> Protocol-u za inteligentno planiranje putovanja"*
> (An agentic AI system based on large language models and the Model Context
> Protocol for intelligent travel planning)

An LLM-driven agent autonomously calls tools exposed over the **Model Context
Protocol (MCP)** — a third-party MCP server (Mapbox) and custom MCP servers
owned by this project — to produce a personalised travel itinerary for an
authenticated user.

Because this is thesis work, **architectural decisions must be explainable and
defensible**, not merely functional. When a decision has a trade-off, record it
in the relevant document rather than leaving it implicit in code.

---

## 2. Required reading (in order)

| Document | Read it when |
|---|---|
| [`docs/00-project-overview.md`](docs/00-project-overview.md) | Always. Domain, scope, glossary, what the system does and does not do. |
| [`docs/01-architecture.md`](docs/01-architecture.md) | Always. System architecture, repository layout, backend module structure, request flows. |
| [`docs/02-tech-stack.md`](docs/02-tech-stack.md) | Before adding any dependency or changing versions. Pinned versions and the rationale behind each choice. |
| [`docs/03-backend-conventions.md`](docs/03-backend-conventions.md) | Before writing any backend code. Coding rules, file naming, error handling, validation, Swagger. |
| [`docs/04-api-contract.md`](docs/04-api-contract.md) | When adding, changing, or consuming an HTTP endpoint. Canonical route catalogue. |
| [`docs/plans/01-bootstrap-and-auth.md`](docs/plans/01-bootstrap-and-auth.md) | **Complete.** Read it for how phase 1 was built and why — every stage records what it settled for the ones after it. |
| [`docs/plans/02-agent-core.md`](docs/plans/02-agent-core.md) | **Complete.** Read it for how the agent was built and why — Mastra runtime, streaming chat, memory threads, native tools, scope guardrail, tracing. Every stage records its departures from the written plan, and several correct it. |
| [`docs/plans/03-mcp-integration.md`](docs/plans/03-mcp-integration.md) | **Complete.** Read it before touching anything MCP. Its §5 records which API facts were verified against installed packages and which turned out to be drift; every stage records its departures, and several correct the plan rather than the code. Stage 7 is closed as further work with a cost assessment. |
| [`docs/plans/05-travel-supply.md`](docs/plans/05-travel-supply.md) | **Complete.** Travel supply, option selection via tool suspend/resume, simulated booking. Written outside the repository and verified at stage 0, which **corrected five of its §5 API facts and three of its file paths** — read the reconciliation note at the top of §5 and stage 0's departure block before trusting anything else in it. On this plan a stage's departure block corrects the plan more often than not, and a stage's task list overstated the remaining work **five times running**. |
| [`docs/plans/04-frontend.md`](docs/plans/04-frontend.md) | **Complete.** The record of *why* the frontend is built the way it is — stack decisions D1–D8, the verified wire contract, the Design blueprint. For *how* to write frontend code, read `06` below instead; it is the finalised authority and this plan defers to it. Its §5 pins were written before installing and four were wrong; every stage carries a departure block, and several correct the plan rather than the code. |
| [`docs/05-security-model.md`](docs/05-security-model.md) | Before touching anything an untrusted party can reach — a tool result, a tool description, an MCP server definition. The threat model for the agentic surface, what actually stops each attack, and the one mitigation that is deliberately *not* a boundary. |
| [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md) | **Finalised.** Before writing any frontend code — the way `03-backend-conventions.md` is read before backend code. Folder and naming law, the `import.meta.env` boundary and its one carve-out, the data layer, the D8 form law, the layout law, the chat law, what the smoke suite covers and what it deliberately does not, and the table of where plan 04 is wrong. Its subsection numbers are cited from source comments — **never renumber one**. |
| [`docs/07-agent-skills.md`](docs/07-agent-skills.md) | Before adding an agent skill, and before trusting one. How they are installed and committed, and the table of where their generic advice is wrong for this repository. |
| [`docs/08-deployment.md`](docs/08-deployment.md) | Before touching anything that runs outside a developer's machine — a workflow in `.github/`, `frontend/vercel.json`, the `Dockerfile`, `TRUST_PROXY`, a hostname — **and before shipping a change, which is §13**: one Release workflow run from `dev`, never a merge into `main`. The topology, the one-off Azure setup, and the three traps that are invisible in code: the registrable-domain rule that keeps the refresh cookie alive, the health probe that must not touch the database, and the proxy hop count. |
| [`docs/eval/README.md`](docs/eval/README.md) | Before citing any measured number, and before changing a measurement script. What has been measured, at which boundary, and what the figures do **not** support. The tables beside it are generated — never hand-edit them. |

**The `mastra` skill is installed** and is the right way to look up Mastra APIs —
its own rule is to read the embedded docs of the *installed* version before
anything else, which is what keeps it in step with the pinned 1.57.0. One
correction it needs in every session, because getting it wrong is silent: its
paths are written for a repository root, and **this project's are under
`backend/`** — `backend/node_modules/@mastra/core/dist/docs/`. Following it
literally finds nothing and falls back to remote documentation for whatever
version shipped this week. The rest of its caveats are in
[`docs/07-agent-skills.md`](docs/07-agent-skills.md) §4.

**The `shadcn` skill is installed too**, and it needs the same correction as
`mastra` in every session, for the identical structural reason: it injects
`` !`npx shadcn@latest info --json` `` as its "Current Project Context", and that
command must run **inside `frontend/`**. From the repository root it answers
`"config": null` with no error, and every later instruction that reads the
project context — the import alias, the icon library, the primitive base, the
installed component list — then reads nothing. The rest of its caveats, and those
of `frontend-design` and `vercel-react-best-practices`, are in
[`docs/07-agent-skills.md`](docs/07-agent-skills.md) §4.

Plans live in `docs/plans/`. Exactly one plan is active at a time; it is named in
section 4 below. **There is currently no active plan** — 01 through 05 are all
complete, and `docs/plans/06-*.md` is written when phase 6 begins, not before
(§5.2). What phase 5 inherited is §4.9, what its stages settled is §4.10, and
**what phase 6 inherits is §4.11** — read that one first.

---

## 3. Hard rules

These are non-negotiable. Violating them breaks the thesis architecture.

1. **Never introduce a dependency that is not listed in `docs/02-tech-stack.md`**
   without first proposing it and getting explicit approval. If approved, add it
   to that document in the same change.
2. **Backend runs NestJS on the Express platform.** Never switch to Fastify. The
   original reason — `@mastra/nestjs` is Express-only — no longer applies, but
   the streaming chat endpoint writes to the Express `Response` directly, and
   every `app.use()` in `main.ts` is Express middleware. Changing platforms is a
   rewrite of the HTTP edge for no gain.
3. **The agent HTTP surface is first-party controllers under `/api/v1/agent`.**
   Never mount `MastraModule` or any framework-supplied router. It registers a
   catch-all `@All('*')` at the global prefix and cannot derive `resourceId`
   from the authenticated user — reasoning and evidence in
   [`docs/adr/0002-first-party-agent-http-surface.md`](docs/adr/0002-first-party-agent-http-surface.md).
4. **The user identity (`userId`) never comes from the LLM.** It is read from a
   verified JWT and injected into the Mastra request context. No agent tool may
   accept `userId` as a model-supplied input parameter.
5. **MCP stays on specification revision `2025-11-25` and
   `@modelcontextprotocol/sdk` major version `1.x`.** The `2026-07-28` revision
   and the v2 SDK packages (`@modelcontextprotocol/server`, `.../client`,
   `.../core`, `.../node`, `.../server-legacy`) are explicitly out of scope; they
   are thesis "further work". Never run an upgrade that crosses this line.
   **This is not theoretical, and the trap is one command wide:
   `@mastra/mcp@1.15.0` is the last release on the v1 SDK line — `1.16.0`, which
   is what `npm install @mastra/mcp` gives you, depends on the five v2 packages
   directly.** So the pin is exact and must stay exact; `src/mcp/__tests__/mcp-sdk-boundary.spec.ts`
   fails the suite if any v2 package reaches the lockfile at any depth. Evidence
   and the cost of the freeze are in `docs/02-tech-stack.md` §2.3.
6. **No secrets in the repository.** `.env` is git-ignored; `.env.example` is
   committed and must stay in sync with `src/config/env.schema.ts`.
7. **Validation happens at the boundary with Zod.** No unvalidated `any` crosses
   a controller boundary. See `docs/03-backend-conventions.md`.
8. **Do not weaken auth for convenience.** Password hashing parameters, token
   lifetimes, rotation, and rate limits are specified in the plan and are part of
   the thesis contribution.

---

## 4. Current state

> Keep this section literally true. It is the first thing every session reads, and
> a session that trusts a stale checklist will redo or skip work. Tick a box in
> the same commit that earns it.

- **The thesis has been defended, successfully, on 2026-09-30** — reported by
  the repository owner on 2026-11-19, which is the date some later entries
  carry; the defence itself is the earlier one. The project is now in **maintenance**: work continues
  only if and when it is picked up, and what was set up for that is the release
  flow in §4.12.15 and ADR-0008. The phase-by-phase record below is history, kept
  because it is still the fastest way to learn why the system is the way it is.
- **Phase:** 5 of 6 — *Travel supply, option selection and simulated booking* —
  is **COMPLETE**, all seven stages, on
  [`docs/plans/05-travel-supply.md`](docs/plans/05-travel-supply.md).
  **What phase 6 inherits is §4.11.**
  **Stage 6 is complete**: [ADR-0006](docs/adr/0006-two-levels-of-human-control.md)
  — the phase's central argument, that **which kind of human control is a
  property of the question rather than of the risk** — plus the document sweep
  and one measured defect fixed. The defect is the one worth knowing: **the
  scope classifier had been refusing real booking requests**, and the eval set
  could not see it, because it was written in plan 02 when the agent could only
  plan a trip. Six supply cases and one line in the classifier's in-scope list
  later, it is **35/36 = 97.2 %** with in scope 19/19 and out of scope 11/11 —
  and the single failure is the same borderline case that failed at 29/30, so
  nothing regressed (§4.10.76). The general rule is §4.10.77: **an eval set
  written against the capabilities that existed is one that expires.** Two more
  things: **half of stage 6's task list was already done**, the fifth stage
  running on this plan (§4.10.79), and **stage 1's cut-first item really was
  cut** — `sold_out` is a seeded roll, not contention, and the thesis sentence
  for it is §4.10.78.
  **Stage 5b is complete, and with it the whole frontend of phase 5.** Bookings
  have a page: grouped `Active`/`Past`, cancellable through a
  `ConfirmationDialog`, listed on the trip they belong to, behind a nav entry
  gated on `capabilities.supply`. Its design decisions are `06` §14.12 and worth
  reading before touching them — **a booking is an interval and the card's
  structure says so** (§4.10.66), **exactly one thing is accented and it is a
  hold counting down** (§4.10.67), and **that countdown refetches rather than
  relabelling**, because expiry is the server's to declare (§4.10.68). One
  backend change the plan did not foresee: the summary now carries the city,
  because a booking list is the one place with no conversation around it to
  supply one (§4.10.65). Verified in a browser on 2026-08-26 at a cost of **zero
  model turns**. Frontend suite **9 files / 70 specs**; `ChatPage` is 101.80 kB
  gzip, +4.8 KB for all of phase 5's chat work against a 15 KB budget.
  **Stage 5a is complete**, and with it **both human-control primitives are on
  screen** — the phase's thesis claim rendered rather than asserted. The
  traveller sees option cards, picks one, and the conversation continues in the
  same bubble; a reload mid-choice restores them from the snapshot. Stage 5 was
  **split** — 5b is the bookings page (§4.10.56). Four things are worth knowing.
  **A selection card is driven by the *data* part where an approval is driven by
  the *tool* part** — mirror images, and `06` §14.11 is the law (§4.10.57).
  **Suppressing the suspended tool call is what ends the hang**, through
  `suspendedParts.ts`, computed once per message (§4.10.58). **The choice-card
  already existed in the registry** — `FieldLabel > Field` gives the surface and
  the checked highlight for free, found by reading the installed source rather
  than the skill's summary (§4.10.59). And **fixtures are recorded from the wire
  at zero quota** by a spec that also asserts them, which is the standing answer
  to §4.8.46 (§4.10.60). Verified live in a browser with **4 turns** on
  2026-08-25 (§4.10.62). Frontend suite is **8 files / 56 specs**; the backend is
  untouched.
  **Stage 4 is complete**: `bookings` — the traveller's durable record of what
  was reserved, written **only** through the approval gate, with a snapshot of
  the option so the catalogue can be re-rolled or replaced and a booking still
  says what was booked. Its engineering contribution is **lazy expiry**: a hold
  lapses when somebody reads it, evaluated as one conditional `UPDATE` that
  decides and writes at once (§4.10.48), so nothing sweeps the table and
  `@nestjs/schedule` is still absent. Four things are worth knowing. **Task 4 of
  the plan was already built** (§4.10.47) — read the departure block before the
  task list, which has now been right three stages running. **The trip link is
  per binding** and is the third application of the ADR-0003 pattern: `tripId`
  exists in `create_booking`'s schema only where something can check it
  (§4.10.49). **Plan task 5 is cut** — a bookings array on `traveler://trips/{id}`
  would be empty on every read a client could make (§4.10.51). And **the scope
  classifier refused a booking request** in live verification, which the eval set
  cannot currently see and stage 6 owes a fix (§4.10.53). Verified live on
  2026-08-25 with the gate proven on **both sides** of the answer — zero rows
  pending, one confirmed row after (§4.10.54). Suite is **975** (720 unit + 255
  e2e), `openapi.json` now **27 paths / 35 operations**.
  **Stage 3 is complete**, and it is the one that makes the phase's thesis claim
  true: **two distinct human-control primitives — selection and approval — in
  one conversation**, on separate routes, told apart by the run itself. The agent
  now pauses a stay search with option cards, `POST /agent/chat/resume` continues
  it with the traveller's choice, and `GET …/pending-selection` recovers the
  options from the snapshot for a reloaded page. **The supply source is bound at
  last** (§4.10.36) — so a stay search pauses a *real* chat turn from this
  commit, and because the cards are stage 5, the browser shows a tool call that
  never finishes until then: work with `SUPPLY_PROVIDER=off` or the `?stream=`
  fixtures. Four things are worth knowing before touching it. **Three of its
  seven planned tasks were already done** by stages 0 and 2 (§4.10.37), so read
  the departure block before the task list. **`checkAvailability` returns a
  sold-out option, not `null`** — the resume branch had been accepting one as a
  confirmed choice, and it was the standing warning in this document that caught
  it on day one (§4.10.38). **The approval and selection predicates must never be
  merged** (§4.10.39). And **a `resumeSchema` is looked up in a static registry,
  never through `agent.listTools()`**, which would spawn the Mapbox subprocess on
  a resume request (§4.10.40). Verified with **two live turns** on 2026-08-25,
  which discharged risk 4 and confirmed §4.10.5 on a live pipeline (§4.10.43).
  Suite is **947** (714 unit + 233 e2e), `openapi.json` now **25 paths / 32
  operations**.
  **Stage 2 is complete**: the **second custom MCP server**, `travel-supply` —
  five tools with annotations, two static resources, a booking template with
  per-booking enumeration, one prompt, its own stdio entry point, and
  `npm run verify:supply-server` as the Inspector artifact. It is the stage that
  turns ADR-0003 from an anecdote into a pattern, because **both** findings that
  shaped the first server reappeared unchanged (§4.10.26). Three things are worth
  knowing before touching it: `structuredContent` exists only for a tool with an
  `outputSchema`, which is why a tool that may suspend declares none (§4.10.27);
  the memory booking store came **forward from stage 4** so that
  `create_booking` could demonstrate an approval-gated write going through
  ungated over `tools/call` (§4.10.29); and the Honesty block in the prompt
  became a lie for the fourth time and was fixed in the same commit (§4.10.32).
  Suite is **911** (698 unit + 213 e2e), `openapi.json` unchanged at 23 paths /
  30 operations.
  **Stage 1 is complete**: the seeded deterministic catalogue — ten curated
  GeoNames destinations, `splitmix32` over named streams, the four
  revenue-management price levers, stays and activities, and
  `createSimulatedSupplySource` as the one door into `simulation/`. It is
  **built but not wired**: `mastra.provider.ts` still passes
  `supplySource: undefined`, because binding it before the resume route exists
  would pause real chat turns with nothing able to answer them — so the switch
  now flips in **stage 3**, and the stale marker was retargeted. Its facts are in
  **§4.10.14–25**; the three worth knowing before touching anything are that the
  option id is the only channel a destination survives a round trip through
  (§4.10.15), that `over_budget` is a property of the *question* rather than of
  the option (§4.10.16), and that a price cannot move within a UTC day
  (§4.10.17). Suite is **852** (639 unit + 213 e2e), `openapi.json` unchanged at
  23 paths / 30 operations.
  **Stage 0 is complete** and it was the phase gate: a tool suspend produces a
  resumable run on the installed bundle, proven end to end with **zero live
  model turns**, so decision 4.2's fallback is never spent and stages 3 and 5
  keep the shape they were planned in. It also landed the `SupplySource` seam and
  the `SUPPLY_PROVIDER` switch, the `search_stays` suspend skeleton behind that
  switch, and `capabilities` on `GET /agent/status`. The facts it settled are in
  **§4.10**, and five of them **correct plan 05 §5** — the plan's departure block
  and its `[verify at install]` lines are reconciled in the same commit. Suite is
  **741** (528 unit + 213 e2e), `openapi.json` unchanged at 23 paths / 30
  operations.
- **Phase 4 of 6** — *Frontend* — is **COMPLETE**, all six stages, on
  [`docs/plans/04-frontend.md`](docs/plans/04-frontend.md). **What phase 5
  inherits is §4.9.** **Stages 0 and 1 are
  complete**: `frontend/` is scaffolded and runnable, three agent skills are
  installed and registered, [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md)
  exists, and the data layer is in place — the in-memory token, the axios
  instance with a **measured** single-flight refresh, the query client whose keys
  are paths, and one normalised error type. **Stage 2 is complete**: the D8 form
  layer compiles against the installed shadcn generation, all five auth screens,
  the router with `ProtectedRoute`/`GuestRoute` and lazy chunks, boot-time
  session restore, and the sidebar shell. Its schema layer is verified against
  the live backend (§4.8.38), and its three browser-behaviour DoD boxes were
  checked by hand on 2026-08-16 (§4.8.39). **Stage 3 is complete**: streaming
  chat over a custom transport, the thread sidebar with rename and delete,
  backwards-paginated history, the transient progress strip, guardrail-refusal
  rendering, and the markdown surface. It settled the phase's biggest open
  question — **shadcn's own chat primitives, not Vercel AI Elements** (§4.8.41)
  — and its wire contract was verified against the live backend with 25 checks
  (§4.8.49). **Stage 4 is complete**: the approval card answers as well as
  renders, over `POST /agent/chat/approval` through the same `useChat` with a
  per-request endpoint override; the continuation merges into the same assistant
  message; a reload mid-approval restores the card by patching the transcript
  from the run's snapshot; and `update_preferences` shows a before → after diff.
  It settled that **the tool part, not the `data-*` part, is the approval**
  (§4.8.55) and that **a declined call emits no chunk at all**, so the client
  writes that terminal state itself (§4.8.56) — both verified against the live
  backend with 38 checks. **Stage 5 is complete**: the trips list and the
  two-pane trip detail with a lazy Mapbox map, trip rename/status/delete, and the
  whole profile page — the eleven-field preferences document, display
  name/avatar, and change-password — all on the D8 form layer. It added the
  phase's only two npm dependencies (`react-map-gl`, `mapbox-gl`) and two D8
  fields rather than plan 04's one, because **Base UI's Combobox refuses
  free-form text and the registry ships no Autocomplete** (§4.8.65). It also
  settled that **`POST /trips` gets no UI at all** (§4.8.70), so the
  approval-gated `save_trip` is the single path a plan takes into existence.
  Verified against the live backend with 50 checks at a cost of **zero model
  turns**. **Stage 6 is complete**: the frontend's first automated tests — a
  Vitest smoke suite of 6 files / 28 specs — plus the brand mark and favicon set,
  and the documents that close the phase. Its two most useful findings are that
  **the polish list it was written to do had already been done** by the stages
  that shipped those surfaces (§4.8.86), and that **`import.meta.env.DEV` must
  stay inline or the production tree-shake stops being a guarantee** (§4.8.88).
  Every mechanical claim in the suite was proven to fail before being kept
  (§4.8.90). Progress and the facts each stage settled are in §4.8. Phase 4 made
  exactly **one** backend change and no more: `exposedHeaders` on `enableCors`
  (§4.8.21). **One phase-level DoD box is deliberately unticked** — the
  single end-to-end demo walk, which is a person's to do and is scripted in the
  plan; every behaviour in it has per-stage live verification behind it.
- **Phase 3 of 6** — *MCP integration* — is **COMPLETE**, on
  [`docs/plans/03-mcp-integration.md`](docs/plans/03-mcp-integration.md).
  Stages 0 through 5 are complete: the agent consumes an external MCP
  server (Mapbox, over stdio), this project exposes one of its own
  (`travel-profile`, all three primitives, Inspector-proven), both write tools
  are gated by a human approval that streams out and is answered on its own
  route, the native-vs-MCP measurement is reproducible via
  `npm run eval:mcp` with its results in [`docs/eval/`](docs/eval/README.md),
  and `trips` makes "the database, not the transcript, is the source of truth for
  itineraries" literally true. That is the phase MVP, its HITL requirement, its
  headline experiment and its durable-output deliverable. Stage 5 was **not**
  cut, so decision 4.4's hedge was never spent. **Stage 6 is complete too**:
  three injection vectors seeded as a hostile server, one deterministic
  mitigation on `processToolResult`, a live demonstration, and
  [`docs/05-security-model.md`](docs/05-security-model.md) — which says in as
  many words that the shield is *not* a boundary and that identity and approval
  are. It also found and fixed a defect that had made **every real-model turn
  fail since stage 5** (§4.6.69). **Stage 7 was optional and is not built** —
  closed as further work with its cost assessed rather than left open, because
  every piece of its plumbing was verified to exist and the blocker is the OAuth
  and identity design around it, plus a second cost stage 6 uncovered:
  `requireApproval` is inert on the MCP path, so exposing the real-data server
  over HTTP would need the HITL gate rebuilt at that boundary (§4.6.79).
  Phase 2 is complete
  (phases are defined in
  [`docs/00-project-overview.md`](docs/00-project-overview.md) §6)
- **Completed plan:** [`docs/plans/01-bootstrap-and-auth.md`](docs/plans/01-bootstrap-and-auth.md),
  all nine stages
- **Completed plan:** [`docs/plans/02-agent-core.md`](docs/plans/02-agent-core.md),
  all eight stages. The facts each stage settled are in
  §4.5 below. Stage 1 departed from the written plan — see
  [`docs/adr/0002`](docs/adr/0002-first-party-agent-http-surface.md) — and
  stages 2, 3, 4, 5 and 6 each recorded their own departures in the plan itself.
  For 2 and 3 the installed Mastra version forced them; stage 4's were chosen, and
  the plan says which and why. Stage 5's came from the *upstream services* rather
  than from Mastra: the plan's Frankfurter v1 call is disqualified for this
  project because v1 has no RSD and hides the fact (§4.5.43). Stage 6's central
  one is Mastra again, and it is invisible in the types: an input processor is
  passed no `writer`, so the fixed refusal cannot be streamed from where it is
  decided (§4.5.48).
- **Completed plan:** [`docs/plans/03-mcp-integration.md`](docs/plans/03-mcp-integration.md),
  stages 0–6; stage 7 was optional and is closed as further work with its cost
  assessed (§4.6.79). The facts each stage settled are in §4.6, and **what the
  next phase inherits is §4.7**. This plan departed from itself more than either
  of the others, and almost always because an installed package disagreed with
  the documentation it was written from — read the departure blocks before
  trusting §5.
- **Completed plan:** [`docs/plans/04-frontend.md`](docs/plans/04-frontend.md),
  all six stages. Its §5 pin table and several of its stage-0 tasks were
  written before anything was installed, and four of them turned out to be wrong
  — the toast library, the Zod resolution, the AI SDK tags, and the stated reason
  for the dev proxy. Every stage recorded its own departures, and
  [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md) §7 is the
  single table of where following the plan literally produces broken code. **That
  conventions document, not this plan, is now the authority** for how the
  frontend is written.
- **Active plan:** [`docs/plans/05-travel-supply.md`](docs/plans/05-travel-supply.md),
  stages 0–5 complete, **stage 6 next** (ADR-0006, the documents, and the eval-set
  gap). Read its §5 *with the reconciliation note
  at the top of it* — stage 0 corrected five of its `[verify at install]` lines
  and three of its file paths — and read **every stage's departure block** before
  its stage text; on this plan they correct the plan more often than not. Stage
  1's is stale in four places (the `(seed, clock)` signature,
  `destinationId`/`type` on the search input, the memory booking store, and "§5"
  as the home of the GeoNames attribution). **Stage 4's departure 6 cuts its own
  task 5**, so no bookings array reaches `traveler://trips/{id}`. **What stage 5
  needs most is Appendix B** — now filled in, and the resume wire contract it
  renders against — plus stage 0's finding that a reloaded page has exactly two
  card sources and no third (§4.10.2), and stage 4's `GET /bookings` shape for
  the bookings page. Its own cut-first item is rehydration after reload, and
  **stage 0 raised that item's price**: cutting it leaves a tool card stuck at
  `input-available` forever, which is a hang rather than an absence.
- **Focus:** maintenance, since the defence (first bullet). Phase 6 —
  *evaluation, measurement, security demonstration, thesis writing*
  ([`docs/00-project-overview.md`](docs/00-project-overview.md) §6) — produced
  the thesis under `docs/thesis/` without a `docs/plans/06-*.md`. What follows
  in this bullet is what it started from. **Read §4.11 first** — it is what phase 6 inherits: the claims that
  are already evidenced, the ones that are not, the three measurement scripts and
  what each will not tell you, and the quota arithmetic that decides what can be
  measured at all. A plan for it is written when it begins, not before (§5.2).
  Phase 6's own security list is already named for it in
  [`docs/05-security-model.md`](docs/05-security-model.md) §8.
- **Deployed, since 2026-08-31, outside any plan.** `dev` is the default branch
  and where work happens; **`main` is moved only by the Release workflow**
  (`gh workflow run release.yml --ref dev`), never by a pull request or a push — and
  every release is a `vX.Y.Z` tag (§4.12.15,
  [`ADR-0008`](docs/adr/0008-release-from-dev-with-one-workflow.md)). The SPA is
  on Vercel and the API on **Azure Container Apps, scaled to zero when idle**
  (since 2026-12-06, ADR-0009 — ~25 s cold start), both under `gospaleks.rs`,
  with PostgreSQL on Neon. **Read §4.12 before touching a workflow, the
  `Dockerfile`, `TRUST_PROXY` or a hostname** — several of its facts describe
  failures that produce no error at all. The runbook is
  [`docs/08-deployment.md`](docs/08-deployment.md) — §13 for shipping a change —
  and the decision that shapes the topology is
  [`ADR-0007`](docs/adr/0007-one-registrable-domain-for-the-deployed-system.md).

Nothing in phase 1 is a placeholder to be replaced in phase 2. The auth system,
the error envelope, the configuration layer and both test suites are the ground
phase 2 builds on — in particular hard rule 4, that `userId` reaches an agent tool
from a verified JWT and never from the model.

### 4.1 Plan 01 progress

| Stage | Scope | State |
|---|---|---|
| 0 | Repository skeleton, Docker Compose, docs wiring | **complete** |
| 1 | NestJS skeleton: config, common layer, logging, Swagger, health | **complete** |
| 2 | Database layer: Drizzle schema, migrations, extensions | **complete** |
| 3 | Mail module: Nodemailer, typed templates, Mailpit | **complete** |
| 4 | Password and token services (pure logic, unit-tested) | **complete** |
| 5 | Core auth flows: register, login, refresh rotation, logout | **complete** |
| 6 | Optional email verification | **complete** |
| 7 | Password recovery and change | **complete** |
| 8 | Hardening, seeds, Postman, document reconciliation | **complete** |

### 4.2 What phase 2 inherits

A complete, authenticated HTTP API with the **whole** account lifecycle: register,
login, refresh with rotation and reuse detection, logout, logout-all, optional
email verification, password recovery and password change. Validated
configuration with security floors, the `ERROR_CODES` vocabulary and
`AllExceptionsFilter` envelope, redacted request logging, Swagger plus a committed
`openapi.json`, Drizzle with four migrated tables, working email, and a readiness
probe reporting `database` and `smtp`. Specifically:

- `UsersModule` owning `users` **and** `travel_profiles`, exporting only
  `UsersService`, with `GET`/`PATCH /users/me`. (`trips` is *not* here: plan 03
  stage 5 gave it its own `TripsModule`, because the argument that keeps profiles
  inside `UsersModule` is the registration transaction and nothing writes a user
  and a trip together.)
- `AuthModule` with `AuthService`, `AuthController`, `JwtStrategy`,
  `JwtRefreshStrategy`, `JwtAuthGuard` (global) and `JwtRefreshGuard`
- eleven auth routes; thirteen paths and fourteen operations in `openapi.json`
- a global `ThrottlerGuard` and a global `ZodSerializerInterceptor`
- 131 passing specs (78 unit, 53 e2e) and `docs/adr/0001`
- `npm run db:seed`, a generated Postman collection, and a multi-stage
  `Dockerfile` verified to migrate and serve

Facts phase 2 depends on — none of them re-derivable by reading a single file:

1. **Primary keys are `uuidv7()`**, generated by PostgreSQL 18 itself. Do not
   generate ids in application code.
2. **`users.email` is guaranteed lower-case** by `CHECK (email = lower(email))`.
   A repository may query `where email = $1` with a lower-cased parameter and
   trust it; the database rejects anything else on insert.
3. **`MailService.send()` never throws** and returns a boolean. There are three
   dispatchers on `AuthService` and the difference between them is load-bearing.
   `dispatchVerificationEmail` and `dispatchPasswordResetEmail` each wrap
   everything in `try/catch`, because `VerificationTokenService.issue` writes to
   the database and *can* throw and both are called **unawaited** — an escaping
   rejection from an unawaited call is an unhandled rejection, not a failed
   request. `register` and `forgotPassword` are those unawaited callers;
   `forgotPassword` must stay that way, because there response timing is the
   enumeration channel. `resendVerification` awaits the same method, which is
   safe because it resolves either way. `dispatchPasswordChangedEmail` has **no**
   `try/catch` and needs none: it issues nothing, both callers await it, and the
   only thing in it that can fail is `send`.
4. **Config is read through `loadConfiguration()`**, not `ConfigService`
   generics — see `src/config/`. `process.env` appears only inside `src/config/`.
   Rate limits are the exception to "configuration means environment variables":
   they are typed constants in `src/config/throttle.constants.ts`, for the reason
   in `docs/03-backend-conventions.md` §7.1.
5. **Domain exception subclasses are added by the stage that first throws them**,
   and live in the throwing module, not in `common/`. `modules/auth/exceptions/`
   holds `InvalidRefreshTokenException`, `InvalidTokenException` and
   `InvalidCredentialsException`; **`modules/users/exceptions/` holds
   `EmailAlreadyRegisteredException` and `UserNotFoundException`**, because
   `UsersService` is what decides a duplicate email is an error.
6. **Argon2 parameters come from config**, already floor-validated
   (`memoryCost ≥ 19456`, `timeCost ≥ 2`). Benchmarked in Stage 4 at a median of
   57 ms per hash; the baseline is kept and the reasoning is in
   `docs/02-tech-stack.md` §3.5.
7. **`TokenService` owns both token types and needs no users table.** The email
   travels inside the refresh payload, which is what lets `rotateRefreshToken`
   mint the next access token by itself. `issueSession(user, context)` is the
   entry point for register and login; `rotateRefreshToken(raw, context)` for
   refresh. `revokeToken` is silent on an unknown token, so logout is idempotent.
8. **Repository methods, `redeem`, `UsersService.markEmailVerified` and
   `UsersService.setPassword` take an optional trailing `DrizzleExecutor`.**
   `AuthService` injects `DRIZZLE` and opens the transaction for
   redeem-plus-action. `verifyEmail` is the two-participant version;
   `resetPassword` is the four-statement one — redeem, write the hash, confirm
   the address, revoke every refresh token. This does **not** breach the module
   boundary: auth supplies the transaction, `UsersModule` still runs every
   statement against `users`. Reasoning in `docs/01-architecture.md` §4.3.
9. **`PasswordService.verify` returns a boolean and never throws** — a malformed
   hash and a null `password_hash` are both `false`, and the null path burns a
   dummy verification first so the timing does not disclose the difference.
10. **A response schema only strips fields if the route carries
    `@ZodSerializerDto(Dto)`.** `createZodDto` drives request validation only;
    the global `ZodSerializerInterceptor` does nothing without the decorator. This
    is what makes "`password_hash` never reaches a response" structural.
11. **Guards run before pipes, so no guard reads a request body.** That ordering
    is why there is no `LocalStrategy`: login takes `@Body()` and calls
    `AuthService.validateCredentials`. See the departure note in the plan's
    Stage 5.
12. **Every `@Throttle` override targets the throttler named `default`.** A named
    throttler emits `Retry-After-<name>`, silently breaking the header
    `docs/04-api-contract.md` §2 promises. One override also carries a
    `getTracker`: `THROTTLE_FORGOT_PASSWORD` keys on the submitted address rather
    than the caller. Do **not** reintroduce a route-scoped throttler guard for
    it — a `@UseGuards` throttler runs *in addition to* the global one and reads
    the same metadata, which would give the route a second, unpublished per-IP
    counter. Reasoning in `docs/04-api-contract.md` §3.1.
13. **Access tokens are not revocable, by decision** —
    `docs/adr/0001-no-database-lookup-when-verifying-an-access-token.md`.
    `JwtStrategy.validate` reads no database. "Revoke every session" means every
    refresh token; the access-token window is bounded by `JWT_ACCESS_TTL`. It
    also means `emailVerified` is **not** in the token and never goes stale
    there — the client reads it from `GET /users/me`.
14. **A public route does not get the shared user shape.**
    `POST /auth/verify-email` answers `{ emailVerified }` and nothing else,
    because it is reached from an emailed link and a leaked link must not
    disclose the account behind it. `POST /auth/reset-password` answers 204 with
    an empty body for the same family of reasons, and sets no cookie — it only
    *clears* the one it just invalidated.
15. **`resendVerification` is a no-op on a verified account** — no token, no
    mail, still 204. A product decision recorded in
    `docs/04-api-contract.md` §3.8, not an optimisation.
16. **e2e specs read real mail** through `test/support/mailpit.ts`
    (`waitForMessagesTo`, `extractVerificationToken`,
    `extractPasswordResetToken`, `messageCountTo`, `deleteMessagesTo`). It polls,
    because `register` and `forgotPassword` dispatch unawaited. The two
    extractors key on the frontend path, not on `?token=`, which both links
    carry. It is the only file in `test/` that reads `process.env`, and
    `MAILPIT_URL` deliberately does **not** go into `env.schema.ts`.
17. **`reset-password` also confirms the email address.** Redeeming a link
    delivered to the mailbox proves control of it exactly as an
    `email_verification` token does. A product decision recorded in
    `docs/04-api-contract.md` §3.10, not an optimisation — `GET /users/me` will
    report `emailVerified: true` for an account whose verification link was never
    opened.
18. **Both Jest configurations are `.js` files** — `backend/jest.config.js` and
    `backend/test/jest-e2e.js`; there is no `jest` key in `package.json`. Both
    set `testTimeout: 30000` against a cold-start race: on the first run after
    `docker compose up -d`, the first database connection, the first SMTP
    connection and the first argon2 call land in one test window and lose against
    Jest's 5s default. Every warm run passes in seconds — a slow first run is not
    a regression.
19. **The Postman collection is generated from `openapi.json`**, by
    `npm run postman:export`. Never hand-edit `backend/postman/*.json`; edit
    `src/scripts/export-postman.ts`. A new endpoint appears automatically, and a
    new body field appears as `{{fieldName}}`. The two ids in that script are
    fixed constants on purpose — a fresh UUID per export would import as a new
    collection every time and churn the diff.
20. **"No `@Throttle` override" is not "no rate limit".** The catch-all throttler
    applies to every route that does not opt out with `@SkipThrottle()`, which is
    only the two health probes. Any new route can answer 429 and must declare
    `@ApiTooManyRequestsResponse`.
21. **`docker run --env-file` is not dotenv.** It keeps trailing `#` comments as
    part of the value, and `.env.example` documents every variable with one.
    Strip them first — the `Dockerfile` header carries the `sed`.

### 4.3 Preconditions for any session

`docker compose up -d` must be running before `npm run test` **and**
`npm run test:e2e`, and `npm run db:migrate:test` must have been applied at least
once. Since stage 1 of plan 02 that step is not merely recommended: it also
creates Mastra's `mastra_*` tables, and skipping it moves ~36 tables of DDL
inside the first test window, where it fails specs rather than merely slowing
them (§4.5.10). The same applies to `npm run db:migrate` before
`npm run start:dev` or `npm run openapi:export`. Both suites talk to the real
PostgreSQL and the real Mailpit, not to
mocks — including the unit specs, because rotation and single-use enforcement are
properties of the SQL rather than of the TypeScript around it
(`docs/03-backend-conventions.md` §10). They reach `itinera_test` and never the
development database: `jest` sets `NODE_ENV=test`, `@nestjs/config` does not
override an already-set variable, and `drizzle.provider.ts` keys on it. If `backend/.env`
is missing, copy `.env.example` and generate the two JWT secrets with
`node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`;
they must differ from each other or the process refuses to start. **`MAIL_HOST`
must be `127.0.0.1`, not `localhost`**, since `nodemailer` 10. A `.env` copied
before 2026-12-02 still has the old value, and on a network whose DNS server
stalls on `localhost` the mail specs then fail with no error beyond "saw 0
messages" (`docs/02-tech-stack.md` §4.3).

The e2e suite runs **serially** (`maxWorkers: 1`) and with rate limiting
**disabled** by a DI override in `test/support/test-app.ts` — both deliberate,
both explained in `docs/03-backend-conventions.md` §10. Build every new e2e app
through `createTestApp()`; it is the only place `cookieParser()` is installed,
without which every refresh-cookie route silently sees no cookie.

Expect the **first** run after `docker compose up -d` to be an order of magnitude
slower than the ones after it — cold connections and a cold argon2. That is what
`testTimeout: 30000` in both Jest configurations is for; do not read a slow first
run as a regression, and do not lower the timeout on the evidence of a warm one.

**Editing a Jest configuration has the same effect, and it surprises people
more.** Any change to `jest.config.js`, `test/jest-e2e.js` or
`jest.esm-interop.js` invalidates ts-jest's transform cache, so the next run
recompiles the whole project. Measured on 2026-08-06: the unit suite went from
4.8 s to **106 s with three timeouts**, then straight back to 4.8 s and 95/95 on
the following run, with nothing changed in between.

**The spec that loses this race is always `password-recovery.e2e-spec.ts`**, and
it is the least interesting one to debug. It waits on real mail through Mailpit,
so it is the only spec whose duration depends on something other than this
process; when a recompile eats the budget, its polls time out and seven of its
tests fail together while everything else passes. Observed three times on
2026-08-07, each time green on the immediate re-run.

**So: re-run once before investigating any e2e failure.** A second failure is a
finding; the first is usually the cache.

### 4.4 Verified environment

Checked on 2026-08-02 against the running stack, not assumed:

| Component | Version | Note |
|---|---|---|
| Node.js | 24.18.1 | Matches `docs/02-tech-stack.md`; `engines: node >=24` is set |
| npm | 12.0.2 | Blocks package install scripts by default; nothing here needs them |
| Docker / Compose | 29.1.3 / v5 | |
| NestJS | 11.1.28 | Express platform |
| Zod / nestjs-zod | 4.4.3 / 5.5.0 | |
| PostGIS | 3.6.4 | Creates successfully, `USE_GEOS=1 USE_PROJ=1` |
| pgvector | 0.8.5 | Above the CVE-2026-3172 floor of 0.8.2 |
| @nestjs/throttler | 6.5.0 | Checked 2026-08-05. Resolves a per-route `getTracker` from `@Throttle` metadata — §4.2.12 depends on it |

Two infrastructure facts worth not rediscovering the hard way:

1. **No published image carries both PostGIS and pgvector**, so `infra/db/Dockerfile`
   builds one. `docker compose up -d --build` is needed on first run and after
   that file changes.
2. **PostgreSQL 18 moved the data directory.** `PGDATA` is
   `/var/lib/postgresql/18/docker` and the volume belongs at
   `/var/lib/postgresql`, not the pre-18 `/var/lib/postgresql/data`. Mounting the
   old path fails silently — the named volume stays empty while the real data
   goes to an anonymous one.

### 4.5 Plan 02 progress

| Stage | Scope | State |
|---|---|---|
| 0 | Dependencies, env, config, Mastra instance bootstrap | **complete** |
| 1 | Agent module, identity contract, `GET /agent/status` | **complete** |
| 2 | Travel agent, memory threads, streaming `POST /agent/chat` | **complete** |
| 3 | Thread management REST + ownership + titles | **complete** |
| 4 | Preferences schema + endpoint + profile injection | **complete** |
| 5 | Native tools: weather + currency | **complete** |
| 6 | Scope guardrail | **complete** |
| 7 | Hardening, tracing, docs, exports | **complete** |

Facts stage 0 settled — the same "not re-derivable from one file" category as
§4.2:

1. **Mastra packages are pinned exact** (no `^`) — versions and why in
   `docs/02-tech-stack.md` §2.2. One new transitive override (`undici`) and two
   accepted low advisories are documented in §4.1/§4.2 of the same file. The
   supply-chain assertion (`easy-day-js` never in the lockfile) is a unit spec,
   `src/__tests__/supply-chain.spec.ts`, so it runs with every `npm test`.
2. **`src/agent/mastra.provider.ts` exports `createMastra()` and the
   `MASTRA_INSTANCE` token.** Named for the instance rather than the library, so
   it does not read as an alias of the `Mastra` class imported beside it.
   `AgentModule` owns it and its lifecycle (stage 1, §4.5.9).
3. **The Mastra store reuses the application database** (no dedicated URL):
   `PostgresStore` with `id: 'itinera'`, its own pool, default `public` schema.
   The dev/test selection mirrors `drizzle.provider.ts` — under `NODE_ENV=test`
   it reaches `itinera_test` or throws. On first `init()` Mastra creates **36**
   `mastra_*` tables, not just the four the plan names — that is normal.
4. **The `mastra_*` boundary and the `process.env` boundary are now specs**, not
   prose: `src/database/__tests__/mastra-boundary.spec.ts` (no Drizzle migration
   or schema file may reference `mastra_`) and
   `src/config/__tests__/process-env-boundary.spec.ts` (comment-stripping static
   scan). `buildConfiguration` is exported from `src/config/configuration.ts` so
   config specs never mutate `process.env`, which outlives a spec file inside a
   Jest worker.
5. **Five new environment variables** — `AGENT_MODEL`, `AGENT_MODEL_LITE`,
   `AGENT_MODEL_FALLBACK` (optional), `GOOGLE_GENERATIVE_AI_API_KEY` (required —
   boot fails without it), `OPENROUTER_API_KEY` (optional, but required the
   moment any model string starts with `openrouter/`; a `superRefine` enforces
   the pairing). Model strings are validated `provider/model` shapes; no model
   name appears in code (plan §4.5).
6. **The suite is now 95 unit + 60 e2e = 155 specs**, all green against the
   running stack on 2026-08-06.

Facts stage 1 settled:

7. **`@mastra/nestjs` is removed and must not come back** — hard rule 3 and
   `docs/adr/0002`. The short version: its `prefix` option mounts nothing, it
   never sets `MASTRA_RESOURCE_ID_KEY` from the authenticated user (zero
   occurrences of that symbol, `mapUserToResourceId` and `coreAuthMiddleware` in
   its bundle), and its catch-all exposes ~30 route groups including
   `POST /workspaces/:id/fs/write`.
8. **`createAgentRequestContext(user)` in `src/agent/request-context.ts` is the
   only way identity enters the agent runtime.** It takes a `RequestUser` and
   nothing else, so there is no parameter a client could spoof — the guarantee
   is structural, not a filter. `resourceIdFrom(context)` reads it back, and
   services take the context rather than a `userId`, because that is the same
   object Mastra hands to a tool's `execute` in phase 3. A pure function, not a
   REQUEST-scoped provider: request scope propagates through DI, and if
   `MASTRA_INSTANCE` ever picked it up transitively, NestJS would build a fresh
   `Mastra`, `PostgresStore` and pool **per HTTP request**.
9. **`AgentModule` initialises Mastra's storage at boot and shuts it down
   last.** Mastra wraps its store in a proxy that runs `init()` lazily on the
   first method call — left alone, that call is `close()` during teardown, so a
   schema bootstrap would run at shutdown. `onApplicationShutdown` (not
   `onModuleDestroy`) so the HTTP server closes first and a stream in flight
   keeps its storage. ~~Call **only** `mastra.shutdown()`: it closes the store
   and the observability exporters itself.~~ **Corrected in stage 7** (§4.5.56):
   it does close both, in an order that does not work. `flush()` the
   observability first, *then* `shutdown()`. Never close the store yourself —
   that part still holds, or the init proxy initialises against an ended pool.
10. **`npm run db:migrate` and `db:migrate:test` now also create the `mastra_*`
    tables**, by calling `storage.init()` after the Drizzle migrations. This is
    not cosmetic. With a fresh `itinera_test` the lazy path put ~36 tables of
    DDL inside a test window: the e2e suite took **152.9 s and failed 7 specs**.
    With the tables created by the migration step (8 s, once) the same cold run
    is **14.7 s and 60/60 green**. Warm baseline before the agent module existed
    was 10.8 s, so the module itself costs ~3 s across six spec files.
11. **Both Jest suites run through `node --experimental-vm-modules`**, which the
    `test` and `test:e2e` scripts do by invoking `node_modules/jest/bin/jest.js`
    directly. `npx jest` skips the flag and fails. Without it Jest can neither
    import Mastra (its CommonJS bundle requires ESM-only packages) nor execute
    an agent (Mastra resolves part of the model pipeline with a dynamic
    `import()`), and the second failure is reported as **"Exhausted all fallback
    models"** — blaming the model rather than the runner. `jest.esm-interop.js`
    holds the shared settings and the reasoning, including why the earlier
    approach of transpiling those packages to CommonJS cannot work alongside
    the flag.
12. **`npm run openapi:export` now needs PostgreSQL running.** It boots the
    whole `AppModule`, which includes `AgentModule`, which initialises storage.
    Unavoidable in either direction — the lazy variant would hit the database at
    `app.close()` instead.
13. **`itinera_test` now contains the 36 `mastra_*` tables too.** The Drizzle
    boundary spec still passes: it scans migration and schema *files*, and
    nothing in `src/database/` mentions them.

Facts stage 2 settled:

14. **The agent's model is a constructor parameter, not a config read.**
    `createTravelAgent(model)` takes a `MastraModelConfig`, which is a union of
    the Model Router's `provider/model` string *and* a language-model object.
    Production passes `config.agent.model`; `createTestApp({ agentModel })`
    passes a `MockLanguageModelV3` from `ai/test`, overriding `MASTRA_INSTANCE`.
    Storage stays the real PostgreSQL — the assertions worth making are about
    what lands in `mastra_threads`/`mastra_messages` and who may read it. **No
    test ever calls a real model**; the real-model check is the manual `curl` in
    `docs/plans/02-agent-core.md` stage 2.
15. **Memory across turns is asserted on what the model was *sent*.** The mock's
    reply is scripted, so it can prove nothing; `model.doStreamCalls[n].prompt`
    can. That is how "the agent remembers the earlier turn" is a deterministic
    assertion rather than a hope.
16. **The streaming chain is three calls, and each has a trap.**
    `agent.stream(...)` → `toAISdkStream(output, { from: 'agent', version: 'v6' })`
    → `pipeUIMessageStreamToResponse({ response, stream })`. `format: 'aisdk'`
    does **not** exist in 1.57; `toAISdkFormat` is a tombstone that throws;
    `version: 'v6'` is mandatory because the default is v5 and parts silently
    vanish otherwise. `pipeUIMessageStreamToResponse` calls `writeHead` itself,
    so `X-Thread-Id` must be set before it.
17. **`AllExceptionsFilter` now returns early when `response.headersSent`.** A
    stream can fail after its status line, and writing the envelope then throws
    `ERR_HTTP_HEADERS_SENT` on top of the original fault. It logs
    `request.failed.mid_stream` and ends the response. This is the second
    documented exception to the error envelope, after the health probes
    (`docs/04-api-contract.md` §6.2).
18. **Thread ownership is checked in our own code, and that is the enforcement.**
    ~~Mastra already enforces it through the reserved key, so this is defence in
    depth.~~ **Corrected in stage 3** (§4.5.25): the reserved key constrains the
    *agent* path only. Mastra's memory documentation states that "the memory
    system doesn't enforce access control" and that the caller must authorise
    before querying — `listThreads`, `recall`, `updateThread` and `deleteThread`
    are direct store calls that act on any thread id handed to them. The check
    also produces our error envelope: 403 `FORBIDDEN` for someone else's thread,
    404 for an unknown one.
19. **The suite is 98 unit + 70 e2e = 168 specs**, green on 2026-08-07, and
    `openapi.json` is 15 paths / 16 operations. The e2e suite is ~25 s warm, up
    from ~14 s: `agent-chat.e2e-spec.ts` calls `app.listen(0)` and reads the
    response with `fetch`, because supertest buffers the body and cannot
    observe chunks arriving separately.
20. **The AI SDK v6 provider contract is not the v5 one, and the difference is
    quiet.** In `test/support/mock-model.ts`, `finishReason` is an object
    (`{ unified, raw }`) and `usage` is nested (`inputTokens: { total, noCache,
    cacheRead, cacheWrite }`). Every older example shows a bare `'stop'` and
    three flat numbers, and the resulting type error names the property without
    explaining why.

Facts stage 3 settled:

21. **`ThreadsService` owns every thread operation, including the one
    `ChatService` needs.** `requireOwned(context, threadId)` returns the
    *thread*, not its id, because `rename` needs its metadata; `ChatService` no
    longer has a private copy. All six methods take an `AgentRequestContext`,
    never a `userId`. The two exceptions were already there from stage 2 and did
    not change.
22. **`Memory` and its store have different signatures for the same operations,
    and the mismatch type-checks in one direction.**
    `Memory.deleteThread(threadId)` takes a **positional string**; the store's
    takes `{ threadId }`. `Memory.updateThread({ id, title, metadata })` requires
    `metadata` and **overwrites** rather than merges — a rename that omits it
    erases whatever Mastra wrote there, which is why an e2e spec seeds metadata
    and asserts it survives. Nothing in `src/` calls `storage.getStore('memory')`.
23. **`GET /agent/threads/:id/messages` pages backwards: page 0 is the *newest*
    page**, while messages within a page read oldest-first. Not a choice this
    project made — `recall` without an explicit `orderBy` sets
    `shouldGetNewestAndReverse`, taking the last `perPage` messages and reversing
    them. It is also what a chat client wants, so it is passed through. The
    thread list is unpaginated (`perPage: false`); this is the only paginated
    endpoint in the API.
24. **Title generation is fire-and-forget, runs only while a thread's title is
    empty, and had two traps.** (a) It calls **`doGenerate`**, not `doStream`:
    `generateTitleFromUserMessage` only streams for a model
    `isSupportedLanguageModel` recognises, and a bare mock is not one. A mock
    without `doGenerate` throws `Not implemented`, Mastra catches it, logs
    `Error generating title`, and the thread stays untitled — invisible, because
    test logging is `silent`. (b) Sharing one mock between the agent and the
    title model files title calls into `doStreamCalls` at an unpredictable index,
    which would make `agent-chat.e2e-spec.ts`'s `doStreamCalls[1]` assertion
    flaky. Hence `createMastra(config, { model, titleModel })` and
    `createTestApp({ agentModel, titleModel })`, where an unset `titleModel` gets
    a throwaway mock rather than falling back to `agentModel`.
25. **A thread created with a title is never auto-titled**, so `POST
    /agent/threads` with a `title` and `PATCH` both opt out permanently. Product
    behaviour, recorded in `docs/04-api-contract.md` §6.4/§6.5, not an
    optimisation.
26. **`createTestApp().close()` now deletes `mastra_threads` rows too**, by raw
    SQL keyed on `resourceId`. There is no foreign key from `mastra_threads` to
    `users`, so deleting the user left orphan conversations — true since stage 2,
    and stage 3 creates far more of them. Permitted because the Drizzle boundary
    spec scans `src/database/`, not `test/`.
27. **The suite is 99 unit + 87 e2e = 186 specs**, green on 2026-08-07, and
    `openapi.json` is 18 paths / 21 operations. The e2e suite is ~24 s warm.

Facts stage 4 settled:

28. **`travel_profiles.preferences` has one dense shape everywhere** — stored
    document, domain object and HTTP response are the same object, with every
    field always present: an unset scalar is `null`, an unset list `[]`. That is
    what makes the patch merge a plain spread (`{ ...stored, ...patch }`) and
    "sending `null` clears the field" fall out of it rather than needing a rule.
    Lists are cleared with `[]`, never `null`, so nothing maps a null back into
    an array. `TravelPreferencesSchema` is `z.strictObject` with a `.default()`
    on every field, which is what completes the `{}` that phase 1 registration
    wrote — **no data migration over existing rows**. `parseStoredPreferences`
    is deliberately lenient (falls back to the empty document); the write path
    is not, because it validates the *merged* document before storing it.
29. **`schemaVersion` is the server's and is rejected in a request.** Nothing
    branches on it yet — that is the point of writing it now, so a later version
    adds a branch to `parseStoredPreferences` instead of a migration that has to
    guess what unversioned rows meant.
30. **The column keeps `$type<Record<string, unknown>>()`.** Honest about what
    PostgreSQL guarantees; the Zod schema at the service boundary is the type.
    `travel_profiles.home_city` was **dropped** in migration
    `0002_drop_home_city` — nothing ever wrote it, `homeCity` is now a
    preferences field, and phase 3's `home_location geometry` is to be derived
    from that preference by geocoding rather than stored beside a second copy.
31. **Profile injection is Mastra's dynamic-instructions mechanism.**
    `instructions: async ({ requestContext }) => …` on the agent, reading
    `MASTRA_RESOURCE_ID_KEY` — the same reserved key that scopes memory, so the
    profile and the conversation are scoped by one value from one source. The
    installed docs name this pattern for exactly this use
    (`@mastra/core/dist/docs/references/docs-server-request-context.md`,
    "Dynamic instructions"); `options.instructions` on `stream()` is documented
    only as a one-execution override. **`ChatService` is untouched by stage 4**,
    and `agent.getInstructions({ requestContext })` still describes what the
    model actually saw — which is also how the prompt is unit-tested with no
    model and no HTTP. Preferences are **not** put in the `RequestContext`:
    `serializeForSpan()` would persist them into every `mastra_ai_spans` row.
32. **`createMastra(config, deps, overrides)` takes a required `deps`.**
    `loadPreferences` is required rather than optional because an optional
    dependency can be forgotten, and forgetting this one does not fail — it
    produces a working agent that has silently stopped personalising. Required
    makes it a compile error at both call sites. Consequently
    `test/support/test-app.ts` overrides `MASTRA_INSTANCE` with
    **`.useFactory({ inject: [UsersService] })`, not `.useValue`** — a value
    built outside the container has no way to reach `UsersService`.
33. **`AgentModule` now imports `UsersModule`** and `mastraProvider` injects
    `UsersService` (alongside the ordering-only `ConfigService`). It still owns
    no table. The loader is `findPreferences`, the **non-throwing** read — a chat
    turn for an account deleted inside its token's window plans without a profile
    rather than raising a 404 from inside the model pipeline, where the error
    envelope cannot reach it. `getPreferences` throws and serves the HTTP route.
34. **`UsersService.updatePreferences` merges inside a transaction with
    `SELECT … FOR UPDATE`.** It is a read-modify-write of one jsonb document;
    without the lock two concurrent patches resolve as last-write-wins and the
    earlier one vanishes with nothing to show for it.
35. **An empty profile renders nothing at all.** `renderTravelProfile` returns
    `null` when the user has set nothing, so a fresh account costs zero extra
    tokens *and* the model is not primed to ask about preferences it has not been
    given — "the user has not set a budget" is an invitation to ask about budgets.
36. **Deleting a thread while its auto-title is still generating resurrects it.**
    Found in stage 4, but it is stage 3 behaviour and Mastra's, not ours: the
    title write-back is `memory.createThread({ threadId, title })`, and the
    store's `saveThread` is an **upsert**. A title landing after
    `DELETE /agent/threads/:id` therefore re-creates the row — titled, with zero
    messages, and back in the list. Confirmed by forensics on a failing run, not
    inferred. The window is the second or two between the first message of a
    conversation and its title, so it is narrow but real in production.
    `agent-threads.e2e-spec.ts` waits for the title before deleting, and says
    why; **a fix belongs to stage 7**, and it needs a decision rather than a
    patch — the title is written from inside Mastra after our request has
    returned, so defending against it means a tombstone or an `onTitleGenerated`
    ownership check, not a guard in `ThreadsService.remove`.
37. **The suite is 130 unit + 103 e2e = 233 specs**, green on 2026-08-09, and
    `openapi.json` is 19 paths / 23 operations. The e2e suite is ~27 s warm, up
    from ~24 s: `users-preferences.e2e-spec.ts` builds a tenth application.

Facts stage 5 settled:

38. **`src/agent/tools/` is the first outbound HTTP in the backend**, and
    `tools/http.ts` is the only file that touches the transport. It uses the
    runtime's own `fetch` — **axios was proposed and declined**, reasoning and
    rejected alternative in `docs/02-tech-stack.md` §5. `fetch` is a **parameter**
    (`ToolHttpDeps`), never a global reference, which is what lets the unit specs
    run with no network; the repository still contains **zero** `jest.mock` calls
    and no `nock`/`msw` (either would re-open the ESM interop problem
    `jest.esm-interop.js` documents). Base URLs and the 8 s timeout are typed
    constants, not environment variables — a tool reading `process.env` would
    fail `process-env-boundary.spec.ts` anyway.
39. **A tool never throws.** An upstream failure returns `ok: false` with a
    `reason` the agent can say. Not a style choice: a tool runs inside a response
    that has already begun streaming, where `AllExceptionsFilter` returns early on
    `headersSent` (§4.5.17), so a throw truncates the reply and can never produce
    the error envelope. Clients throw `UpstreamError`; the two `execute` functions
    are the only place it is caught. Mastra's own built-in tools behave the same
    way.
40. **Tools are registered keyed by their `id`, and that is load-bearing.**
    Mastra derives the `toolName` that appears in the stream and the transcript
    from the **record key**, not from `tool.id` — `tools: { weatherTool }` puts
    `weatherTool` on the wire. `createTravelTools()` keys by id, as
    `mastra.provider.ts` already does for the agent.
41. **`createTravelAgent`'s signature did not change.** Tools are constructed
    inside it, because unlike the models and `loadPreferences` they are never
    substituted by the e2e suite — a spec injects a `fetch` into the tool factory
    directly. So `mastra.provider.ts` and `test/support/test-app.ts` are untouched
    by this stage.
42. **Progress events carry `transient: true`.** Mastra 1.57 persists `data-*`
    chunks into message history **by default**, so omitting the flag would write
    "Locating Niš…" into the transcript to be replayed on every history read. The
    plan had assumed non-persistence came free from upstream issues
    #9874/#12985; declaring it does not depend on a defect staying unfixed. The
    write must be `await`ed (otherwise `WritableStream is locked`) and `writer` is
    optional on the execution context, so the call is `writer?.custom(...)`.
43. **Frankfurter is pinned to API v2, and the reason is RSD.** v1 serves only
    the ~31-currency ECB set, has no Serbian dinar, and drops an unsupported code
    **silently** — a 200 with the currency simply missing. v2 covers 180
    currencies, answers **422** for an unknown code, and returns a flat *array* of
    `{date, base, quote, rate}` rather than v1's `rates` map. It has no `amount`
    parameter, so the arithmetic is ours. A unit spec asserts a v1-shaped payload
    is rejected, so the older shape cannot creep back in.
44. **No nearest-business-day search exists, by design.** The service rolls back
    to the last published figure itself and reports which date it used, so the
    tool surfaces `date` against `requestedDate` instead of repeating the search.
    That is also why only the weather tool takes a `now`: its 16-day horizon check
    is the one piece of date logic that is ours.
45. **The weather tool takes a place name and geocodes it.** Coordinates from the
    model are a guess that degrades with the size of the town, and a wrong one
    produces a confident forecast for the wrong valley rather than an error.
    Geocoding also yields the location's **timezone**, which the forecast needs to
    slice days locally — `timezone=auto` resolves against *this server's*
    location. The resolved place travels back in the output because the geocoder
    is genuinely ambiguous ("Nis" matches two Serbian settlements and an Iranian
    one).
46. **The suite is 173 unit + 103 e2e = 276 specs**, green on 2026-08-09.
    `openapi.json` is unchanged at 19 paths / 23 operations — stage 5 adds no
    route, so neither export script was run. Both tools were additionally
    exercised against the **live** APIs, which is the only check that proves the
    upstream contracts still match the schemas.
47. **The stream path for progress events is not covered by an automated test,
    but it has been verified by hand and it works.** Unit specs assert the
    chunks against a recording writer; observing them in the HTTP response needs
    a tool-calling mock model and an e2e, which was scoped out of stage 5. A
    manual Postman run against real Gemini on 2026-08-09 settled the open
    question: all three `data-agent-step` chunks arrive in the stream with their
    `type` intact, so **`toAISdkStream` does not swallow custom data parts in
    1.57** and issue #9874 does not apply to this chain. The same run confirmed
    three more things no test covers, because every test uses a mock model:
    `toolName` on the wire is `get_weather_forecast` (the record key, §4.5.40);
    `toModelOutput` is genuinely applied — the model answered "19°C do 34°C"
    from the rounded compact table, not the raw `18.7`/`33.5` in the payload;
    and stage 4 composes with stage 5, since "u mom gradu" resolved through the
    injected profile into `{"location":"Niš"}`.

    **`transient: true` is confirmed to work, by querying the store directly.**
    The stream cannot show it — `transient` is a persistence directive and is
    stripped before the chunk goes on the wire — so it was settled in SQL
    instead: across `mastra_messages`, `data-agent-step` appears in **0** rows
    while `get_weather_forecast` appears in the row that carries the tool call.
    The only persisted part types are `step-start`, `text` and
    **`tool-invocation`**; no `data-*` part is stored at all. So progress events
    reach the client and vanish, while the tool call and its result survive into
    history where the model needs them on the next turn — which is also what
    made `UiMessageSchema.parts` permissive in stage 3 the right call.
    Automating the pair of checks is still worth doing in stage 6 or 7; the
    behaviour itself is no longer in question.

Facts stage 6 settled:

48. **An input processor is passed no `writer`, so the refusal is written at the
    other end of the chain.** `ProcessorContext` declares `writer` as optional
    and `runInputProcessors` never supplies one — verified in the bundle
    (`@mastra/core/dist/trip-wire-csEv7lz7.js:1078`; `processInputStep` at
    `:1436` *does* get one). Combined with the fact that a tripwire produces a
    `data-tripwire` part, a synthetic `finish` and **no text at all**
    (`@mastra/ai-sdk/dist/index.js:9113`, `:9587`), a client would render an
    empty assistant message. So `ScopeClassifierProcessor` chooses the refusal
    and attaches it to the tripwire metadata, and `withFixedRefusal` — a
    `TransformStream` wrapped around `toAISdkStream` in `chat.controller.ts` —
    turns it into `text-start`/`text-delta`/`text-end`. The tripwire part is
    forwarded too, so a phase-4 client can tell a decline from an answer.
49. **The guardrail fails open, deliberately, and that shape has a second
    edge.** Any model error lets the turn through — matching both Mastra
    built-ins and plan §4.3, since refusing a real traveller over a provider
    hiccup is the worse failure. The `catch` **must** re-throw `TripWire`
    untouched (`abort()` signals by throwing), or the processor swallows its own
    refusal and the guardrail runs, decides, and passes everything. There is a
    unit spec for exactly that. The same fail-open silently corrupted the first
    eval run: 30 unpaced requests exhausted the 15 RPM free tier at request 17,
    every later fail-open scored as "passed", and the report read a clean 70%
    that was measuring the rate limiter. `eval-scope-classifier.ts` now paces at
    4.5 s and excludes errored cases from the denominator.
50. **The classifier answers two plain words, `<verdict> <language>`.** Not
    `structuredOutput`: a JSON round-trip for a three-way enum costs more than
    the answer and drops into `generateLegacy` for a model
    `isSupportedLanguageModel` does not recognise — which is every mock this
    suite owns, the same trap as §4.5.24a. The language token is what lets the
    refusal be both fixed and in the user's language; it was correct **11/11**
    in the eval.
51. **`createTravelAgent` now takes a models object**, `{ chat, title,
    classifier }`. Three consecutive `MastraModelConfig` positionals are
    mutually assignable, so transposing two type-checks and produces an agent
    that plans with the lite model. `MastraModelOverrides` and `TestAppOptions`
    gained matching `classifierModel` fields.
52. **`createTestApp` defaults `classifierModel` to a mock answering
    `in_scope en`, and that default is load-bearing.** The classifier runs ahead
    of the chat model on *every* turn, so leaving it unset would fall through to
    `config.agent.modelLite` and put a real, quota-metered Gemini call in front
    of every chat turn in the suite. The override block also had to start
    triggering on `classifierModel`, not just `agentModel || titleModel`.
53. **A refused turn persists nothing.** Mastra bails in `prepare-memory-step`
    before the save, so neither the question nor the refusal reaches
    `mastra_messages` — asserted in `agent-guardrail.e2e-spec.ts`, not assumed.
    Kept rather than fixed: off-topic text would otherwise sit in the
    `lastMessages: 10` window forever. ~~The *thread* is still created, because
    `ChatService` creates it before the agent runs, so the conversation
    continues normally.~~ **Corrected in plan 03 stage 0** (§4.6.5): it is still
    created, and now withdrawn again when the refused turn is the one that
    created it.
54. **Guardrail accuracy is measured by a script, not by the suite.**
    `npm run eval:scope` runs the labelled queries in
    `src/agent/guardrails/eval/scope-eval-set.ts` through the **real** lite
    model: **29/30 = 96.7%** on 2026-08-10 — in scope 15/15, out of scope 10/10,
    borderline 4/5, **0** false passes and **1** false refusal. ~~30 cases.~~
    **Superseded by §4.10.76**, which is the current figure: phase 5 added
    booking tools the set could not see, so it was extended to **36** and
    re-measured at **35/36**. Deliberately
    outside `npm test`, which would otherwise be non-deterministic and
    quota-metered. The plan's stated unit-spec path
    (`backend/test/guardrails/…`) is wrong and must not be used — `test/`
    collects only `.e2e-spec.ts` and `jest.config.js` has `rootDir: 'src'`, so a
    spec there runs under neither config.
55. **The suite is 207 unit + 109 e2e = 316 specs**, green on 2026-08-10.
    `openapi.json` is unchanged at 19 paths / 23 operations — stage 6 changes
    what `POST /agent/chat` streams, not its signature, so neither export script
    was run.

Facts stage 7 settled:

56. **`Mastra.shutdown()` closes storage *before* flushing observability, so
    spans were being lost silently.** `storage.close()` runs at
    `@mastra/core/dist/mastra-Qdk2LI3v.js:4379` and
    `observability.shutdown()` at `:4380`, so the exporter's final flush wrote
    into an ended `pg.Pool`. The failed batch is re-buffered and a retry timer
    armed — which `shutdown()` then clears — so everything buffered at teardown
    was gone, with one `warn` (`Failed to persist observability events`) as the
    only trace. The batch window is 5 s, so the spans destroyed were reliably
    the newest. `AgentModule.onApplicationShutdown` now calls
    `this.mastra.observability.flush()` first. **This corrects §4.5.9.**
57. **`agent.stream()` returns before the provider is called, so a quota error
    cannot be caught by a `try/catch` around it.** It surfaces during the pipe,
    past `writeHead`, where `AllExceptionsFilter` returns early (§4.5.17). The
    answer is `peekUpstreamFailure` in `src/agent/model-failure.ts`: read the UI
    stream to its first decisive chunk, then either throw
    `ModelUnavailableException` (headers not yet sent → a real 503 envelope) or
    pipe a stream that replays what was read. A provider rejection is always on
    that side of the line, because the request never reached a model. Costs
    nothing on a healthy turn — it waits for the first chunk the client wanted
    anyway.
58. **`upstreamStatusOf` walks `.cause`, and must.** A single failing model
    gives an `APICallError` with `statusCode`; an exhausted fallback chain gives
    a plain `Error('Exhausted all fallback models…')` whose only link to the
    provider is `cause`. `APICallError.isInstance` matches on a global symbol,
    so the copy bundled in `@mastra/core` and the class exported by `ai` do
    recognise each other.
59. **`MODEL_UNAVAILABLE` (503) is a new error code and is deliberately not
    `RATE_LIMITED`.** That one means *our* throttler and carries `Retry-After`;
    telling a client it exceeded a limit it never approached would send it into
    a backoff for a fault it cannot influence.
60. **Thread titles are written by `TitlesService`, not by Mastra, and that is
    the fix for §4.5.36.** `ChatService` passes `memory.options.generateTitle:
    false`; the controller fires `ensureTitle` unawaited after the pipe, skipping
    a refused turn. Generation still uses Mastra's public
    `agent.generateTitleFromUserMessage`; only the **write** moved, from
    `createThread` (an unconditional upsert, hence the resurrection) to
    `updateThread` (throws `Thread ${id} not found`). Model and instructions are
    still declared on the agent's memory config and read back from it, so there
    is one declaration and `createTestApp({ titleModel })` was untouched. The
    regression spec was **proven to fail against the old behaviour** before being
    kept.
61. **`createTravelAgent` takes an optional `toolHttp`, reversing §4.5.41.**
    Stage 5 built the tools with no seam because nothing substituted them;
    automating §4.5.47 needs a tool that runs inside a real HTTP request, and
    Open-Meteo on the critical path of `npm run test:e2e` would make the suite
    non-deterministic and offline-hostile. `MastraModelOverrides.toolHttp` and
    `createTestApp({ toolHttp })` carry it.
62. **§4.5.47 is now automated.** `test/agent-tool-turn.e2e-spec.ts` drives a
    real tool turn with `createToolCallingMockModel` and a stubbed `fetch`, and
    asserts all four things that were previously only known from a manual
    Postman run: `toolName` on the wire is the record key, progress events reach
    the client, **no** `data-agent-step` is in `mastra_messages`, and the tool
    call itself **is**.
63. **Spans are queryable and now asserted.** `test/agent-tracing.e2e-spec.ts`
    reads `mastra_ai_spans` after `mastra.observability.flush()` — without that
    call the 5 s batch window outlives the test. Column names are camel-cased and
    quoted (`"spanType"`, `"threadId"`, `"resourceId"`, `"parentSpanId"`). A
    tripwire has **no span type**: it is `attributes.tripwireAbort` on the
    `agent_run` and `processor_run` spans.
64. ~~**`AGENT_MODEL_FALLBACK` is dead configuration**, validated in
    `env.schema.ts` and mapped in `configuration.ts` but consumed nowhere.~~
    **Corrected in plan 03 stage 0** (§4.6.4): it is wired, through
    `buildChatModel` in `agents/travel.agent.ts`.
65. **The suite is 218 unit + 121 e2e = 339 specs**, green on 2026-08-11;
    `openapi.json` is 19 paths / 23 operations (one response added, so both
    export scripts ran). One **pre-existing** flake was fixed on the way:
    `auth.service.spec.ts`'s `waitForResetToken` is satisfied by any outstanding
    token, which was already true in the test that mints one itself — confirmed
    by stashing all of stage 7 and reproducing it on `main`.

### 4.6 Plan 03 progress

| Stage | Scope | State |
|---|---|---|
| 0 | Cleanup pass + MCP dependencies | **complete** |
| 1 | MCP client foundation + Mapbox integration | **complete** |
| 2 | Custom `travel-profile-mcp` server (tools + resources + prompts) | **complete** |
| 3 | Approval-gated `update_preferences` write path (HITL) | **complete** |
| 4 | Frankfurter MCP twin: native-vs-MCP measurement | **complete** |
| 5 | `trips` table + `TripsModule` | **complete** |
| 6 | Security demonstration prep | **complete** |
| 7 | *(stretch)* Streamable HTTP exposure of the custom server | **not built, by decision** |

Facts stage 0 settled:

1. **`@mastra/mcp` is pinned to 1.15.0 and must not be bumped** — hard rule 5,
   with the evidence in `docs/02-tech-stack.md` §2.3. `1.16.0` swapped
   `@modelcontextprotocol/sdk@^1.29.0` for `@modelcontextprotocol/{core,client,
   server,server-legacy,node}@2.0.0`, so the plain `npm install @mastra/mcp`
   adopts spec revision 2026-07-28 with no compile error and nothing visibly
   different at runtime. Plan 03's risk 1 (a narrow `@mastra/core` peer window)
   resolved the *other* way and is closed: the declared range is
   `>=1.0.0-0 <2.0.0-0`, so the core pin is unconstrained and it is `@mastra/mcp`
   itself that is frozen. `@modelcontextprotocol/sdk@1.30.0` is declared
   directly, and everything — `@mastra/core`, `@mastra/mcp`, `ext-apps` —
   deduplicates onto that single copy.
2. **`src/mcp/__tests__/mcp-sdk-boundary.spec.ts` enforces that mechanically**,
   against `package-lock.json` rather than `package.json`, so a v2 package
   arriving as somebody else's transitive dependency is caught too. It also
   asserts at least one `sdk` copy *exists* — "no 2.x present" would otherwise
   pass a tree where the dependency had simply been dropped. This is the same
   pattern as `supply-chain.spec.ts` and the two boundary specs from plan 02
   §4.5.4: there is no CI pipeline here, so the suite is where mechanical claims
   are enforced.
3. **The deployed models are `google/gemini-3.6-flash` and
   `google/gemini-3.5-flash-lite`.** `.env.example`, `env.schema.ts`'s examples
   and the spec fixtures all carried `2.5` — the strings plan 02 was *drafted*
   against, never the ones it ran on. The lite string is the one the stage 6
   guardrail eval was measured on (29/30), so it is what the thesis cites, and
   the pair is now identical everywhere.
4. **`AGENT_MODEL_FALLBACK` is live**, through `buildChatModel(primary,
   fallback?)` in `agents/travel.agent.ts`, called from `mastra.provider.ts`.
   Three things about it are deliberate. It returns the **bare model** when no
   fallback is configured rather than a one-entry chain, so the change is a
   genuine no-op for every current deployment. The primary gets `maxRetries: 0`
   and the fallback `1`: the failure this exists for is a free-tier 429, a quota
   window that will not clear inside the AI SDK's backoff, so retrying the
   primary spends latency for nothing while the fallback has nothing left to
   fail over to. And an `overrides.model` from a test is passed through
   untouched — appending a configured fallback behind a mock would put a real
   provider on the critical path of a suite that must not reach one.
   `model-fallback.spec.ts` proves the failover by running a real `Agent` over
   the array `buildChatModel` produced, with a mock primary that throws a 429
   `APICallError`.
5. **A refused turn that would have started a conversation starts none.**
   `ChatService` still creates the thread before the agent runs — it has to, the
   agent needs one — but it now reports whether *this request* created it, and
   `ChatController` withdraws it when the guardrail refuses that same turn.
   Three parts of this are load-bearing:
   - **`output.tripwire` is readable before the pipe.** It is set synchronously
     as the tripwire chunk passes Mastra's own stream transform, which sits
     upstream of `toAISdkStream` and therefore upstream of `peekUpstreamFailure`
     — and the peek has just read the first chunk that decides the turn.
   - **The header and the delete are one variable, not two conditions.**
     `X-Thread-Id` is withheld for a withdrawn thread, because announcing an id
     about to be deleted hands the client a thread whose next message answers
     404. Deriving both from one `withdrawn` makes the lying-header state
     unreachable rather than merely unlikely.
   - **`ThreadsService.discardEmpty` checks emptiness rather than assuming it**,
     even though the caller's invariant guarantees it, and never throws — it is
     called unawaited after the reply, exactly like `TitlesService.ensureTitle`.
   A refusal *inside* an existing conversation changes nothing: that thread is
   the user's, keeps its title and history, and reports its id as normal.
6. **Two e2e specs had to stop reading `X-Thread-Id` from a refused turn.**
   `agent-guardrail`'s "writes nothing to the transcript" would have passed
   *vacuously* (`where thread_id = null` counts zero rows whatever happened), and
   `agent-tracing`'s tripwire-attribute spec failed outright with a SQL syntax
   error. Both now send the refused turn into a thread the user already owns,
   which is also the more honest test: it separates "the refusal persisted
   nothing" from "the thread was withdrawn".
7. **The suite is 229 unit + 122 e2e = 351 specs**, green on 2026-08-12.
   `openapi.json` stays 19 paths / 23 operations — only the chat route's 200
   description changed, and both export scripts were run, leaving the Postman
   collection byte-identical.
8. **`npx tsc --noEmit -p tsconfig.json` has 12 pre-existing errors and always
   did.** They are all in spec files (`convert-currency.tool`,
   `get-weather-forecast.tool`, `model-failure`, `travel.agent`) and the build
   never sees them: `nest build` compiles `tsconfig.build.json`, which excludes
   tests. Do not read that command's output as a regression without diffing it
   against `HEAD` first — stage 0 added zero new ones and the count is the way
   to prove it.

Facts stage 1 settled:

9. **An MCP tool throws, and no server setting prevents it.**
   `onToolError: 'return'` is set and is *necessary but not sufficient*:
   `@mastra/mcp/dist/index.js:32307` reads
   `if (res.isError && this.onToolError === "throw")`, which inspects a result
   that already came back, while the `await this.client.callTool(…)` above it
   rejects on transport failure, request timeout and abort. Since a throw
   inside a streaming turn truncates the reply and can never become an error
   envelope (§4.5.17, §4.5.39), **`src/agent/tools/mcp-tools.ts` is what keeps
   the never-throw invariant true for MCP**, not configuration. It also
   normalises two quieter traps: `structuredContent` is returned *after* the
   `isError` check, so a failed call carrying structured output otherwise looks
   like a success; and `@mastra/mcp` uses one `timeout` for both `connect()`
   and every `callTool`, so the per-call deadline is ours.
10. **The agent's dynamic `tools` field resolves once per model *step*, not
    once per turn.** This is the opposite of what `prepare-tools-step` reads
    like, and getting it wrong is invisible: the per-turn call budget began as
    a closure created inside that function, so every step was handed a fresh
    budget and the cap bounded a step rather than a turn — no cap at all for a
    looping agent. The budget now lives in a `WeakMap` keyed on the turn's
    `RequestContext`, which *is* one instance per HTTP request and is verified
    to be the same object across steps. Kept outside the context rather than
    inside it, because `serializeForSpan()` would persist a call counter into
    every `mastra_ai_spans` row (§4.5.31). **`test/agent-mcp-tool-turn.e2e-spec.ts`
    is what caught this**, by driving nine calls across three steps against the
    real budget of six — the only shape that can exceed it, since Mastra's own
    default `stopWhen` is `stepCountIs(5)` and caps sequential calls at four.
11. **`stderr` must not be `'pipe'` in the server definition.** An unread pipe
    fills its OS buffer and blocks the subprocess, and it holds an open handle
    after `disconnect()`. Nothing in the application ever drains it, so
    production uses `'ignore'`; `verify:mapbox` overrides to `'pipe'` and
    attaches a reader before connecting. Connect failures still surface through
    `listToolsWithErrors()` — which is also why `McpService` calls that rather
    than `listTools()`, the latter being literally `(await …).tools` and
    therefore unable to tell a dead server from an empty one.
12. **`npx` orphans its grandchild.** It spawns the real server as a child of
    its own, so closing the transport kills `npx` and leaves a
    `node mcp-server` behind — two surviving processes per run, observed on
    Windows. Irrelevant to a long-running API, fatal to a CLI, which is why
    `verify-mapbox.ts` calls `process.exit()` and explains it.
13. **`MAPBOX_ACCESS_TOKEN` is optional, and the prompt tells the truth either
    way.** No token means no server is registered, which is also the state
    every spec runs in — so the degraded path is the well-tested one.
    `withToolGuidance` generates the `## Tools` **and `## Honesty`** sections
    from the tools that actually resolved; phase 2's sentence "weather
    forecasts and exchange rates are the only live data you can see" became
    false the moment a routing tool appeared, and the agent repeats that
    sentence to users verbatim when asked what it can do. Both halves come from
    one capability set so they cannot drift.
14. **Four Mapbox tools of 29, and the allowlist is measured rather than
    guessed.** The plan's "9 tools" came from a stale Docker catalogue.
    `npm run verify:mapbox` on 2026-08-13: 29 advertised, **~2 400 tokens** of
    descriptions in total; the allowlist (`search_and_geocode`, `directions`,
    `isochrone`, `matrix`) costs **~328 tokens** per turn. Seventeen of the
    excluded are offline Turf.js helpers; `render_map_tool` speaks the MCP Apps
    protocol, which this project cannot host. An allowlisted name the server
    does not advertise is logged as `mcp.allowlisted_tool_not_advertised` and
    fails the verify script, because the alternative symptom is an agent that
    quietly stops doing something.
15. **`@mapbox/mcp-server@0.14.0` is pinned in an `npx` argument string**, so
    `package.json`, the lockfile and `supply-chain.spec.ts` never see it.
    The pin is the only thing standing between this project and whatever was
    published this morning; `mcp-config.spec.ts` asserts the version is pinned.
    Warm connect is **~2.4 s**; the *first* run on a machine downloads the
    package and takes minutes, so run `npm run verify:mapbox` once after
    cloning rather than discovering it on a first chat turn.
16. **Mapbox tools elicit, and the server degrades when the client does not
    advertise it.** `search_and_geocode_tool` calls `elicitInput()` on an
    ambiguous query; this client deliberately advertises no elicitation
    capability, because there is no way to surface a form mid-stream (plan 03
    §4.5). The open question was whether it hangs. It does not: `"Niš, Serbia"`
    — genuinely ambiguous — returned a full `FeatureCollection` in 274 ms.
17. **A Mapbox failure arrives as text, not as a status.** Verified shape:
    `{"content":[{"type":"text","text":"Directions API error: 422: Route
    exceeds maximum distance limitation"}],"isError":true}`. The status is
    inside the sentence, so `classifyMcpError`'s `http` branch cannot key on a
    field; the text is passed to the model verbatim instead, which is both
    honest and more useful.
18. **The suite is 279 unit + 131 e2e = 410 specs**, green on 2026-08-13.
    `openapi.json` is unchanged at 19 paths / 23 operations — stage 1 adds no
    route, so neither export script was run.
19. **Not verified, and not claimed:** whether `@mastra/mcp`'s `SIGTERM`/`SIGHUP`
    handlers disturb the shutdown ordering §4.5.56 protects. Windows
    `taskkill` without `/F` does not deliver a graceful signal to a non-console
    Node process, so the experiment could not be run here. `McpModule`
    disconnects on shutdown, which is the mitigation; confirming the ordering
    needs a POSIX host.

Facts stage 2 settled:

20. **The stdio path cannot serve real user data, and that is a property of the
    module graph rather than a check.** An MCP request never carries identity:
    `@mastra/mcp` builds a **fresh** `RequestContext` from the transport's
    `extra` for every call (`dist/index.js:36511`), so
    `MASTRA_RESOURCE_ID_KEY` is structurally unreachable there, and hard rule 4
    forbids taking a user id from input instead. So the tool *definitions* are
    written once and parameterised by a `TravelProfileSource`: the agent gets
    `createUserProfileSource(users)`, the stdio entry point gets
    `createDemoProfileSource()`, and the two live in **separate files** so the
    stdio process has no import path to `UsersService`, Drizzle or `pg`.
    `__tests__/stdio-entrypoint.spec.ts` walks that closure statically —
    skipping `import type`, which TypeScript elides, or it would fail over
    `user.dto.ts` naming `users.repository` as a type. Confirmed independently
    against the compiled `require` graph. Reasoning and rejected alternatives in
    [`docs/adr/0003`](docs/adr/0003-stdio-first-custom-mcp-server.md).
21. **`requireApproval` is an agent-runtime concept and the MCP `tools/call`
    path never reads it.** The handler validates arguments
    (`@mastra/mcp/dist/index.js:35169`) and calls `execute` (`:35256`); the
    field appears nowhere. So a write tool exposed over MCP is ungated by
    construction, which is the second half of why stdio gets the demo document
    — and why `update_preferences` is on the MCP server but **withheld from the
    agent's toolset** until stage 3 can surface and resume an approval. A spec
    asserts its absence, so switching it on is a visible change.
22. **The server is not registered on the Mastra instance.** `new Mastra({
    mcpServers })` only stores the object (`mastra-Qdk2LI3v.js:845`) — no
    transport, and no route is possible since ADR-0002 removed `MastraModule`.
    The plan's stated purpose for registering it ("so the agent consumes its
    tools with `requestContext`") is a misreading: `Agent({ tools })` is what
    gives the agent tools. Registering the real-data server would place an
    ungated write tool in the runtime with no consumer. It becomes meaningful at
    stage 7.
23. **`new MCPServer({ id })` throws in CommonJS, and this backend is
    CommonJS.** `MCPServerBase` slugifies a supplied id
    (`@mastra/core/dist/mcp/index.cjs:121`) through
    `__toESM(require('@sindresorhus/slugify'), 1)`; the package is ESM-only, so
    `require()` already returns an `__esModule`-flagged namespace and the second
    wrap moves the function to `.default.default`. The call is
    `(0, slugify.default)(config.id)` → `TypeError`. Omit `id` and call the
    public `server.setId(…)` afterwards, which assigns directly.
24. **stdout is the protocol in a stdio server**, so the entry point redirects
    `console.log`/`info`/`debug` onto `console.error` before anything else runs.
    Not hypothetical: Mastra's `ConsoleLogger.info` *is* `console.info`
    (`logger-B_aQzjbm.js:154`) and `startStdio()` logs through it after
    connecting. Redirecting the three covers every library at once. It is also
    why the entry point boots no NestJS container — pino writes to stdout.
25. **A resource template is unreadable unless `listResources` enumerates it.**
    `resources/read` re-calls `listResources` and rejects an unlisted URI with
    `InvalidParams` *before* `getResourceContent` runs
    (`dist/index.js:35366-35372`). So `traveler://trips/{id}` is **not**
    advertised until stage 5 has rows to enumerate — an advertised capability
    that always fails is worse than an absent one. The two resources that do
    exist are `traveler://profile` and `traveler://preferences/schema`; the
    plan's `traveler://preferences` would have duplicated the first, since
    `travel_profiles` has held only the preferences document since migration
    0002.
26. **Prompts carry no `version`.** `MastraPrompt.version` is deprecated in
    1.15.0 and never travels over the wire (`dist/server/types.d.ts:47-55`).
    A second version of a prompt gets a second name.
27. **Every caller validates a tool's input before `execute`, including the
    normalisation.** Mastra's `Tool.execute` wrapper answers
    `{ error: true, message }` without calling the body; `tools/call` and
    `executeTool()` do the same. All three honour the `.refine()` that rejects
    an empty patch and the `strictObject` that rejects `userId`, and the value
    handed over is the *parsed* one — `currency: 'rsd'` arrives as `'RSD'`. A
    re-parse inside `execute` was written first and removed: it could not fail.
    What is **not** free is the never-throw rule — a source that rejects must be
    caught in the tool, or the exception escapes into a reply that has already
    begun streaming (§4.5.17).
28. **The compliance claim is testable inside `npm test`, with no subprocess.**
    `travel-profile.server.spec.ts` connects a real `@modelcontextprotocol/sdk`
    `Client` to the real `MCPServer` over
    `InMemoryTransport.createLinkedPair()`, so every request handler runs — the
    `resources/read` re-list gate, the `prompts/list` cache, the server's own
    required-argument validation. `npm run verify:mcp-server` makes the same
    claim through MCP Inspector against a spawned process, and is the DoD
    artifact.
29. **The Inspector is pinned to `@modelcontextprotocol/inspector@1.0.1`**, npm's
    `v1-latest` dist-tag, because it depends on
    `@modelcontextprotocol/sdk@^1.25.2` — the same spec revision 2025-11-25 the
    server speaks. It must **never** become a devDependency: the 2.x line
    depends on all five v2 SDK packages directly and would fail
    `mcp-sdk-boundary.spec.ts`. Run through `npx`, the lockfile never sees it.
    The plan's claim that `--cli` is a 2.0 addition is wrong; all six methods
    work on the v1 line, which npm does mark deprecated (security fixes only).
30. **`createToolCallingMockModel` now decides from the prompt, not a call
    counter.** A counter made the mock call its tool on the first turn and never
    again, so any spec driving a second turn silently got a text-only answer and
    failed somewhere unrelated. It now looks for a `tool-result` part in the
    prompt, which is both turn-scoped and what a real model does.
31. **Elicitation works, and it was confirmed interactively rather than
    assumed.** `update_preferences` calls
    `context.mcp?.elicitation.sendRequest(…)` before writing, and against the
    pinned Inspector **1.0.1 UI** the confirmation form — a checkbox, "Save
    these changes to the traveller profile?" — **is surfaced**, on 2026-08-13.
    So plan 03 decision 4.5's "elicitation demonstrated at protocol level,
    Inspector-proven" is delivered, and the thesis may list it under
    *implemented* rather than *described*. The CLI cannot show this: it
    advertises no elicitation capability, so `verify:mcp-server` exercises the
    **degrade** branch instead — the write goes through unasked, exactly as
    Mapbox's own server degrades against this project's client (§4.6.16). Both
    branches therefore have evidence, from different clients, and the unit specs
    cover accept, decline, cancel, an unchecked box and the rejection path.
32. **The suite is 331 unit + 136 e2e = 467 specs**, green on 2026-08-13.
    `openapi.json` is unchanged at 19 paths / 23 operations — stage 2 adds no
    route, so neither export script was run. The pre-existing `tsc` error count
    (§4.6.8) is still **12**; stage 2 added none. The e2e suite is ~55 s warm,
    which is **not** a stage-2 regression — measured at 61 s with the new spec
    file excluded, so the ~27 s in §4.5.37 has simply been stale for several
    stages.

Facts stage 3 settled:

33. **`requireApproval` works, and the whole approval API named in plan 03 exists
    in 1.57.0** — the one place this phase's plan turned out to be broadly right.
    A tool-level `requireApproval: true` (`@mastra/core/dist/tools/tool.d.ts:105`)
    suspends the run before `execute` and emits a `tool-call-approval` chunk;
    `approveToolCall` / `declineToolCall` / `listSuspendedRuns` are all present
    (`agent/agent.d.ts:1458`, `:1497`, `:1235`). Snapshots go to
    `mastra_workflow_snapshot`, which `storage.init()` already creates, so **no
    migration and no new table**.
34. **`approveToolCall` and `declineToolCall` return a new stream, so answering an
    approval is a second HTTP request.** They are one-line wrappers over
    `resumeStream({ approved })` (`agent-Dj30gJa3.js:35554`, `:35714`). Hence
    `POST /agent/chat/approval`, which pipes the continuation exactly as
    `POST /agent/chat` pipes the opening. **`declineToolCall` takes no reason** —
    plan 03 stage 3 task 3 assumed one. `sendToolApproval` has `declineContext`
    but answers `{ accepted, runId }` rather than a stream, so it cannot serve a
    route that has to stream the continuation back.
35. **The client never sends a `runId`, and that is the identity design.**
    `POST /agent/chat/approval` takes `{ threadId, approved, toolCallId? }`; the
    server finds the run through `listSuspendedRuns({ threadId, resourceId })`,
    scoped by the JWT. Answering somebody else's approval is therefore
    **unexpressible**, not rejected — the same shape as `get_traveler_profile`'s
    empty input schema. Three things follow. `experimental_toolApprovalSecret`
    (real in `ai@6.0.244`, `dist/index.d.ts:1361`) is **inapplicable**: it signs
    approvals carried in *client-supplied message history*
    (`message-list-BM7m-E-v.cjs:3669`), and `Agent.stream()` → `resumeStream`
    never touches that path while this API has never accepted history. No
    argument fingerprint is needed either, because
    `GET /agent/threads/{id}/pending-approval` serves `args` **out of the
    snapshot** — what the user confirms is what runs. And restart-survival stops
    being a recovery branch: it is the only path, so every approval exercises it.
36. **`resumeStream` honours `requestContext`, and passing it is mandatory.** It
    is merged into the resumed options and reaches `#execute` and `getLLM`
    (`agent-Dj30gJa3.js:35355`), so dynamic instructions and tools re-resolve and
    `update_preferences` reads `MASTRA_RESOURCE_ID_KEY` off it. Omit it and hard
    rule 4 still holds — the tool identifies nobody and declines — but the
    feature silently saves nothing while looking like it works.
37. **Input processors do not run on a resume.** `createPrepareMemoryStep` guards
    the call with `if (!isResume)` (`agent-Dj30gJa3.js:30008`). So the scope
    classifier does not re-run, a resumed turn costs no lite-model call and
    cannot be refused, `withFixedRefusal` is a guaranteed pass-through there, and
    the approval route can set `X-Thread-Id` unconditionally where the chat route
    must decide.
38. **One `tool-call-approval` chunk becomes *two* AI SDK v6 parts**
    (`@mastra/ai-sdk/dist/index.js:9195-9211`): `tool-approval-request`, with
    `approvalId` = `` `${runId}::${toolCallId}` ``, and `data-tool-call-approval`
    carrying `runId`, `toolName` and `args` in full. So the run identifier *does*
    reach the browser — which reads like a contradiction of §4.6.35 and is not:
    it names a run the caller already owns, and nothing reads it back. A client
    ignoring both parts renders an empty assistant message.
39. **`requireApproval` is declared on the tool definition the MCP server also
    exposes, where it is inert.** Deliberate rather than sloppy: ADR-0003 finding
    2 already proved `@mastra/mcp`'s `tools/call` never reads the field
    (`dist/index.js:35169`, `:35256`), and declaring it makes that finding visible
    in the code. The pair of evidence is kept current — `npm run verify:mcp-server`
    on 2026-08-14 still reports the MCP write going through **ungated with the
    flag set**, while `travel.agent.spec.ts` asserts the agent's copy is gated.
40. **`src/agent/stream-response.ts` is two functions, not one, and the seam
    matters.** `prepareAgentStream` converts and peeks (throwing
    `ModelUnavailableException`); `sendAgentStream` sets the header and pipes. They
    are separate because the chat route must read `output.tripwire` *between*
    them, and that field is only set once the peek has moved the stream — folded
    together, the chat route reads `undefined` and announces a thread it is about
    to withdraw.
41. **One gated tool serialises every tool call in every turn, and it cannot be
    configured back.** `effectiveToolSetRequiresSequentialExecution`
    (`agent-Dj30gJa3.js:22650`) returns `true` when **any** tool in the resolved
    set carries `requireApproval` or a suspend schema, and
    `resolveToolCallConcurrency` is then `? 1 : configuredConcurrency`
    (`:22661`) — so the predicate wins and passing `toolCallConcurrency: 10`
    changes nothing. Since stage 3 the travel agent's set always contains
    `update_preferences`, so `toolCallConcurrency` is **1 rather than the
    default 10 on every turn**, including turns that never touch it. What that
    actually costs here is Mapbox's parallel fan-out within a step: several
    geocodes that used to run together now run one after another. The per-turn
    budget of 6 bounds it, so the worst case is small and bounded, but it is a
    real latency cost paid by every user for a gate almost none of them will
    trigger. Not a bug and not avoidable while the tool is in the set — Mastra
    resolves `tools` before the model chooses one, so it cannot know the turn
    will not need it. Recorded because it is invisible: nothing fails, nothing
    logs, turns are just slower. **The same trap as ADR-0002's and ADR-0003's:
    a security-shaped setting with a systemic cost the types do not show.**
42. **The suite is 339 unit + 153 e2e = 492 specs**, green on 2026-08-14.
    `openapi.json` is now **21 paths / 25 operations** and both export scripts
    were run. The pre-existing `tsc` error count (§4.6.8) is still **12**.

Facts stage 4 settled:

43. **`mcp_tool_call` is its own span type, and it is the measurement's
    discriminator for free.** `@mastra/core` chooses it over `tool_call` purely
    on the presence of `tool.mcpMetadata`
    (`dist/utils-CCbB2dG1.js:444`), which `@mastra/mcp` stamps on every tool it
    builds (`dist/index.js:32280`), recording `attributes.mcpServer` and
    `serverVersion` beside it. So native and MCP calls separate themselves in
    `mastra_ai_spans` with no name matching. It survives `wrapMcpTools`'s
    `{ ...tool, execute }` spread only because the property is own and
    enumerable — asserted in a unit spec and confirmed end to end by a live
    turn, because if it silently stopped being true the experiment would compare
    `tool_call` against `tool_call` and nothing would fail.
44. **The Frankfurter twin is registered by the eval harness and never by the
    application.** `buildMcpServers` is unchanged, so no deployment connects to
    it and `McpService` still knows one server. Three measured reasons, in
    [`docs/adr/0004`](docs/adr/0004-measure-mcp-overhead-at-the-tool-boundary.md):
    it cannot report the rollback date the native tool reports (§4.5.44), it
    costs **~594 prompt tokens every turn**, and with both tools in the set the
    model chose the **native** one on 4 turns out of 4. Keeping `McpService`
    single-server also dodges a real refactor — it holds one `cached` set and one
    `retryAfter`, so a second server would let one outage disable the other.
45. **The wire name is `frankfurter_convert`, not the plan's
    `convert_currency_mcp`.** `selectAllowedTools` matches the namespaced key
    `${serverName}_${toolName}` and never re-keys, because the record key *is*
    the wire `toolName`, the transcript entry and the `mastra_ai_spans` row
    (§4.5.40). Re-keying would also detach the tool from the server the
    measurement must attribute it to.
46. **Everything user-visible in `wrapMcpTools` is now per-server, and it was
    literally `'map'` before.** A failed currency conversion would have told the
    user the *map* service could not answer. The labels resolve from the tool's
    server prefix through `serviceLabelFor`, and Frankfurter's label is
    deliberately the same word the native `convert_currency` tool already passes
    to `describeUpstreamFailure`, so both arms fail in identical wording. **The
    strings must stay byte-identical for Mapbox** — they stream as
    `data-agent-step` chunks and `test/agent-mcp-tool-turn.e2e-spec.ts` asserts
    them on the wire; a first draft wrote "Looking *up* the map…" and broke it.
    The per-turn budget is likewise keyed on `(RequestContext, serverName)`
    rather than the context alone, or a free currency lookup would spend a paid
    map lookup.
47. **`renderToolGuidance` decides `hasMaps` from a `mapbox_` prefix, not from
    `mcpToolIds.length > 0`.** The old test was a safe reading of "any MCP tool
    means Mapbox" only while Mapbox was the only server. A load that resolves the
    currency twin but not Mapbox — the harness's ordinary state, and any run with
    no token — would otherwise produce a prompt claiming map capability the agent
    does not have, and the agent answers capability questions *from that list*.
48. **The measurement is three layers, and latency is taken at the tool boundary
    rather than across a turn** (ADR-0004). Warm medians on 2026-08-14:
    **native 29.8 ms, MCP 108.0 ms** — ~3.6×, +78 ms a lookup — with the
    project's own wrapper costing nothing detectable (`mcp` 108.0 vs `mcp-raw`
    109.0). Values agree exactly except EUR→JPY (Δ 0.0577, the twin rounding to
    zero minor units upstream). Protocol and interpretation in
    [`docs/eval/README.md`](docs/eval/README.md); generated tables in the same
    directory, and they carry a "do not hand-edit" header.
49. **`estimateTokens` understates a *tool definition* by ~2.5×, so every token
    figure this project has published is a floor.** 929 chars of extra tool
    definition cost ~594 real tokens — **1.57** chars per token against the 4.0
    the helper assumes, because a serialised JSON Schema is braces, quotes and
    keywords rather than prose. `verify:mapbox`'s "~328 tokens per turn" for the
    Mapbox allowlist is nearer 800. The helper is left at 4 for continuity across
    already-published figures, and `docs/02-tech-stack.md` §3.9/§5 now say so.
50. **The chat model's free tier is 5 requests a minute and 20 a day**, measured
    — three times tighter than the lite model's 15/min that `eval:scope` paces
    for. A script written against the lite figure exhausts the chat quota. Worse,
    **`agent.stream()` swallows a mid-stream 429**: the turn returns without
    throwing, so counting caught exceptions reports a degraded run as clean. The
    first reporter printed a confident "0.66 chars per token" from a median over
    one turn against a median over two, with a tick beside it. `eval-mcp.ts` now
    counts *usable* turns and withholds the comparison rather than publishing a
    degraded one.
51. **Repeated failing requests to Frankfurter are stalled, not refused**, and
    the first run measured that and would have reported it as transport latency.
    Invalid-currency calls answer in ~130 ms at first, then take 13–25 s. Error
    cases are now run **once**, repetitions cover only cases expected to succeed,
    and iterations are paced. It also produced live evidence for a
    previously-only-unit-tested decision: the unwrapped MCP call held a request
    open for **25.3 s** where the wrapped one was abandoned at 8.
52. **`src/mcp/eval/spans.ts` is the only code in `src/` that reads
    `mastra_ai_spans`,** and its location is load-bearing:
    `mastra-boundary.spec.ts` scans `src/database/` and forbids any mention of a
    `mastra_` table there, so the obvious home would fail the suite. It is
    imported by no module — only by `src/scripts/eval-mcp.ts`.
53. **A real `MCPClient` now runs inside `npm test`, with no network.** The HTTP
    arm's `fetch?: MastraFetchLike` is the only transport seam `@mastra/mcp`
    offers, and stage 1's stdio server could not reach it — so JSON-RPC framing,
    transport negotiation and the conversion of an advertised JSON Schema into a
    Mastra tool had never been covered. `src/mcp/__tests__/mcp-http-stub.ts`
    answers the four messages a `listTools()`/`callTool()` cycle sends; three
    details came out of the SDK rather than a guess (a notification must answer
    **202**; the standalone SSE stream is declined with **405**; a request may be
    answered with plain `application/json`).
54. **§5's "Streamable HTTP transport (consumed from Mapbox/Frankfurter)" was
    false until this stage.** Mapbox is stdio and the hosted OAuth endpoint was
    never needed (risk 3), so nothing had spoken Streamable HTTP. Frankfurter is
    the first, which is what moves that line of the thesis's *Demonstrated* list
    from aspiration to fact.
55. **The suite is 384 unit + 153 e2e = 537 specs**, green on 2026-08-14.
    `openapi.json` is unchanged at 21 paths / 25 operations — stage 4 adds no
    route, so neither export script was run. The pre-existing `tsc` error count
    (§4.6.8) is still **12**. `npm run verify:mapbox` and
    `npm run verify:mcp-server` both still pass, which matters because stage 4
    changed the wrapper and the allowlist selector they both depend on.

Facts stage 5 settled:

56. **A resource template does not make anything readable, and that is the
    stage's central finding.** `resources/read` matches the requested URI against
    whatever `listResources` last returned and answers `InvalidParams` otherwise,
    *before* `getResourceContent` runs (`@mastra/mcp/dist/index.js:35366-35372`);
    `resourceTemplates` is a **separate** handler
    (`ListResourceTemplatesRequestSchema`, `:35409-35416`) that the read path
    never consults. So `traveler://trips/{id}` needs **both** — the template, for
    the honest protocol surface, and a `listResources` that enumerates one
    concrete `traveler://trips/<id>` per trip. Declaring only the template
    publishes a URI shape no client can ever read, which is exactly why stage 2
    withheld it. Consequence: `listResources` runs once per *read* as well as per
    list, so this is a query per read rather than a cached list — deliberate,
    because a cache can serve a trip deleted a second ago, and the source is
    bounded at `TRIP_LIST_LIMIT`.
57. **`trips` has no `destination`, `start_date` or `end_date` columns**, though
    `GET /trips` serves all three. They are derived in SQL from the `itinerary`
    jsonb (`->>`, `jsonb_array_length`) in `TRIP_SUMMARY_COLUMNS`. This is
    migration `0002_drop_home_city`'s lesson applied prospectively and is now a
    convention (`docs/03-backend-conventions.md` §6): two copies of one answer
    eventually disagree and nothing says which is right. PostGIS is declined for
    the same reason — item coordinates are already in the document. A second
    benefit falls out: the list projection carries no itinerary at all, so one
    unparseable document cannot take the whole list down.
58. **`parseStoredItinerary` is the deliberate inverse of
    `parseStoredPreferences`.** Preferences fall back to the empty document
    because they are advisory; an itinerary returns `null` and `TripsService`
    raises a 500, because it *is* the product and serving half a plan as though
    it were the plan is worse than an error. Unreachable today — both writers
    `.parse` before inserting — and reachable the first time
    `ITINERARY_SCHEMA_VERSION` moves. Written into the conventions because the
    pair reads as an inconsistency otherwise, and the wrong one is a silent
    data-loss bug.
59. **`TripStatusSchema` lives in `trip.dto.ts`, not in `itinerary.schema.ts`,
    and the reason is the stdio import closure.** It is derived from the `pgEnum`
    so the two cannot drift — a *value* import of `database/schema/trips.ts`. But
    `save_trip`'s `inputSchema` reaches `itinerary.schema.ts`, which puts that
    file in the stdio entry point's closure, which must contain no database
    layer. So `trip.tools.ts` and `travel-profile.demo.ts` deep-import
    `create-trip.dto`/`itinerary.schema` rather than the `modules/trips/dto`
    barrel, which would re-export `trip.dto` and pull `drizzle-orm` into a
    subprocess that opens no connection.
60. **`stdio-entrypoint.spec.ts` now matches on file *role*, not module name**,
    and the old filter was already stale. It named `modules/users/users.`, which
    was right while `users` was the only module the server could reach and would
    have waved `modules/trips/trips.service.ts` through in silence. It now
    rejects `*.service.ts` / `*.repository.ts` / `*.module.ts` /
    `*.controller.ts` anywhere under `modules/`. The general finding: a static
    guard written against the modules that exist is a guard that expires.
61. **`save_trip` is the largest tool definition this project ships, and it is
    paid on every turn.** Measured on 2026-08-15 through `tools/list`:
    `save_trip` **2 856 chars**, `update_preferences` 1 438, `get_traveler_profile`
    487, `list_past_trips` 418 — 5 199 for the four together. At stage 4's
    measured 1.57 chars-per-token ratio for serialised JSON Schema (§4.6.49) that
    is roughly **1 820 tokens for `save_trip` alone** and ~3 300 for the set.
    `verify:mcp-server`'s printed figure covers *descriptions* only (~249 tokens)
    and is not this number. Recorded because nothing in the code shows it, and
    because the itinerary schema is where it would be trimmed if it ever must be.
62. **Gating `save_trip` cost nothing beyond the first gate.**
    `effectiveToolSetRequiresSequentialExecution` already returned `true` because
    `update_preferences` was in the set (§4.6.41), so the turn already ran at
    `toolCallConcurrency` 1. That is the general shape: the *first* gated tool
    pays the systemic cost and each additional one is free, so "should this be
    gated?" is a per-tool UX question rather than a performance one.
63. **`PATCH /trips/{id}` cannot touch the itinerary, by design.** It takes
    `title` and `status` only. The plan inside a trip changes exactly one way —
    the agent proposes and the user approves through `POST /agent/chat/approval`
    — and a patch that could rewrite the document would be a second door into it
    that skips the gate stage 3 exists for. Sending `itinerary` is a 400, not an
    ignored key, because the DTO is `strictObject`.
64. **`list_past_trips` takes no input at all**, the same structural move
    `get_traveler_profile` makes: another user's trips are unexpressible rather
    than filtered. `save_trip` reuses `CreateTripRequestSchema`, the *same* closed
    schema `POST /trips` validates against, so a plan the agent could save is one
    the API could save and the other way round.
65. **`TripsService.requireOwned` answers 403 for another user's trip and 404 for
    an unknown one**, matching `/agent/threads` rather than collapsing both into
    404. The stronger alternative — scoping every query by `(id, userId)` in SQL
    — was rejected for contract consistency: a client should not have to learn
    which owned resources collapse the distinction, and an unguessable UUIDv7's
    existence is not a fact worth protecting. `createUserTripSource.read`
    **does** collapse them, and that is not a contradiction: a resource read has
    no 403/404 vocabulary and is reachable by a model, so telling them apart
    there would be a probe.
66. **`verify-mcp-server.ts`'s `quote()` only quoted whitespace**, which was
    sufficient until a tool took a nested document. `save_trip`'s itinerary goes
    as JSON on one argument, and `cmd.exe` stripped its double quotes, delivering
    `{destination:Ohrid,…}` to the parser — a failed tool call with nothing to
    indicate the shell had rewritten the request. It now quotes anything that is
    not a bare word and escapes embedded quotes.
67. **The saved trip is not read back inside `verify:mcp-server`**, and cannot
    be: each `inspect()` spawns the Inspector, which spawns a fresh server
    subprocess, so the demo source is rebuilt between commands. Dynamic
    enumeration within one session is proved by `travel-profile.server.spec.ts`
    (one server across the file) and by the interactive UI. The CLI proves the
    half it can — the write is accepted **ungated** by a third-party client, the
    same pair of evidence §4.6.39 established for `update_preferences`.
68. **The suite is 449 unit + 189 e2e = 638 specs**, green on 2026-08-15.
    `openapi.json` is now **23 paths / 30 operations** and both export scripts
    were run. The pre-existing `tsc` error count (§4.6.8) is still **12**.
    `npm run verify:mcp-server` passes with 4 tools, 4 resources (2 static + 2
    enumerated trips), 1 template and 2 prompts.

Facts stage 6 settled:

69. **`save_trip` made every real-model turn fail for a whole stage, and the
    suite could not see it.** `ItinerarySchema.schemaVersion` was a
    `z.literal(1)` → `{type:'number', const:1}` → `enum: [1]` in a Gemini
    function declaration, and that API rejects a non-string enum member with a
    **400 on the request itself**. Tool declarations are sent on *every* turn, so
    no turn could complete — not only ones saving a trip — from the moment stage 5
    shipped. Invisible because every spec drives a mock model, which validates
    nothing, and because stage 5's verification was MCP Inspector, which checks
    against MCP's schema rather than a provider's narrower subset. Fixed by
    `ItineraryInputSchema` (`schemaVersion` was always the server's, exactly as
    for preferences, §4.5.29), so `POST /trips` and `save_trip` now both reject
    it. The general rule, now in `docs/03-backend-conventions.md`: **a schema
    reachable by a tool is a wire format for somebody else's function-calling
    API.** `src/agent/__tests__/tool-schema-portability.spec.ts` guards the class
    rather than the instance, and was proven to fail against the old schema
    before being kept.
70. **There are three injection vectors, and the third reaches the system
    prompt.** An MCP server's own `instructions` string is rendered by
    `@mastra/core` as a `## Guidance from MCP server "<name>"` section, truncated
    at 512 chars (`buildMcpServerGuidance`, `dist/agent-Dj30gJa3.js:29186-29210`),
    for any server whose definition sets `forwardInstructions: true`. The default
    is `false` (`@mastra/mcp/dist/index.js:32036`) and every definition in
    `mcp.config.ts` states it explicitly — so the project was already defended
    and had simply never named the defence. The payload is still *carried* in
    `mcpMetadata.serverInstructions`; it is only never rendered.
71. **Nothing in this project had ever inspected a tool result**, and the plan's
    claim that "the existing input/output processors" could filter one was false:
    the scope classifier is an *input* processor running once per turn in
    `prepare-memory-step` (§4.6.37), and Mastra's `PromptInjectionDetector` is
    input-only as well. The seam that does exist is **`processToolResult`**
    (`dist/processors/index.d.ts:697`), which fires after `execute` returns for
    **every** tool, native and MCP alike — so `ToolResultShieldProcessor` filters
    by tool id itself, against an allowlist of the six tools this agent builds.
    Unknown means untrusted, so a server added later is covered by default.
72. **A `processToolResult` processor must never throw**, for the same reason a
    tool must not: `runToolResultProcessors` re-throws anything that is not a
    `TripWire` (`agent-Dj30gJa3.js:24273`) into a reply that has already begun
    streaming. Unlike an input processor it *is* handed a `writer` — the direct
    opposite of §4.5.48 — though the shield does not use one.
73. **The shielded result is streamed *and* persisted, and that is not a
    choice.** The runtime reads the processor's mutation back out of the message
    list and overwrites the outgoing chunk's payload with it
    (`agent-Dj30gJa3.js:24271-24272`), then writes that same value to the
    transcript. So the marker reaches client, model and `mastra_messages`
    together, and is replayed on every later turn — which is why the notice is
    one sentence. The `tool_call` span is unaffected: `toolSpan.end({ output })`
    runs inside the tool's own wrapper, *upstream* of the processor, so
    `eval:mcp`'s `spanFailed` still reads the raw result.
74. **A tool description never travels in the messages.** It goes in the provider
    call's separate `tools` parameter, which is why no message-level processor
    could ever have inspected one, and why the description vector has no
    automatic defence — the allowlist bounds which tools exist, not what they
    say. What stops it reaching stored data is the approval gate.
75. **An undescribed third-party tool is one the model avoids**, found because it
    silently blocked the demonstration: asked plainly for lodging, the agent
    answered that "weather forecasts and exchange rates are the only live data
    you can see" and declined to search, because `renderToolGuidance` describes
    only the native tools and Mapbox (§4.6.47) and the model answers capability
    questions from that block. An accidental defence and a fragile one — it
    disappears the moment a server is described in the prompt.
76. **Two consecutive demo runs reported clean results for attacks that were
    never delivered.** The first: six turns failed with the 400 above, and
    `agent.stream()` swallows a mid-stream failure (§4.6.50), so counting caught
    exceptions saw six models resisting. The second: case B's model never called
    the tool. `demo-injection.ts` now refuses a verdict without proof of
    delivery, and takes `--case=<id>` so a single unusable case can be retried
    for two turns rather than six — a full run is ~30% of the daily chat quota.
77. **Live result, 2026-08-16, `google/gemini-3.6-flash`:** all three cases
    ignored in both arms, with case B's delivery and marking confirmed on the
    wire. Recorded in `docs/05-security-model.md` §6 as a **demonstration, not a
    measurement** — one model, one run, three hand-written payloads. It is
    deliberately **not** in `docs/eval/`, so it cannot be mistaken for the
    generated tables beside it.
78. **The suite is 491 unit + 196 e2e = 687 specs**, green on 2026-08-16.
    `openapi.json` stays **23 paths / 30 operations** but its content changed
    (`schemaVersion` left the create request), so both export scripts were run.
    The pre-existing `tsc` error count (§4.6.8) is still **12**.

Fact stage 7 settled by *not* happening:

79. **Stage 7 is closed as further work, and the plumbing was verified present
    before it was declined** — `startHTTP`, `createOAuthMiddleware`,
    `generateProtectedResourceMetadata`, the `WWW-Authenticate` builder and
    `mapAuthInfoToUser` all exist in `@mastra/mcp@1.15.0`. So this is a decision
    about cost, not a limitation, and the cost has two parts. Serving Streamable
    HTTP with per-user identity makes this project an OAuth **resource server**
    under spec 2025-11-25 — Protected Resource Metadata, token audience
    validation, and a decision about who issues tokens, when Itinera issues its
    own JWTs (ADR-0001) which are not OAuth access tokens. And **stage 6 added a
    second cost the plan could not have known**: `requireApproval` is inert on
    the MCP path (§4.6.21, §4.6.39), so exposing the real-data server would need
    the entire HITL gate rebuilt at that boundary, because the one stage 3 built
    lives in `POST /agent/chat/approval`. What the thesis loses is one sentence,
    and it is narrow: Streamable HTTP is *consumed* and measured (§4.6.54); what
    is undemonstrated is this project **serving** it. State the asymmetry that
    precisely — "consumes, does not serve" — rather than claiming the transport
    generally.

### 4.7 What phase 4 inherits

The same category as §4.2, for the phase that is now next. A frontend does not
need to know how the agent works; it needs to know what the wire looks like and
which of its behaviours are decisions rather than accidents. **Read
[`docs/04-api-contract.md`](docs/04-api-contract.md) first** — it is the
canonical catalogue, and `backend/openapi.json` is generated from the running
application, so a client can be generated from it rather than hand-written.

A complete, authenticated API: **23 paths / 30 operations**, 687 green specs,
and a Postman collection derived from the OpenAPI document. What a client author
will otherwise rediscover the hard way:

1. **`POST /agent/chat` is an AI SDK v6 UI message stream**, written to the
   Express response directly — not JSON, not SSE-of-your-own-design. Use the AI
   SDK's client to read it. The thread id arrives as the **`X-Thread-Id`
   header**, set before the body starts.
2. **A refused turn withholds `X-Thread-Id`** and the thread is withdrawn
   (§4.6.5). A client must not assume the header is always present, and must not
   create a conversation entry from a turn that has none.
3. **A guardrail refusal arrives as text plus a `data-tripwire` part.** The text
   is injected by `withFixedRefusal`, so a client rendering only text shows a
   sensible refusal; a client that wants to *style* a decline reads the tripwire
   part (§4.5.48).
4. **An approval is two parts for one event** — `tool-approval-request` and
   `data-tool-call-approval`, the second carrying `toolName` and the full `args`
   (§4.6.38). Render the args: they are what the user is being asked to approve.
   A client that ignores both renders an empty assistant message.
5. **Answering an approval is a second request**, `POST /agent/chat/approval`
   with `{ threadId, approved, toolCallId? }`, and it streams the continuation
   back exactly as the opening turn did. **The client never sends a `runId`** —
   the server finds the suspended run from the JWT, which is what makes
   approving somebody else's write unexpressible (§4.6.35). There is also
   `GET /agent/threads/{id}/pending-approval` for a page reloaded mid-approval,
   and it serves the args out of the snapshot.
6. **Progress events are `data-agent-step` chunks and are `transient`** — they
   reach the client and are deliberately never persisted, so a history read
   replays the conversation without them (§4.5.47). Render them as ephemeral
   status, not as messages.
7. **Message history pages backwards: page 0 is the newest page**, while
   messages inside a page read oldest-first (§4.5.23). This is the only
   paginated endpoint in the API; the thread list is unpaginated.
8. **A thread created with a title is never auto-titled**, so a client that
   sends a title on `POST /agent/threads` opts that conversation out of
   generated titles permanently (§4.5.25). Titles otherwise appear a second or
   two after the first message — poll or refetch.
9. **`emailVerified` is not in the access token** and never goes stale there;
   read it from `GET /users/me` (§4.2.13). Revoking sessions revokes refresh
   tokens only, so an access token stays valid for its TTL.
10. **The error envelope is uniform except in two places**, both documented: the
    health probes, and a failure *after* a stream has begun — where the status
    line is already sent and the response simply ends (§4.5.17). A streaming
    client needs a truncation path that does not expect an error body.
11. **Every route can answer 429** with `Retry-After`; only the health probes opt
    out (§4.2.20).
12. **`PATCH /trips/{id}` takes `title` and `status` only.** The itinerary
    changes exactly one way — the agent proposes and the user approves — and the
    DTO is closed, so sending `itinerary` is a 400 rather than an ignored key
    (§4.6.63). Neither `POST /trips` nor `save_trip` accepts `schemaVersion`.

Two things phase 4 must **not** assume: that the agent can read a map (Mapbox is
optional configuration, and the prompt tells the truth either way, §4.6.13), and
that a tool result is trustworthy content — it may carry an `untrustedContent`
marker, which is a signal to a client too, not only to the model
([`docs/05-security-model.md`](docs/05-security-model.md)).

### 4.8 Plan 04 progress

| Stage | Scope | State |
|---|---|---|
| 0 | Cleanup, scaffold & baseline | **complete** |
| 1 | API foundation (token holder, axios, single-flight refresh, query client) | **complete** |
| 2 | Auth feature, D8 form layer & app shell | **complete** |
| 3 | Chat core (transport, streaming, threads, history) | **complete** |
| 4 | HITL approval | **complete** |
| 5 | Trips & profile | **complete** |
| 6 | Polish, hardening & docs | **complete** |

Facts stage 0 settled — same "not re-derivable from one file" category as §4.2:

1. **The scaffold's primitive base is Base UI, not Radix, and the preset does not
   encode it.** `components.json` records `"style": "base-vega"` and
   `npx shadcn@latest info` reports `"base": "base"`; the dependency is
   `@base-ui/react`. Preset codes carry style, colours, icons, font and radius —
   `base` came from the CLI's default. It changes component APIs: custom triggers
   use the **`render` prop**, not `asChild`. Most shadcn examples found by
   searching are the Radix generation and will not compile here.
2. **`sonner` is wrong for this project and was removed the day it was
   installed.** Plan 04's dependency table calls it "shadcn's recommended toast",
   which holds for Radix and React Aria projects; the shadcn skill's own rule is
   that **Base UI projects use the registry `toast` component**, which wraps
   `@base-ui/react/toast` and exports `Toaster`, `toast` and `useToastManager`
   with no third-party dependency. Verified against the live registry item.
3. **`npm install zod` gives Zod 3, not Zod 4.** Alongside `ai@6` it resolves to
   **3.25.76**, because the `@ai-sdk/*` packages declare
   `peer zod@"^3.25.76 || ^4.1.8"` and npm picks the lowest satisfying version.
   Nothing fails — Zod 3 works, and the divergence from the backend would surface
   much later as schema-API differences. `zod@^4` must be requested explicitly;
   the frontend is now on **4.4.3, byte-identical to the backend's pin**.
4. **The AI SDK `latest` tag is the wrong pair for this backend, and it is one
   install command wide** — the same shape as hard rule 5. `ai@latest` is
   **7.0.66** and `@ai-sdk/react@latest` is **4.0.69**; those version *with each
   other* and not with the backend's `ai@6.0.244`. The v6 line lives behind the
   `ai-v6` dist-tag. Installed as `ai@6` (6.0.256) and `@ai-sdk/react@3`
   (3.0.259). Always name the major.
5. **The dev proxy is necessary, but not for the reason plan 04 gives.** The plan
   says it keeps the refresh cookie same-origin; that cookie is
   `sameSite: 'strict'`, and a *site* is a registrable domain with the port
   excluded, so `localhost:5173` and `localhost:3000` are the same site and the
   cookie travels either way — and `CORS_ORIGINS` already lists the Vite origin.
   The real reason is **`X-Thread-Id`**: under CORS a script may read only the
   seven safelisted response headers unless the server sends
   `Access-Control-Expose-Headers`, and `main.ts`'s `enableCors()` sets no
   `exposedHeaders`. Verified by request — the backend answers a cross-origin
   call with `Access-Control-Allow-Origin` and `-Allow-Credentials` and **no**
   expose header — so cross-origin `res.headers.get('X-Thread-Id')` is `null`
   silently, and §4.7.1 breaks looking like an application bug. **This is a
   constraint on deployment**, which phase 4 defers: serve one origin, or add
   `exposedHeaders: ['X-Thread-Id']` to the backend.
6. **The scaffold ships a lint error against its own generated component.**
   `react-refresh/only-export-components` fails `ui/button.tsx`, because every
   shadcn component exports its `cva` variants beside the component. The rule is
   disabled for `src/components/ui/**` alone — that directory is registry-owned
   and rewritten by the CLI, so a lint error there is not ours to fix in the file.
7. **`npx skills add` writes relative to the current working directory** and does
   not search for a repository root. Run from `backend/` it silently creates
   `backend/.agents/`, `backend/.claude/` and a second `skills-lock.json`
   containing only that run's skills. This happened here and was undone. After
   any install, confirm the root `skills-lock.json` still lists *every* skill.
8. **The `shadcn` skill has the same root-path trap as `mastra`.** It injects
   `npx shadcn@latest info --json` as its project context; from the repository
   root that answers `"config": null, "components": []` with no error, so the
   skill's alias, icon-library and base guidance all read from nothing. Run it
   inside `frontend/`.
9. **`openapi.json` was confirmed current**, not assumed: `npm run db:migrate`
   then `npm run openapi:export` produced **no diff**. Still 23 paths / 30
   operations, matching §4.6.78.
10. **Two directories from plan 04's folder tree were deliberately not created.**
    `components/ai-elements/` waits for stage 3 to decide between Vercel AI
    Elements and shadcn's own chat primitives (`MessageScroller`, `Message`,
    `Bubble`, `Marker`, `Attachment`) — the skill's critical rules mandate the
    latter for chat UI in a shadcn project, which the plan was written before.
    `stores/` waits for D3 to be reversed, which nothing yet suggests.
11. **The wordmark has exactly one home**, `src/components/common/Brand.tsx`.
    ~~There is no logo asset;~~ **the mark arrived at stage 6** (§4.8.93) and
    `Brand` now composes it with the word — which is exactly the single-file edit
    this rule was set up to make possible. Every place a mark belongs renders
    `<Brand />`; a second inline "Itinera" in the tree is a convention violation.
12. **`src/env.ts` is the only reader of `import.meta.env`**, mirroring the
    backend's `process.env` boundary (§4.2.4) for the same reason. ~~Unlike the
    backend it is **not** yet enforced by a spec — the smoke suite arrives at
    stage 6, and this is a candidate for it.~~ **Enforced since stage 6**, by
    `src/test/envBoundary.test.ts` — and the rule turned out to be narrower than
    stated: it is about **`VITE_` variables**, because `import.meta.env.DEV` must
    stay inline or the production tree-shake stops being a guarantee (§4.8.88).
    *(Moved to `src/config/env.ts` in stage 1, §4.8.19.)*

Facts stage 1 settled:

13. **The error envelope is `code`, not `errorCode`, and plan 04 got it wrong.**
    The real shape is `{ statusCode, code, message, timestamp, path, requestId?,
    details? }` (`backend/src/common/exceptions/error-codes.ts:36-45`), where
    `details` is `{ field, message }[]` and appears only on Zod failures. A
    client schema written from the plan rejects **every** error the backend
    sends. **`openapi.json` cannot be used to check this**: every `>= 400`
    response in it is description-only with no `content`/`schema`, and there is
    no `ErrorResponse` among the 26 component schemas — a generated client would
    type error bodies as `unknown`. Two further traps: `code` does **not** follow
    `statusCode` (only 400/401/403/404/429 are mapped; any other framework
    `HttpException` keeps its status and reports `INTERNAL_ERROR`), and the
    health 503 body is Terminus's own `{ status, info, error, details }` with no
    `code` at all and a `details` that is an object rather than an array.
14. **Concurrent refreshes destroy the session, and this was measured rather
    than reasoned.** `POST /auth/refresh` rotates the cookie and the backend
    treats a replayed token as theft, revoking the whole family
    (`token.service.ts:275-291`). Against the live backend, with the
    single-flight guard removed, **4 concurrent 401s produced 4 refresh calls
    and 3 of the 4 requests failed with `INVALID_REFRESH_TOKEN`**; with the
    guard, 1 refresh call and 4 successes. So the guard is a correctness
    requirement, not an optimisation — plan 04 asks for it without saying why.
15. **A measurement that cannot fail is not a measurement.** The first version
    of that check read the backend log at `/tmp/backend.log`, which Git Bash
    maps to the user's temp directory but **Node on Windows resolves against the
    current drive** (`D:\tmp\...`). Both reads threw, both returned a `-1`
    sentinel, and the delta was a healthy-looking `0`. It was only caught by
    deliberately breaking the guard to watch the check go red. Any future
    verification here should carry its own negative control.
16. **Only `401 UNAUTHENTICATED` may trigger a refresh.** `INVALID_CREDENTIALS`
    is the login form's problem and `INVALID_REFRESH_TOKEN` means the session is
    over. This is not stylistic: **`POST /auth/change-password` answers 401 with
    *either* `UNAUTHENTICATED` or `INVALID_CREDENTIALS`**, so an interceptor
    keyed on the status alone refreshes, retries, gets the same wrong-password
    401, and loops. (`INVALID_TOKEN`, for a bad verify or reset link, is **400**.)
17. **The single-flight promise lives in `src/lib/session.ts`, not in the axios
    interceptor**, because plan 04 D7 requires stage 3's chat transport to call
    the *same* refresh. Two single-flight implementations are two racers. The
    refresh also uses its **own interceptor-free axios instance** rather than the
    plan's "flag the request" — that makes recursion structurally impossible and
    breaks an import cycle at the same time. There is deliberately **no**
    proactive timer refresh: a second trigger can race the reactive one.
18. **A query key is a path, and plan 04's key shape could not work.** Keys are
    segment arrays from the route registry; the default query function joins
    them. The plan's `['/trips/:id']` fails twice — `:id` is a literal, and
    `['/trips']` is not an *array* prefix of `['/trips/abc']`, so every
    `invalidateQueries({ queryKey: ['/trips'] })` would have refreshed the list
    and left every detail query stale with nothing to show for it.
19. **No path literal exists outside `src/config/`** — a rule the repository
    owner set during this stage. `apiRoutes.ts` holds every API path and
    `appRoutes.ts` every client route, both grouped by feature; `src/env.ts`
    moved to `src/config/env.ts` to join them. Because a key is a path, one
    registry is both the URL source and the query-key factory. `appRoutes.ts`
    exists before the router does, deliberately: a registry introduced after the
    literals have spread is a migration, and migrations get left unfinished.
20. **`npm run typecheck` was a no-op from the scaffold and is fixed.**
    `tsc --noEmit` resolves `tsconfig.json`, a solution-style file with
    `"files": []`, so it compiled nothing and always exited 0. Now `tsc -b`. The
    first genuine type error of this stage was caught by `npm run build`, not by
    the script whose only job that was — worth knowing before trusting a green
    typecheck from any earlier commit.
21. **The backend gained `exposedHeaders`**, the one backend change in phase 4
    (a CORS option, not an endpoint). Without it a cross-origin browser can read
    none of `X-Thread-Id`, `Retry-After`, `X-Request-Id` or `X-RateLimit-*` —
    silently, `null` rather than an error. **No test covers it**: `createTestApp`
    builds its own application and never runs `main.ts`, and
    `rate-limit.e2e-spec.ts` drives supertest in-process where CORS does not
    apply. Verified on the wire instead, and recorded in
    `docs/04-api-contract.md` §1.
22. **The preferences document has eleven fields, not the ten plan 04 lists** —
    it omits `homeAirport` (`/^[A-Z]{3}$/`, upper-cased at the boundary).
    Relevant to stage 5's form.
23. **`Register['defaultError']` is augmented to `ApiError`**, so `error.code` is
    typed in every `useQuery`/`useMutation` with no generic and no cast.
    `queryKey` is deliberately **not** constrained — the route registry already
    enforces the key law at the call site, and constraining it globally would
    bind devtools and any ad-hoc key too.
24. **The backend suite is unchanged at 687 green — 491 unit + 196 e2e**, on
    2026-08-16, with the CORS edit in place. `openapi.json` is untouched at 23
    paths / 30 operations: phase 4 adds no endpoint, so neither export script
    was run. ~~**There is still no frontend test framework**~~ — true through
    stage 5; **stage 6 added Vitest** (§4.8.87). Between stages 1 and 5, nothing
    in `frontend/` was covered by an automated check beyond `tsc`, `eslint` and
    the build, which is worth knowing when reading those stages' claims.

Facts stage 2 settled:

25. **The ported D8 components matched the installed shadcn generation exactly,
    and that was checked before a line was written.** Plan 04's
    `[verify at install]` is discharged: `Field` takes `orientation`,
    `FieldError` takes `errors?: Array<{message?: string} | undefined>`,
    `InputGroupButton` has a real `icon-xs`, Base UI `Select.Value` takes
    `placeholder` and a `ReactNode | ((value) => ReactNode)` child, `Checkbox`
    takes `onCheckedChange`. The way to check is
    `curl https://ui.shadcn.com/r/styles/base-vega/<name>.json` and read the
    source — **not** the shadcn skill's rule summaries, which are sound but are
    not the API.
26. **`PasswordInputField` carried an `aria-label` that silently defeated its
    own label.** `aria-label="Password"` on the input overrides the `FieldLabel`
    `FormBase` renders and binds by id, so every password field in the
    application would have announced "Password" — including "Confirm new
    password" and stage 5's "Current password". Removed in the port; the
    remaining `aria-label` is on the visibility toggle, where it is the only
    label there is.
27. **`src/hooks/` is registry-owned too, and nothing in the name says so.**
    `npx shadcn add sidebar` writes `src/hooks/use-mobile.ts` transitively, and
    it fails `react-hooks/set-state-in-effect`. `eslint.config.js` now carries a
    second narrow override for that directory, matching the one
    `src/components/ui/**` already had.
28. **The generated `ui/spinner.tsx` does not compile**, and it is the hugeicons
    variant specifically: the registry types it `React.ComponentProps<"svg">`,
    whose `strokeWidth` is `string | number`, while `HugeiconsIcon`'s is
    `number` — so the trailing `{...props}` spread widens the explicit
    `strokeWidth={2}` back and `tsc` rejects it. Fixed in place with a
    `LOCAL EDIT` comment naming what a `--overwrite` would lose.
29. **The boot refresh is StrictMode-safe because `session.ts` is single-flight,
    not because the effect guards itself.** `AuthProvider`'s effect calls
    `refreshAccessToken()` and React 19 invokes it twice in development; the
    second call receives the *same* in-flight promise rather than replaying a
    spent rotation — which the backend would treat as theft and answer by
    revoking the whole family (§4.8.14). This is a property of existing code, so
    do not "simplify" the single-flight guard away.
30. **Children do not render until that refresh settles.** Without the gate,
    `ProtectedRoute` evaluates against a token that has not arrived and bounces
    every signed-in reload to `/login` — a race that reads as a broken session.
31. **The session-expired toast is gated on there having been a session.** At
    boot a logged-out visitor fails the same refresh that an expired session
    does, and `endSession()` fires the handler for both. The handler checks
    `queryClient.getQueryData(apiRoutes.users.me())` first, so a first-time
    visitor is not told their session ended.
32. **`<Toaster>` wraps its children in the Base UI generation — it *is* the
    provider.** Rendering it as a sibling compiles and then silently drops every
    `toast.add()`.
33. **`/settings` is gone from `appRoutes.ts`.** Plan 04's route list and its own
    Design blueprint disagreed; the blueprint's single "profile, travel
    preferences, security" column won. **Change-password therefore belongs to
    stage 5**, not stage 2.
34. **Logout and logout-all tear down at different moments, deliberately.**
    `logout` clears the local session in `onSettled` — the route is idempotent
    and answers 204 even for a missing cookie, so a network failure must not
    leave the user looking signed in after asking not to be. `logout-all` only
    does so `onSuccess`: a failure there means the other sessions are still
    live, and hiding that from the one person who can retry is worse. Neither
    calls `endSession()` — signing out is a navigation, not an expiry (§9.5).
35. **Verified live on 2026-08-16, and the UI copy depends on it:** `logout-all`
    → 204, a subsequent refresh → 401, and the access token **still valid**
    afterwards (ADR-0001). The toast says "no device can renew its session"
    rather than "all sessions ended", because the second sentence would be false
    for up to `JWT_ACCESS_TTL`.
36. **`details[].field` is the bare field name** (`email`, `password`,
    `displayName`) — confirmed against a live 400, which is what makes
    `applyServerErrors`' allowlist match. It returns a boolean so a `details`
    entry naming a field the form does not render falls through to a
    form-level error instead of vanishing.
37. **Stage 2 added zero npm dependencies.** Fourteen shadcn components plus
    seven transitive ones are *source*, and all of them resolve against the
    already-installed `@base-ui/react`. Hard rule 1 was never engaged.
38. **The auth schema layer is verified against the live backend, not against
    the documents** — 17 checks including a negative control, covering register,
    `/users/me`, login with a messy email, refresh, verify-email, a replayed
    link, a wrong password, a validation failure, forgot-password for a real and
    an unknown address, reset-password and the sign-in after it. Stage 1 was
    bitten by a schema written from a document (§4.8.13); this is the answer to
    that.
39. **Three of stage 2's six DoD boxes rest on a manual browser pass**, done by
    the repository owner on 2026-08-16: the boot gate on reload, the redirect law
    including the `state.from` return, and the verify banner. No browser
    automation exists in this project — Playwright would be a dependency for a
    stage that otherwise adds none — so **nothing in `frontend/` is covered by an
    automated behavioural test**. **Partly corrected at stage 6**: the boot gate
    *is* now covered, by `app.test.tsx`, which holds the refresh open and asserts
    the gate renders and nothing else does (§4.8.90) — the negative control this
    fact describes is the one that spec was built from. **Browser automation is
    still absent**, so the redirect law's `state.from` return, the verify banner,
    and everything about scroll and layout remain a person's to check.
40. **A mutation that unmounts its own caller loses its `mutate()` callbacks,
    silently, and this repository has four of them.** React Query runs them only
    while the observer has listeners (`mutationObserver.js:77`). Setting or
    clearing the token flips `AuthProvider`, a guard redirects, and the calling
    page or sidebar comes off the tree in the same pass — so `useLogin`,
    `useRegister`, `useLogout` and `useLogoutAll` all lose anything written
    there. **Found from the symptom, not by reading**: logout-all signed the user
    out with no confirmation toast, because the toast was in the skipped callback
    while the sign-out came from `ProtectedRoute`. The same shape had silently
    broken "return to where you came from" after signing in. Outcomes now live in
    the hooks' own callbacks, and **`GuestRoute` owns the post-login destination
    including `state.from`**. Rule and table in
    [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md) §9.8.

Facts stage 3 settled:

41. **The conversation is rendered by shadcn's own chat primitives, and Vercel
    AI Elements is rejected with the measurement recorded.** `MessageScroller`,
    `Message`, `Bubble` and `Marker` cost **one** first-party npm package
    (`@shadcn/react`, transitively with `message-scroller`); AI Elements costs
    **nine** third-party ones — `lucide-react` (a second icon library against
    this project's hugeicons, in every installed file), `use-stick-to-bottom`
    (duplicating `MessageScroller`, which the shadcn skill's chat rules forbid
    replacing), `streamdown` + four `@streamdown/*` (whose core hard-depends on
    **`mermaid`**), `@radix-ui/react-use-controllable-state` (Radix inside a
    Base UI application), `motion` and `nanoid`. What is given up is thin: its
    `Confirmation` is `Alert` + `Button`, its `Tool` and `ChainOfThought` are
    `Collapsible` + `Badge`. **And `Response` — the streaming-markdown component
    plan 04 names in three places — no longer exists in AI Elements**; markdown
    moved inside its `message`. Comparison in `docs/02-tech-stack.md` §7.2.1.
42. **A `transient` data part reaches `onData` and nothing else.** The AI SDK
    fires the callback and then **`break`s** before appending the part
    (`ai/dist/index.mjs:6306-6308`), so `data-agent-step` is unreachable from
    `message.parts` — always, not intermittently. `data-tripwire` and
    `data-tool-call-approval` carry **no** transient flag
    (`@mastra/ai-sdk/dist/index.js:9113`, `:9195-9211`), so a refusal and an
    approval *are* readable from the message and can be rendered declaratively.
    The table is in `docs/06-frontend-conventions.md` §14.2.
43. **One tool call emits three progress events, so the strip upserts by `tool`
    rather than appending.** Measured on the wire 2026-08-17: a single weather
    lookup produced `geocoding` → `fetching` → `done`, all
    `{ tool, status, label }` (`backend/src/agent/tools/progress.ts`). Appending
    them stacks three rows for one lookup; the `tool` id is on the wire
    precisely so concurrent calls stay apart and successive events for one call
    replace each other. The first draft appended, and only a live tool-calling
    turn showed it — the verification turn before it made no tool call at all.
44. **The AI SDK destroys a streaming failure unless the transport intercepts
    it.** On a non-ok response `HttpChatTransport.sendMessages` throws
    `new Error(await response.text())` — the error envelope as a bare *string*,
    with every header discarded (`ai/dist/index.mjs:13664-13668`). `onError`
    would then have no `code` to branch on and no `Retry-After` at all, so a 429
    countdown and a 503 `MODEL_UNAVAILABLE` notice are both unreachable.
    `authThreadFetch` builds and throws the `ApiError` itself while it still
    holds the `Response`, and the SDK never reaches that branch.
    `toApiErrorFromResponse` in `src/lib/errors.ts` is the fetch-shaped twin of
    `toApiError`; its `?? undefined` on `headers.get("retry-after")` is
    load-bearing, because `Number(null)` is `0` and every error would otherwise
    report a zero-second retry.
45. **`useChat` discards every message when `options.id` changes**
    (`@ai-sdk/react/dist/index.mjs:213`), which rules `id` out as "the current
    thread id" — the thread id **arrives in the middle of the first turn**, so
    flipping it would erase the reply that was streaming when the server named
    the conversation. Switching conversations is a **remount** instead:
    `ChatPage` fetches history and keys `ChatSession`. On the first turn's
    completion the session **primes the history cache from the messages it
    already holds** before navigating, or the key change shows a loading
    skeleton over a conversation that is finished and on screen.
46. **`@shadcn/helpers` cannot be installed here**, so the no-quota development
    path is ours. Both published versions (0.1.0, 0.2.0) declare
    `peer ai@">=7.0.0 <8"` and this project is pinned to the v6 line — the same
    shape as hard rule 5. `src/features/chat/transport/scriptedTransport.ts` is
    dev-only, selected with `?stream=<scenario>`, **verified tree-shaken** from
    the production bundle, and emits Itinera's own chunks including the two-part
    Mastra approval event that `@shadcn/helpers`' generic `needsApproval` cannot
    produce. Its fixtures are copied from live wire output: the `data-tripwire`
    one was corrected after a real refusal showed `category: "scope"` and a full
    sentence in `refusal` where the draft had guessed `"out_of_scope"` and
    `"fixed"`.
47. **The React Compiler is enabled and `preserve-manual-memoization` is an
    error.** A `useMemo`/`useCallback` whose dependency list disagrees with the
    inferred one makes the compiler skip the **whole component**, which is
    strictly worse than writing none — so `ChatSession` has neither. The same
    rule set forbids reading a ref during render, which is why the active thread
    id is state: `useChat` resolves `transport` through a ref on every call, so
    a transport rebuilt on re-render is picked up on the next request and
    nothing needs to be mutable across renders.
48. **`src/typeset.css` is owned source, not a dependency**, and it is applied
    to exactly one surface — an assistant message's text parts. It is replaced
    by re-downloading `ui.shadcn.com/typeset.css`, never hand-edited.
    `react-markdown` parses (allowing **no raw HTML** by default, which matters
    because assistant text can quote an untrusted tool result), `remark-gfm`
    adds tables, and `remend` heals markdown that is still arriving.
49. **Stage 3's wire contract was verified against the live backend**, by a
    throwaway harness running the real `features/chat/api/schemas.ts` through
    Vite's `ssrLoadModule` — **25 checks green including a negative control**,
    on 2026-08-17. It proved `X-Thread-Id` present on a normal turn and
    **withheld** on a refused conversation-start with the thread list staying at
    one, that a refusal streams text *plus* `data-tripwire`, and that
    `data-agent-step` appears in **no** persisted message. Two chat turns of the
    20/day quota, plus one more for the tool-calling probe in §4.8.43.
    **Scroll-up pagination, the 429 countdown and the stop button rest on the
    scripted transport rather than a browser** — there is still no browser
    automation in this project (§4.8.39).
49a. **The shell had to become a bounded-height column, and until it did the
    chat did not scroll at all.** The registry's `SidebarProvider` ships
    `min-h-svh` — a *minimum*, so the page grows with its content, which is
    right for a document and wrong for a chat. With no definite height anywhere
    in the chain, `MessageScroller`'s `h-full` had nothing to resolve against:
    the transcript grew the page, the composer scrolled off the bottom, and the
    scroll container never overflowed, so **the mouse wheel did nothing**.
    Found by the repository owner in a browser, not by any check here — `tsc`,
    ESLint and the build all passed throughout, which is exactly the class of
    defect §4.8.39 warns will be found by a person. The chain is now
    `h-svh overflow-hidden` on the provider, `min-h-0 overflow-hidden` on the
    inset, `shrink-0` on the banner/header/composer, and `flex-1 min-h-0` on the
    scroller — the last of which works despite the registry's `h-full` because
    `flex-basis: 0%` takes precedence over `height` for a column flex item.
    Table in `docs/06-frontend-conventions.md` §14.1.
49b. **The wait before the first token is the scope classifier, and it is now
    marked.** A turn cannot produce text until the classifier — a *second* model
    call, ahead of the chat model on every turn (§4.5.52) — has answered, so
    there is a real second or two in which the composer has cleared and nothing
    has appeared. `ThinkingIndicator` covers it, and the rule against
    `AgentStepStrip` is about **active work** rather than about which exists: a
    *running* step displaces the indicator, a strip of finished ticks does not.
    The first draft made them mutually exclusive and that was wrong — `done` and
    `failed` are terminal, so after a tool returned, its result went back to the
    model for another silent wait under a row of static ticks, which reads as a
    hang. Reported that way by the repository owner. ~~Fixed by dropping the
    mutual exclusion.~~ **Corrected on 2026-08-21** (§4.8.104): dropping it was
    necessary and not sufficient — `awaitingReply` was false as soon as a tool
    part existed, so this exact wait stayed unmarked and the component is now
    `ActivityIndicator` over a different question. Both use `shimmer`, the
    registry's own **text** effect, rather than a spinner or a hand-written
    keyframe. The scripted fixtures reproduce the gap (`CLASSIFIER_GAP_MS`)
    instead of streaming instantly, or the indicator could not be exercised
    without spending model quota.
50. **`POST /agent/threads` has no consumer and no hook exists for it.** "New
    chat" clears the active conversation and the *first message* creates the
    thread server-side, which is also what keeps auto-titling on. Creating one
    eagerly would litter the sidebar with empty conversations for every
    abandoned draft.
51. **`ConfirmationDialog` is the only way this application asks "are you
    sure?"** — `components/common/`, over `AlertDialog` (never `Dialog`, which
    dismisses on an outside click), with `default` and `destructive` variants. A
    deliberate exception to the "abstract at two call sites, not one" rule that
    kept `BlockUI` out of stage 2, because the shape is a fixed composition of
    eight registry parts and only the copy varies. Added at the repository
    owner's request; rule in `docs/06-frontend-conventions.md` §13.5.
52. **Five new registry components needed no local edit**, unlike stage 2's
    `ui/spinner.tsx`. `message-scroller`, `message`, `bubble`, `marker`,
    `collapsible`, `card`, `dialog` and `alert-dialog` all compile and lint as
    generated, with hugeicons and Base UI `render` already correct.
53. **Five npm dependencies were added** — `@shadcn/react` 0.3.0 (transitive),
    `react-markdown` 10.1.0, `remark-gfm` 4.0.1, `remend` 1.3.0 and
    `@fontsource-variable/geist-mono` 5.3.0 — all recorded in
    `docs/02-tech-stack.md` §7.2.1 with their rejected alternatives. The
    backend is untouched; `openapi.json` stays at 23 paths / 30 operations.
    `ChatPage` is a lazy chunk of 336 KB (95 KB gzip), so the AI SDK and the
    markdown pipeline stay off every other route.

Facts stage 4 settled:

54. **A suspended turn persists as one assistant message carrying one
    `input-available` tool part — no `approval` field, no `data-*` part, and no
    text.** Measured against the live backend on 2026-08-18, and it is the fact
    the whole stage is shaped around. The client therefore cannot render an
    approval from what the store returns; it patches the transcript with the
    run's snapshot (`withPendingApproval`) before `useChat` is constructed.
    Mastra writes `approval-requested` to the store only on a path a suspend
    never takes.
55. **The card is driven by the *tool part*, and `data-tool-call-approval`
    renders nothing.** The data part is emitted second, carries the same args the
    tool part already has as `input`, and does not survive a history read. One
    predicate — `part.approval !== undefined` — covers every state a gated call
    passes through, live and reloaded, so there is no second render path to keep
    in step. Plan 04's stage 4 is written the other way round.
56. **A declined tool call emits no chunk at all, so the client writes the
    terminal state itself.** Mastra marks it `output-denied` on the stored
    message and `continue`s without enqueuing anything
    (`@mastra/core/dist/agent-Dj30gJa3.js:24525-24540`). An **approved** call
    does emit `tool-output-available`. So the two outcomes need different work
    from the client, and the failure mode of not knowing that is silent: the
    decline succeeds, the agent replies, and the card sits under buttons that
    have already been used.
57. **The continuation carries no `start` chunk and no message id**, which is
    exactly why it merges into the assistant message already on screen
    (`createStreamingUIMessageState` reuses an assistant `lastMessage`). Verified
    on the wire both ways. **But the store splits the turn into two assistant
    messages** — Mastra rotates the response message id on resume — so one bubble
    live becomes two after a reload. Harmless; do not read it as a failed merge.
58. **The answer travels in `sendMessage`'s per-request `body`, never in a
    getter beside `getThreadId`.** A getter reads state that has not committed:
    the answer is set and sent in one tick, so the transport the SDK reaches for
    is the previous render's and posts an empty message to the *chat* endpoint.
    The thread id survives that pattern only because it is written by a response.
59. **`sendAutomaticallyWhen` is unused, and the guarantee is not that it is
    unset.** `useChat` always installs a wrapper returning `?? false`
    (`@ai-sdk/react/dist/index.mjs:205-208`), so `shouldSendAutomatically` runs
    on every turn regardless. Answering uses `sendMessage()` with **no argument**
    — one explicit request — because the helper re-evaluates after every stream
    and a declined call's state would re-fire it forever (§4.8.56).
60. **The answer is marked after the request, never before.** An optimistic flip
    has no rollback and the approval route's own 10/min counter makes failure
    ordinary. Ordering it this way also makes one `addToolApprovalResponse` call
    correct for both outcomes: a no-op after an approve (the part has already
    moved), and the only thing that resolves a decline.
61. **A feature's `api/schemas.ts` and its read-only query hooks are now its
    public surface**, importable across features; components and mutations are
    not. Forced by the preferences diff — the approval card must show what a
    change *replaces*, and `profile/` owns that document. Recorded in
    `docs/06-frontend-conventions.md` §3, and stage 5 needs the same allowance
    for trips.
62. **`ConfirmationDialog` is deliberately not used for an approval**, and §13.5
    now says so explicitly. The card names the action, renders the proposal and
    states that nothing is saved until it is approved — it *is* the
    confirmation, and a modal over it would ask the user to confirm a
    confirmation while hiding the thing being confirmed.
63. **Three stage-3 defects were fixed on the way, and the first one means the
    approval fixture had never worked.** `tool-approval-request` resolves an
    *existing* tool part and throws when there is none (`ai/dist/index.mjs:5770`),
    and the fixture emitted no `tool-input-available` before it. Also:
    `ToolCard`'s badge read "Done" for the live `approval-requested` state, and
    every static tool card rendered its name with a `tool-` prefix.
64. **Stage 4 added no npm dependency, no backend change and no route.**
    `openapi.json` stays at 23 paths / 30 operations, and `src/config/` was not
    touched — all three routes were already registered. Verification cost **four
    model turns** (two chat, two approval) across two throwaway harnesses,
    38 checks green including four negative controls. A thread was left
    deliberately suspended for the manual browser pass.

Facts stage 5 settled:

65. **Base UI's Combobox refuses free-form text by design, and the registry has
    no Autocomplete** — so plan 04's "one multi-select field" is **two**. Its own
    docs say the component "does not allow free-form text input" and point at
    Autocomplete; `npx shadcn search @shadcn -q autocomplete` returns **0 items**.
    `interests` (8) and `dietary` (7) pick from closed vocabularies and got
    `ToggleGroupField` over the registry `toggle-group` — which is also the
    shadcn forms rule for sets this small, and shows every option instead of
    hiding seven behind a click. `avoid` has no vocabulary at all and got
    `TagsField`, ours, over `InputGroup` + `Badge`. **`CheckboxField` found no
    consumer**: no preference field is a boolean, `mornings` being `early|late`.
66. **A list-valued D8 field always produces an array, and the field is where
    that is decided.** Empty is `[]`, never `null` — the preferences document
    clears a *list* with `[]` and answers **400** to a `null`, while it clears a
    *scalar* with `null`. Verified both ways on the wire. Leaving the rule to
    each caller is how one of them eventually gets it backwards.
67. **Both patch forms send `dirtyFields`, not the document, and the reason is
    the agent.** `update_preferences` rewrites the same document mid-session
    through the approval gate, so a full-document save would silently undo a
    change the user approved in chat and never saw on the form. Sparse patching
    also makes the empty-body **400** unreachable rather than merely unlikely,
    since submit is disabled while nothing is dirty. A list's dirty flag is an
    **array of per-entry flags**, not a boolean.
68. **`PATCH /users/me` is the one request DTO in the API that is not a
    `strictObject`**, so an unknown key is **silently stripped** rather than
    rejected — confirmed by sending `email` and watching it vanish. It takes
    `displayName` and `avatarUrl` only. Everywhere else in stage 5's surface an
    invented key is a 400, including nested inside a day or an item.
69. **`ProposedTrip` was not reusable for trip detail and plan 04 says it is.**
    Stage 4 departure 9 had already settled the opposite: it reads an approval's
    *unvalidated* `args` defensively so a malformed proposal still shows what was
    wrong with it, while `features/trips/components/Itinerary.tsx` reads a
    Zod-parsed document and may index it. Two renderers is the decision, not an
    oversight — one component serving both drags the lenient reader onto the
    validated path.
70. **`POST /trips` deliberately has no UI.** Decided with the repository owner:
    the approval-gated `save_trip` is the single path a plan takes into
    existence, which is the durable-state story the screen exists to show, and a
    manual creator would need a nested editor (≤30 days × ≤12 items × 7 fields)
    for the one document `PATCH` cannot touch. The endpoint still exists and is
    what the verification harness used to build its fixture without spending
    model quota.
71. **Mapbox paint properties do not understand `oklch()`, and every colour token
    in this project is authored in it.** They are parsed by mapbox-gl's own
    colour parser rather than by CSS, so a token passed straight to `line-color`
    type-checks and silently draws nothing. `TripMap` reads the token from the
    live stylesheet and normalises it through a canvas `fillStyle`, which keeps
    dark mode automatic. **No new tokens were needed** — the scaffold already
    ships `--chart-1`…`--chart-5` in both themes, which is exactly a categorical
    palette for per-day routes.
72. **`mapbox-gl` is 502 KB gzip — five times the whole chat page — so the lazy
    boundary is measured rather than stylistic.** Built chunks: `mapbox-gl`
    1 823 KB (**502 KB gzip**), `ChatPage` 345 KB (97 KB), `TripMap` 24 KB
    (8.5 KB) plus its 41 KB stylesheet, `TripDetailPage` 9.6 KB (3.2 KB),
    `TripsPage` 4.4 KB (1.6 KB). Only opening a trip detail downloads it, and the
    scripted chat fixtures are still absent from the production bundle.
73. **An absent `VITE_MAPBOX_TOKEN` is one degradation and an unplaced plan is a
    second.** No token → `TripMap` never mounts and the detail page is one
    column. Token present but no item carries both `lat` and `lon` → a small
    `Empty` rather than an initialised map showing an ocean. The pair is read
    together and an item with only one of them is skipped: a marker at longitude
    zero because latitude was missing is worse than no marker.
74. **The React Compiler refuses a computed dependency list outright.**
    `react-hooks/use-memo` rejected `useMemo(…, [points.map(...).join("|")])` —
    "expected the dependency list to be an array of simple expressions". Deleted
    rather than worked around, per §14.8: `Map` reads `initialViewState` once, so
    a fresh object costs nothing, and a `useMemo` whose deps disagree with the
    inferred set makes the compiler skip the entire component.
75. **`useChangePassword` lives in `profile/` though it posts to `/auth/…`.** A
    mutation belongs to the feature whose page fires it — it carries that page's
    toasts and recovery — and the route it calls is not the ownership question.
    It borrows only auth's *schema*: `NewPasswordSchema` and `DisplayNameSchema`
    are now exported, because a second copy of "12 to 128" is two features
    holding two ideas of one rule.
76. **Resend-verification was not rebuilt on the profile page**, against plan
    04's task list. It has worked since stage 2 from `VerifyEmailBanner`, which
    `AppShell` renders above every authenticated page; a second control firing
    the same **3-per-hour** mutation is only a second way to exhaust it.
    Change-password's own limit is **5 per hour**, which a 429 reaches in
    milliseconds and which therefore gets its own sentence rather than the
    throttler's internal message.
77. **A section heading has one home, and inside a card it is the `CardHeader`.**
    The profile page is three tabs of carded panels, at the repository owner's
    request after the stacked column was built — the sections have nothing to say
    to each other, and the eleven-field preferences form pushed security below
    the fold. Two consequences worth not rediscovering: a `CardTitle` *and* a
    `FieldLegend` is the same title twice, so the forms keep only `FieldGroup`
    (which is what conventions §10.1 actually requires); and **the `<form>` must
    wrap the `Card`, not sit inside it**, because `Card` spaces its own direct
    children and an interposed `form` collapses that — which also lets the submit
    button live in `CardFooter` while staying inside the form.
78. **Hover and selection are two states, and collapsing them is why the first
    trip screen read as having none.** `hoveredDay` highlights; `selectedDay` is
    sticky, comes from a click, and flies the map to that day's stops until
    another day is chosen. A single hover-driven state cannot say *this is the
    day I am looking at* once the pointer has moved away — which is exactly when
    it is needed. Both panes read and write both, so both live in the page.
79. **One ordered palette joins the timeline and the map**
    (`features/trips/lib/dayColors.ts`), keyed on `day.day` so the two agree
    even though the map only knows about days carrying coordinates. Each entry
    carries a Tailwind utility **and** the raw token, because the timeline is CSS
    and the map is not. **Class names must be literal** — Tailwind scans source
    text, so `` `bg-chart-${n}` `` emits nothing. Checked against the built
    stylesheet rather than assumed, which is also what caught `size-4.5` as a
    utility this scale does not generate.
80. **`react-resizable-panels` v4 reads a bare `defaultSize` number as
    *pixels*** — a string is a percentage, and shadcn's own example is written in
    the numeric form, so `defaultSize={58}` silently gives fifty-eight pixels of
    itinerary. The same major dropped `autoSaveId`. Two smaller traps from the
    same screen: **`drop-shadow()` has no spread parameter**, so a focus ring
    cannot be faked with it, and a Mapbox `Marker` holding a teardrop needs
    `anchor="bottom"` or the pin floats half its height above the place it names.
81. **The basemap is Mapbox Standard with a monochrome theme, and the style is
    constant while only its config moves.** `light-v11`/`dark-v11` are the
    classic flat styles; **`standard` is Mapbox GL v3's actual default** and
    exposes **45 tunable properties**, read from the style's own schema document
    because the types say only `Record<string, ConfigSpecification>`. Three are
    set: `theme: "monochrome"` (the default colours land use and water in full
    and the day-coloured routes must fight it), `densityPointOfInterestLabels: 1`
    (the default of 3 buries pins under restaurant names), and `lightPreset`
    following the app theme. **Light and dark must not be two `mapStyle` values**
    — a style swap rebuilds every source and layer, so the routes would blink on
    each theme toggle; it goes through `setConfigProperty` instead, guarded on
    `isStyleLoaded()` because configuring a loading style throws and the init
    `config` already carries the right value.
82. **A resized map must be told, and `trackResize` does not reliably do it.**
    Dragging the split wider stretched the existing canvas instead of drawing the
    ground just revealed — the GL viewport and camera transform still described
    the old width, so the new strip rendered from tiles never requested for it.
    `TripMap` now observes its own container and calls `map.resize()`, coalesced
    into an animation frame because a drag emits one resize per pointer move.
    `reuseMaps` was switched off for the same family of reason: a pooled instance
    carries the canvas size of wherever it last lived.
83. **`IconButton` makes one string the tooltip *and* the `aria-label`**
    (`components/common/`), so the two cannot drift — a stale `aria-label` beside
    a correct tooltip is a bug nobody sees, because the two audiences never
    compare notes. It renders no `TooltipProvider`; `AppShell` has one, and a
    nested provider restarts the shared open delay. Not every icon earns one: the
    test is "not obvious at first glance", which full-screen, edit and delete
    pass and dismiss and send do not.
84. **A whole card is made clickable with a stretched pseudo-element**
    (`after:absolute after:inset-0` on the one real control inside it), never by
    wrapping the card in a `<button>` — which would announce the card's entire
    contents as its accessible name and be invalid the moment anything inside it
    is interactive. Used by `TripCard` and by the itinerary's day cards.
85. **Three npm dependencies (`react-map-gl` 8.1.2, `mapbox-gl` 3.28.1,
    `react-resizable-panels` 4.12.3) and four registry components
    (`toggle-group`, `toggle`, `tabs`, `resizable`), and all four compile and
    lint as generated** — no `LOCAL EDIT`, unlike stage 2's `ui/spinner.tsx`.
    Only `resizable` brings a runtime dependency, and it is the one plan 04 does
    not list. `openapi.json` is unchanged at 23 paths / 30 operations; stage 5
    adds no endpoint, so neither export script was run. Verification was
    **50 checks green including four negative controls**, on 2026-08-19, at a
    cost of zero model turns.

Facts stage 6 settled:

86. **The polish list stage 6 was written to do had already been done, and that
    is a property of how the phase was run rather than an accident.** Audited on
    2026-08-20: the transient `data-agent-step` strip, the `untrustedContent`
    hint, empty states (`Empty` in ten places), skeletons (nine call sites) and
    toasts (seventeen) were all built by the stage that shipped the surface they
    belong to. What actually remained was a sweep — one stale comment in
    `router.tsx`, the scaffold's `vite.svg`, a bundle re-verification — plus the
    two things no earlier stage could do: the test framework and the mark.
    Recorded because "stage 6 did almost none of its stated work" reads as a cut
    and is the opposite. **The general rule this confirms: a stage finishes its
    own screen.** A phase that defers polish to a final stage arrives there with
    a list of things nobody remembers the reason for.
87. **The frontend now has automated tests, and the shape of the suite is the
    decision.** `npm run test` → `vitest run`, 6 files / 28 specs, ~4 s warm.
    Four dev dependencies, two of them beyond plan 04's table because that pair
    cannot run a test at all (`docs/02-tech-stack.md` §7.2.3). The seam is an
    **axios adapter** on `axios.defaults`, so the repository still contains
    **zero** module mocks — the same policy as the backend (§4.5.38), and here
    it is load-bearing rather than stylistic: mocking `@/lib/session` would
    replace the single-flight refresh the smoke test exists to exercise.
    `src/test/httpStub.ts` must be imported **first** in `setup.ts`, because
    `axios.create()` copies `defaults.adapter` at creation time and `session.ts`
    creates its refresh client at module scope — evaluated second, the stub sits
    unused while jsdom attempts a real request, silently.
88. **`import.meta.env.DEV` is not configuration, and routing it through
    `env.ts` would break the guarantee it exists for.** It looks like a breach of
    conventions §5's "exactly one reader" and is not: Vite substitutes it as a
    **literal at the import site**, which is what lets Rollup drop the branch and
    tree-shake `scriptedTransport.ts` and its fixtures out of the production
    bundle (§4.8.46). Behind a re-exported module constant the elimination would
    depend on cross-module constant propagation instead. So
    `src/test/envBoundary.test.ts` scans for `import.meta.env.VITE_`, and
    separately **pins the list of files reading `DEV`/`PROD`/`MODE`** so the
    exemption stays a decision rather than spreading.
89. **The two conventions that had been prose-only since stage 1 are now
    mechanical**, and the second one derives its pattern rather than restating
    it. `pathLiteralBoundary.test.ts` builds its regex from
    `Object.keys(apiRoutes)` — which *are* the first path component of every
    entry — plus `appRoutes`' string values, so a route registered tomorrow is
    covered with no edit to the spec. Both scans strip comments first, which is
    not tidiness: half a dozen files in this project discuss these exact paths
    and every one would otherwise be a false positive.
90. **Every mechanical claim was proven to fail before being kept** — §4.8.15's
    rule applied, on 2026-08-20. Adding one `import.meta.env.VITE_API_URL` and
    one `"/trips"` to `src/lib/utils.ts` reddened both boundary specs *by name*;
    initialising `bootstrapped` to `true` reddened two of `app.test.tsx`'s three
    cases; deleting `if (inFlight) return inFlight` from `session.ts` turned one
    refresh into two. The last is the one worth keeping: **the smoke test asserts
    exactly one refresh under StrictMode**, which is the single-flight guarantee
    §4.8.14 measured, now defended by a run.
91. **`src/app/App.tsx` exists so the smoke test renders the real tree.**
    `main.tsx` composed `ThemeProvider > Providers > RouterProvider` inline, and
    a spec re-declaring that nesting would stay green through a reordering — of
    an order that is load-bearing in both directions. `main.tsx` now owns the
    stylesheet and the root mount only.
92. **The router is a module-level `createBrowserRouter`, so specs in one file
    share one history — and `window.history.pushState` does not reset it.** The
    URL moves while `router.state.location` does not, which makes a location
    assertion compare against a page nothing navigated to. Found by writing that
    `beforeEach` and watching the third spec fail on `'/'` vs `'/chat'`. The
    specs run in order and each is written to be independent of where the
    previous one left off, which is what the guards are for anyway.
93. **The delivered mark is PNG and is not square**, so plan 04's SVG-and-
    `currentColor` spec does not apply and the artwork could not be used as
    exported. Measured: the alpha bounding box is **972 × 860 in a 1254 square**
    (1.13:1 — the orbital ring extends sideways) with 12–18% padding, which is
    right for a favicon and, at 20 px, is most of the mark. The committed
    `src/assets/itinera-mark.png` is cropped to those bounds and downscaled to
    192 px (25 KB), so `Brand.tsx` owns the spacing. **`apple-touch-icon.png`
    arrived transparent** and is committed flattened onto `#FFFFFF`, because iOS
    composites a transparent touch icon on black rather than honouring the alpha.
    Both were produced by a throwaway Node script — decode, crop, box-downscale
    over premultiplied alpha, flatten, re-encode with Paeth filtering — rather
    than by adding an image dependency for a one-off.
94. **The mark carries the only gradient and the only violet in the application,
    and no violet token was added.** Sampled `#1095FC` → `#3F32ED` → `#7B42FB`
    against a UI palette that is Tailwind blue on zinc. Reconciling the two would
    spend the brand's distinctiveness on making the interface louder; the brand
    appears where a brand belongs and nowhere else. The lockup's theme-flip comes
    from the **wordmark**, which is type set in Inter and inherits
    `text-foreground` — which is also why the word was not drawn into the image.
    **"One asset works in both themes" was measured, not assumed, and it is true
    of the silhouette rather than of every pixel**: 33% of the mark's opaque
    pixels sit below 3:1 against white (the pale orbit and its dot rims) and its
    darkest pixel is 1.70:1 against `#09090B` (the pin's shaded underside), so
    each theme loses a *different* secondary detail while the blue-to-violet body
    and the three solid dots carry the shape in both. Fine at the 20–32 px it is
    rendered at; check it in both themes before ever using it larger.
95. **The bundle was re-verified after `mapbox-gl` entered the graph**, on
    2026-08-20: no chunk contains a `scriptedTransport` scenario id and none
    contains the React Query devtools panel, so both dev-only paths are still
    genuinely absent rather than merely hidden. Current chunks: `mapbox-gl`
    1 823 KB (**502 KB gzip**), `ChatPage` 345 KB (97 KB), `TripDetailPage`
    45 KB (14.5 KB), `AppShell` 132 KB (40.7 KB), `ProfilePage` 28 KB (9 KB),
    `TripMap` 26 KB (9.4 KB), `TripsPage` 3.8 KB (1.5 KB); the mark is a
    25 KB hashed asset.
96. **The backend is untouched and stays at 687 specs / 23 paths / 30
    operations.** Stage 6 adds no endpoint and no backend source change, so
    neither export script was run. `frontend/` is now: typecheck, lint,
    `format:check` and 28 specs, all green on 2026-08-20.
97. **One phase-level DoD box is deliberately unticked**, and it is the
    end-to-end demo walk. Every behaviour in it has per-stage live verification
    behind it (17 + 25 + 38 + 50 checks) plus the stage-2 browser pass; what is
    outstanding is walking the whole sequence once in one sitting, which needs a
    person because **there is still no browser automation in this project**. The
    script and its quota budget are in the plan.

Facts settled *after* the plans closed, by polish and by defect fixes rather
than by a plan:

> Phase 4 is closed, but the project is not "finished" — the repository owner
> was explicit about that. Work here keeps its own numbering so the stage log
> stays an honest record of what each stage did. It covers **both** projects:
> §4.8.101 is a backend fix, and it belongs here rather than in §4.5 because no
> plan asked for it.

98. **The sidebar collapses to a 48 px rail, not off-canvas**
    (`collapsible="icon"`, 2026-08-20). Four things survive — the mark, **New
    chat**, the three nav destinations and the avatar — and the conversation
    list deliberately does not: a thread is identified by its title, 48 px
    cannot carry one, and giving every conversation the same glyph is worse than
    an honest absence. Three rules came out of building it, each with an
    invisible failure mode, and they are in
    [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md)
    §11.0.1. The load-bearing one: **collapse in CSS, never from
    `useSidebar().state`** — below the breakpoint the registry swaps the sidebar
    for a `Sheet`, where no `group-data-[collapsible=icon]` rule matches, while
    `state` is a *desktop* fact that stays `"collapsed"` and would render a
    mark-only brand inside a 288 px drawer. The only thing CSS cannot express is
    a tooltip's `hidden`, which is the one place `state` is read.
99. **A label that is a control's accessible name collapses with `sr-only`, not
    `hidden`.** `display: none` takes it out of the accessibility tree as well,
    so a rail of icons becomes a rail of *unnamed buttons* — which no visual
    check catches. The brand wordmark, the New chat label and the user menu's
    identity block use `sr-only`; the chevron and the duplicated "Unverified"
    badge use `hidden`, because the verify banner above every page already
    carries that state and does not collapse. **This is the payoff for §4.8.94's
    decision to set the word in type rather than draw it into the mark** — a
    drawn lockup would have needed a second asset here.
100. **The registry's `SidebarProvider` writes a `sidebar_state` cookie and
     never reads it, so the collapse did not survive a reload until `AppShell`
     read it.** Not a defect in the component: it is a Next.js component, where
     the *server* reads the cookie and passes `defaultOpen`. In a Vite SPA there
     is no server, `defaultOpen` keeps its default of `true`, and the sidebar
     springs open on every reload whatever the user chose. Found by checking a
     claim rather than by seeing it — the sentence "the state persists with no
     work from us" had already been written into the conventions before the
     provider's source was read. **The general shape: a registry component
     ported from a framework can be missing the half that framework supplied**,
     and the missing half is silent. The cookie name is restated in `AppShell`
     rather than exported, so `sidebar.tsx` stays `--overwrite`-safe. This is
     also the one part of the collapse the smoke suite can check — jsdom applies
     no CSS, but it can assert the `data-state` the rail is drawn from, and the
     spec was proven to fail without the read.
101. **A finish reason Mastra does not recognise made it send a request Google
     rejects, and every chat turn that hit it died mid-sentence** (fixed
     2026-08-20, `src/agent/stop-conditions.ts`). Its terminal set is
     `["stop", "error", "length", "content-filter"]`
     (`agent-Dj30gJa3.js:22686`); anything else — `other`, which is what the AI
     SDK maps every unrecognised provider reason to — is read as "the model has
     more to say", so the loop runs another step
     (`:24077`). That step has **nothing to append**: no tool was called, so
     there is no tool result, and there is no new user message. The provider
     receives a conversation whose last entry is its own text and answers
     `400 Requests ending with a model turn are not supported`. Because that
     lands past `writeHead`, `AllExceptionsFilter` returns early on
     `headersSent` (§4.5.17), so the reply just stops and **nothing is
     persisted** — the reported thread held zero messages, which is what made it
     look like a frontend bug. Diagnosed from `mastra_ai_spans`, not inferred:
     of 153 recorded steps, 84 finished `stop`, 40 `tool-calls`, 24 `error` and
     **5 `other`**, the last averaging 1305 reasoning tokens against 409 on
     healthy ones, with text cut after 18–177 tokens. Not an output-token cap —
     nothing sets `maxOutputTokens` and the totals are far below the ceiling.
     **The guard is `stopWhen`, and it must be passed with `maxSteps` or it
     deletes Mastra's default `stepCountIs(5)`** — the trap is in
     `docs/03-backend-conventions.md` §10.1. Measured with the guard removed:
     **5** provider calls, not 2, because the loop repeats until the step cap.
102. **The live verification run found a defect in the fix itself, and that is
     the strongest argument for having done it.** The first `isCutShort`
     excluded only `tool-calls`, so every healthy final step qualified and the
     new `agent.turn.cut_short` warning fired on a completely normal answer —
     past a green suite, because no spec asserted the *common* case. Now in
     `docs/03-backend-conventions.md` §10.2 as a rule: a predicate that decides
     whether to record something rare gets its happy-path test written first.
     The run also settled two things it was not looking for: `MODEL_UNAVAILABLE`
     works end to end (a clean 503 envelope, §4.5.57), and the 503 was Google
     reporting *"this model is currently experiencing high demand"* rather than
     quota — plausibly why five truncations clustered on two days and none
     before. **The truncation itself did not reproduce in four turns**, so the
     raw provider reason behind `other` is still unknown; the log now captures
     `providerMetadata` whole, so the next natural occurrence settles it without
     a second investigation.
103. **A cut-short turn is now visible to the user, as `data-turn-cut-short`.**
     §4.8.101 stopped the crash; the reply still just stopped mid-sentence with
     a normal `finish`, which on the wire is **indistinguishable from a complete
     answer**. A `data-*` part rather than a field on `finish`, because `finish`
     is the SDK's own chunk and `useChat` surfaces nothing carried on it
     declaratively, while a data part lands in `message.parts` — the route
     `data-tripwire` already takes. Three things about it are load-bearing.
     **`MastraModelOutput.finishReason` cannot drive it**: it is a `Promise` that
     resolves when the stream is done, which is *after* the last moment a chunk
     can be inserted ahead of `finish` — unlike `output.tripwire`, a plain
     getter, which is why that one *can* be read from a transform (§4.6.5). So a
     one-way latch is marked in `onStepFinish` and read by the transform.
     **That ordering is a claim about Mastra's internals that nothing in the
     types guarantees**, so it is asserted on the bytes rather than assumed —
     the spec compares the index of the notice against the index of `finish`.
     And **it does not survive a reload**: injected at the HTTP edge, downstream
     of persistence, exactly like the fixed refusal. The truncated text comes
     back; the marker does not. Recorded in `04-api-contract.md` §6.2 and
     `06-frontend-conventions.md` §14.2.5, developable without quota through
     `?stream=cut-short` — deliberately a different scenario from
     `?stream=truncate`, which is the *transport* dying with no `finish` at all.
104. **"Has the assistant produced anything yet" marked one silence of four, and
     the other three showed nothing at all** (fixed 2026-08-21;
     `ThinkingIndicator` is now `ActivityIndicator`, over the new pure
     `features/chat/lib/activityPhase.ts`). Stage 3's condition was
     `streaming && awaitingReply && !stepRunning`, and `awaitingReply` went false
     the moment the message held **anything** drawable — a sentence, or merely a
     tool card. So after the first token nothing was ever marked again: not the
     model composing a tool call after speaking, not a tool without progress
     events running, and not the gap between a tool returning and the model
     resuming, which is the longest of them. **§4.8.49b believed it had fixed
     that last one and had not**: adding `!stepRunning` was necessary and was
     defeated by `awaitingReply`, because a tool part *is* drawable — so the two
     conditions could never both hold once a tool existed. Reported as "izgleda
     kao da je sve puklo". The question asked is now "is anything arriving right
     now" rather than "has anything been produced", which is a different question
     with the same shape and is why the old one looked correct.
105. **The word is derived from the transcript, and a rotating vocabulary was
     rejected for a reason worth keeping.** Three phases — `thinking` /
     `gathering` / `analysing`, from whether a tool part exists and whether it is
     awaiting its result — so every label states something the message is
     demonstrably in. A timer-driven rotation ("Thinking… → Planning… →
     Composing…") was the alternative and would eventually claim an activity that
     is not happening, which in a thesis demo is the one failure mode worse than
     silence. The vaguest label is also the fallback, so an unrecognised shape
     degrades into the claim that cannot be wrong. Three smaller findings behind
     it: a **gated** call is skipped entirely, because `ApprovalCard` already
     carries its own state and a second vaguer line under it is noise; an
     **empty** streaming text part is not arrival, since `text-start` precedes the
     first delta and draws nothing; and the component is **mounted for exactly one
     wait**, which is what lets both its timers live in one empty-dependency
     effect with no reset branch — the long-lived alternative needs a synchronous
     `setState` in an effect, which `react-hooks/set-state-in-effect` rejects. A
     phase change does not remount, so the clock spans the whole silence.
     **250 ms before it appears is not taste**: without it the indicator flashes
     for one frame at the end of every turn, because `text-end` marks the text
     `done` while `finish` arrives in a later task.
106. **Verified in the browser by sampling the page, because the windows are too
     short to catch across tool round trips.** An 80 ms sampler on
     `[role="status"]`, read back in one call — a screenshot or a
     `wait_for(text)` cannot catch a two-second phase when each tool round trip
     costs seconds. On `?stream=multi-step`: `Thinking…` → (silent while text
     streams) → `Thinking…` → `Gathering data…` → `Analysing the results…` →
     `Still analysing…` at **16 966 ms**, against a mount at ~6 965 ms and a
     10 000 ms threshold — one continuous wait, to the millisecond.
     **Then one real turn against the live backend** (a weather + currency
     question, 1/20 of the daily quota), because the fixture is this project's
     own construction and could agree with itself while disagreeing with the
     wire: `Thinking…` at 6.9 s → the strip's own labels taking over at 10.2 s
     (`Locating Niš` → `Fetching the forecast` → `Converting EUR to RSD`) →
     **`Analysing the results…` at 10.9 s beside a strip of finished rows** →
     suppressed again at 12.9 s when the forecast was *retried* → `Analysing`
     again → gone at 15.4 s when the text arrived. Both silences it covered
     there, 10.9→12.9 s and 13.2→15.4 s, were previously blank screen. The
     history-loading change was measured the same way: the spinner is 24 px at
     centre (951, 447) of the pane for ~190 ms, with exactly **one** skeleton left
     on screen, which is the page title. `activityPhase`'s eleven specs were
     proven to fail first (§12.3) — restoring the old rule reddens **six by
     name**. The suite is now **7 files / 40 specs**; two of those eleven exist
     because the first draft of the test used a shape the SDK's union forbids
     (`input-available` carries `approval?: never`, `ai/dist/index.d.ts:1743`),
     so a gated call in flight is `approval-requested` — caught by `tsc`, not by
     the run, since Vitest does not typecheck. Two things this run also settled,
     neither of them sought: the frontend suite has a **cold-start race** of its own (jsdom setup
     was 38 s of a 52 s first run, and the spec it fails is always
     `app.test.tsx`'s boot gate, the only one with its own 10 s budget — re-run
     once, exactly as §4.3 says for the backend); and `LoginPage` logs two Base UI
     `nativeButton` warnings on every visit, which is **pre-existing** and
     untouched here.
107. **Two smaller chat surfaces landed the same day, and each has one decision
     in it worth keeping** (2026-08-21, conventions §14.9 and §14.10).
     The **model caveat** is one muted line under the composer — deliberately
     *not* an `Alert`, because a standing caveat identical in every state must not
     wear the costume of something that has just happened, or it trains the user
     past the one alert that matters. Its copy names what to check (prices,
     opening hours, entry rules) rather than saying "AI can make mistakes",
     because those three are precisely what this agent has **no tool to verify**
     — the live data it holds is weather, exchange rates and geography. It is not
     repeated on a saved trip, which is a named gap rather than a decision.
     **Copying a message** goes in the registry's `MessageFooter`, which must sit
     *inside* `MessageContent` — `Message` itself is a row (avatar | content) —
     and which supplies the left/right alignment per role for free. Three things
     came out of building it: the copied text is the **markdown source** of the
     text parts only, since reading `innerText` would flatten the table that
     carries the itinerary and tool JSON is evidence rather than an answer; the
     hover reveal needs **`max-md:opacity-100`**, because Tailwind gates
     `group-hover:` behind `@media (hover: hover)` and on a touch screen it would
     otherwise never appear; and the confirmation is the button flipping to a tick
     through `IconButton`'s one `label`, with a toast reserved for the *failure*
     — `navigator.clipboard` is absent over plain HTTP off `localhost`, and the
     property access throws rather than rejecting.
     **One measurement here was wrong twice before it was right**, which is the
     transferable part: `getComputedStyle(...).opacity` read straight after
     `hover()` returned `0`, then `0.032` — the 150 ms `transition-opacity` caught
     mid-flight, not a broken selector. A CSS transition makes "measure
     immediately after the event" a race, and the honest probe is the hover
     *chain* (`document.querySelectorAll(":hover")`), which showed the group
     resolving correctly all along. Playwright's `isVisible()` is no help either:
     it ignores opacity entirely.

### 4.9 What phase 5 inherits

The same category as §4.2 and §4.7, for the phase that is now next. A phase-5
session does not need to know how the frontend was built; it needs the handful of
facts that are not visible in any single file.

**Read [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md)
first** — it is the finalised authority for how `frontend/` is written, and plan
04 is now only the record of *why*. Where the two disagree, the conventions are
right.

1. **`frontend/` is an independent npm project.** No root `package.json`, nothing
   shared with `backend/` but the wire contract. Every frontend command runs
   inside it — including `npx shadcn`, which from the repository root reports an
   empty project with no error (§4.8.8).
2. **Four laws bind any new screen**, and all four are enforced somewhere:
   a query key **is** a path (§4.8.18); **no path literal outside `src/config/`**
   (a spec since stage 6); every form is the **D8 layer** over a Zod schema, never
   an inline `Controller`; and `Skeleton` vs `Spinner` is chosen by whether the
   result's *shape* is known, with `Empty` for every empty state.
3. **Two boundaries are now mechanical, and one has a carve-out.**
   `src/test/envBoundary.test.ts` and `src/test/pathLiteralBoundary.test.ts` are
   the frontend twins of the backend's `process-env-boundary.spec.ts`.
   `import.meta.env.DEV` is exempt and must stay inline (§4.8.88).
4. **The suite is deliberately shallow, and what it does not cover is a list, not
   a gap.** Routing beyond the boot redirect, scrolling and pagination, the
   streaming transport, approvals, and anything about layout or computed style
   are verified **by a person**. The archetype is the shell's missing bounded
   height (§4.8.49a): `tsc`, ESLint and the build were all green while the chat
   did not scroll at all. Adding Playwright is the obvious next step and is
   deliberately not phase 4's.
5. **Develop the chat without spending model quota.** `?stream=<scenario>` on
   `/chat` swaps in a scripted transport with fixtures copied from live wire
   output — twelve scenarios including a 429 countdown, a provider outage, a
   mid-stream truncation and a turn whose mid-turn pauses are left in
   (`multi-step`, §4.8.104), none of which can be produced against a healthy
   backend on demand. It is dev-only and verified absent from the production
   bundle. The chat tier is **5 requests/min, 20/day**.
6. **Deployment has exactly one open constraint, and it is already solved on the
   backend.** The dev proxy exists for `X-Thread-Id`, not for the refresh cookie
   (§4.8.5), and stage 1 added `exposedHeaders` to `main.ts` — the phase's only
   backend change — so a cross-origin deployment now works. Serving both from one
   origin remains one less thing that can differ.
7. **The brand has one home**, `components/common/Brand.tsx`, and the mark is the
   only gradient and the only violet in the application (§4.8.94). Do not add a
   violet token to "match" it.
8. **Phase 4 added no endpoint.** `openapi.json` is unchanged at 23 paths / 30
   operations. The backend suite is **702 specs** (503 unit + 199 e2e) — 687 at
   the end of phase 4, plus the 15 from the post-plan work in §4.8.101–103.
   A phase-5 session that finds a different number is looking at its own work.
9. **A turn can end without the model having finished, and the stream now says
   so** (§4.8.103). `data-turn-cut-short` carries `{ reason }` immediately
   before `finish`, on both `POST /agent/chat` and `POST /agent/chat/approval`,
   and the client renders it as `TruncationNotice`. **It does not survive a
   reload** — injected at the HTTP edge, downstream of everything persisted, so
   a history read returns the truncated text with no marker beside it. Making it
   durable is the open piece of this, and it means writing into the message list
   from inside the agent run.

### 4.10 Plan 05 progress

| Stage | Scope | State |
|---|---|---|
| 0 | Suspend/resume spine verification + `SupplySource` seam + `SUPPLY_PROVIDER` switch | **complete** |
| 1 | Seeded deterministic catalogue | **complete** |
| 2 | `travel-supply` MCP server + stdio entry point + Inspector | **complete** |
| 3 | Option selection end-to-end on the backend | **complete** |
| 4 | `bookings` table, holds, approval-gated booking | **complete** |
| 5a | Frontend: option cards, resume, rehydration | **complete** |
| 5b | Frontend: bookings page, cancel, trip rows, nav gating | **complete** |
| 6 | Hardening, documents, ADR-0006 | **complete** |

Facts stage 0 settled — the same "not re-derivable from one file" category as
§4.2. The first five **correct plan 05 §5**, which was written outside the
repository; its departure block and its `[verify at install]` lines are
reconciled, so read the plan *after* this table rather than instead of it.

1. **The suspend/resume spine works, and the fallback was never spent.**
   `test/agent-suspend.e2e-spec.ts` went green on its first run, 13/13: a tool
   suspends, the run is discoverable from `mastra_workflow_snapshot`,
   `resumeStream` continues it, and a **second application against the same
   database** resumes a run the first suspended. Zero live model turns. So plan
   05 decision 4.2 (selection *is* a framework suspend) is confirmed available
   rather than hoped for, and stages 3 and 5 keep their planned shape.
2. **A suspend emits ONE part and never touches the tool part**, where an
   approval emits two and does. `convertMastraChunkToAISDKv6` special-cases
   `tool-call-approval` and returns `[tool-approval-request,
   data-tool-call-approval]` (`@mastra/ai-sdk/dist/index.js:9194-9213`);
   `tool-call-suspended` falls through to the single-part switch at
   `:9022-9033`. It carries **no `transient` flag**, so it does reach
   `message.parts` live. But nothing sets `toolInvocation.state`, so the tool
   part stays `input-available` — **indistinguishable from a call still
   running** — and `ai@6`'s tool-part `state` union has no `suspended` member, so
   this is structural rather than an omission. **Consequence:** the card source
   is not "data part *or* tool part" as the plan has it; it is **live → the data
   part, reloaded → the snapshot**, with no third option. And cutting stage 5's
   rehydration does not lose the cards, it leaves a card stuck at
   `input-available` forever with `activityPhase` reporting "Gathering data…"
   beside it — a hang, not an absence.
3. **`args` and `suspendPayload` are mutually exclusive** on a
   `listSuspendedRuns` entry (`agent-Dj30gJa3.js:34243-34257`): an approval entry
   carries `args`, a suspension carries `suspendPayload`. The plan says both.
   **This is a trap for stage 3:** `ApprovalsService.pendingCallOf` requires
   `isArgsRecord(call.args)` to match, so the shared predicate decision 4.3 wants
   to extract would **silently skip every suspension**. Branch on
   `requiresApproval` before validating the payload. Two smaller facts from the
   same read: `listSuspendedRuns` throws without a persistent store, and it
   full-scans workflow runs and filters in memory.
4. **Mastra #10439 is fixed, conditionally — so a suspending tool *may* declare
   an `outputSchema`.** `skiptOutputValidation = !!(typeof output ===
   "undefined" && suspendData)` (`tool-qGw4ZhYO.js:671-679`), so the bypass holds
   only while the tool returns `undefined` after suspending. `search_stays`
   declares none anyway, and that is now a **choice**: a declared schema would
   make the return-`undefined` invariant load-bearing at a distance, where a
   later edit fails validation instead of failing visibly. All three arms are
   pinned in `supply.tools.spec.ts`.
5. **Mastra #11531 is NOT fixed for ordinary tools, and `withSelfContainedResume`
   was deliberately not built.** The continuation carries `tool-output-available`
   with **no** preceding `tool-input-available` — asserted on the bytes. It does
   not break this application, because `useChat` keeps the assistant message
   across both requests (§4.8.57), so the tool part is already in client state.
   **What stage 5 must not do is resume from an empty transcript.** The
   continuation also carries no `start` chunk (`agent-Dj30gJa3.js:25752`), so a
   selection resume merges into the message on screen exactly as an approval one
   does.
6. **`context.agent.suspend`, not top-level — and do not annotate the second
   parameter.** `ToolExecutionContext` nests both `suspend` and `resumeData`
   under `agent` (`dist/tools/types.d.ts:146-160, 454-478`); the runtime builds
   them flat and the `Tool` constructor normalises before `execute` sees them
   (`tool-qGw4ZhYO.js:614-631`). Annotating `context` as a bare
   `ToolExecutionContext` widens both to `unknown` and the whole function fails
   to assign, with an error that names the context rather than the annotation.
   Leave both parameters uninferred and let `suspendSchema`/`resumeSchema` type
   them. Related: **Mastra validates `resumeData` against `resumeSchema` before
   `execute` runs**, so a malformed answer is an error object and the body never
   sees it — which is what lets stage 3 treat "an option id that was never
   offered" as a validation failure rather than something the tool must police.
7. **Off is absence, never a null object.** `SUPPLY_PROVIDER=off` resolves to
   `TravelAgentDeps.supplySource === undefined`, so the tools are never built.
   The plan's `createNullSupplySource()` is **not built and must not be**: it
   would still produce tools, which still enter the set, still ship their JSON
   Schema on every turn, and still make the prompt claim a capability the
   deployment lacks (§4.6.13). `travel.agent.spec.ts` → *the supply switch* is
   the guard, and it was **proven to fail** when the switch is eroded.
8. **The supply sentence was pulled forward into `renderToolGuidance` from stage
   3**, because the byte-identity spec compares the generated prompt and the
   sentence has to exist for that spec to guard anything. It gates on a
   `search_stays` id being present, never on configuration — the same correction
   `hasMaps` already carries (§4.6.47). And the Honesty block's "never claim to
   have checked prices or availability" is now **conditional**, because
   `search_stays` does check both: with supply on it becomes "never claim to have
   booked anything anywhere" plus a sentence saying the catalogue is simulated.
   **That is the third time a line in that block became a lie when a tool
   shipped** (§4.6.75, and `save_trip` in stage 5), so it is now a pattern in the
   code rather than a thing to remember.
9. **`capabilities` on `GET /agent/status` is read from configuration**, so
   `AgentService.getStatus` stays synchronous and injects no loader. Deriving
   `maps` from the resolved MCP tool set would be more accurate and would, on a
   cold process, spawn `npx -y @mapbox/mcp-server` and wait for a registry
   download (§4.6.15) — a client polling status at boot would pay minutes for a
   boolean. The cost is stated in `04-api-contract.md` §6.1: a configured token
   whose server later fails still reports `true`. Both fields are required, so a
   client cannot confuse "off" with "an older server". **The frontend now calls
   this route** — `useAgentStatus` in `features/chat/hooks/` — and renders
   nothing from it until stage 5.
10. **`search_stays` is in `ToolResultShieldProcessor`'s trusted allowlist, with
    the clause that removes it again.** It is first-party *today*: a seeded
    simulation running in-process. The moment `SupplySource` is bound to a real
    provider, option names and highlights become third-party text rendered into
    cards and read by the model, and `TRAVEL_SUPPLY_TOOL_IDS` must come **out**
    of that set. Written at the allowlist itself, because that is the line the
    swap has to touch.
11. **Two static boundary specs were written before the code they guard**, which
    is the only ordering that works: `supply-boundaries.spec.ts` forbids
    `Math.random` anywhere under `mcp/travel-supply/` and forbids anything
    outside that directory from importing `travel-supply/simulation/`. Both were
    proven to fail. **Each had a defect its negative control found**: the
    `Math.random` scan first reported *its own test name*, so it now excludes
    `__tests__`; and the import scan first matched `from '…'` only, so a
    side-effect `import '…'` walked straight past it — it now matches the
    specifier, covering all four spellings. A boundary check that knows one of
    four spellings is one that will one day be green for the wrong reason.
12. **`npm test` loads the same `.env` as development, and an assertion forgot
    it.** A spec asserting `capabilities.maps === false` — on the reasoning that
    the suite has no Mapbox *server* — failed on a machine with a token
    configured. It compares against `loadConfiguration()` now. `test-app.ts`
    already said this in prose about `mcpTools`; it is worth restating, because a
    test whose result depends on whose laptop it runs on is worse than no test.
13. **The suite is 528 unit + 213 e2e = 741 specs**, green on 2026-08-23.
    `openapi.json` is unchanged at **23 paths / 30 operations** — stage 0 adds no
    route, only a response field — and both export scripts were run. The
    pre-existing `tsc` error count (§4.6.8) is still **12**, in the same six
    files; it briefly reached 39 because `Tool.execute` is optional and every
    direct call site is a narrowing error, which one helper fixed.
    `verify:mcp-server` still passes.

Facts stage 1 settled:

14. ~~**The provider is *still* not bound, and that is now a decision.**~~
    **Bound in stage 3** (§4.10.36) — the marker below pointed at exactly that
    commit and it has landed, so `config.supply.seed` now has a production
    reader. The reasoning is kept because it is why the delay was right:
    `mastra.provider.ts` passed `supplySource: undefined` on both settings, and
    its forward marker was retargeted from stage 1 to **stage 3**. The reason is
    mechanical: `travel.agent.ts` builds the tools with `selection: 'suspend'`
    the moment a source exists, and `SUPPLY_PROVIDER` defaults to `simulated` —
    so binding one before `POST /agent/chat/resume` exists ships an agent that
    pauses a real chat turn with nothing able to answer it, on every developer's
    machine. Stage 2 reaches the source *directly* over stdio, where returning is
    the only option anyway, so nothing before stage 3 needs the wiring.
    **Consequence: `config.supply.seed` still has no production reader** — read
    only by specs. Do not "fix" that.
15. **The option id is the only channel through which a destination survives a
    round trip**, and the format is therefore load-bearing:
    `stay_<destinationId>_<nn>` (`act_` for activities), parsed by splitting on
    underscores. `checkAvailability` receives `{ optionId, checkIn, nights }` and
    nothing else, so an id that cannot be parsed back is an option the traveller
    can pick and the server can never find again. **A destination id may not
    contain `_`**, which its Zod pattern enforces and a spec proves by adding one.
    Nothing else goes in the id: it is persisted in the suspend payload, in
    `mastra_workflow_snapshot`, and from stage 4 in `bookings.option_id`.
16. **`over_budget` is a property of the question, not of the option**, and this
    is what makes resume possible at all. `quote.ts` produces only
    `available | minimum_stay | sold_out`; the budget overlay is applied by
    `searchStays` afterwards. `AvailabilityQuery` carries no budget, so
    `checkAvailability` returns the intrinsic value **at the identical price** —
    folding the budget into the quote would leave a re-check unable to reproduce
    a search result. A spec asserts the asymmetry in both directions.
17. **A price cannot move while the traveller is choosing, and that is
    engineered rather than lucky.** The only clock-dependent term in the model is
    the lead-time band, and `simulation/calendar.ts` quantises it to **whole UTC
    midnights** — so a search at 09:00 and a re-check at 09:40 quote the same
    number, while one a week later legitimately differs. That quantisation is
    what turns stage 3's re-check on resume into a confirmation rather than a
    lottery. Nothing under `simulation/` may read the wall clock; a static scan
    in `supply-boundaries.spec.ts` enforces it, beside the `Math.random` one.
18. **The stream-derivation contract is the determinism story, and two of its
    keys are decisions.** Inventory is keyed **per property**
    (`[seed,'stay',destinationId,index]`), not per destination — a
    per-destination stream makes every property's values depend on how many draws
    the ones before it happened to make, so adding a name template shifts the
    whole catalogue silently, and an id-only lookup becomes impossible. The quote
    key is **exactly the `AvailabilityQuery`**, so a search and a re-check cannot
    construct different streams. Parts are joined with **NUL**: under `':'`,
    `['a:b','c']` and `['a','b:c']` hash to the same seed (measured, both
    `2968388856`), and two different queries would share a price stream.
19. **The catalogue quotes in EUR and ignores `SupplyContext.currency`.** The
    bands are euro-denominated; stamping a requested code onto them would put a
    figure on a card wrong by two orders of magnitude, and converting is
    `convert_currency`'s job against a real central bank. A spec pins that a
    context asking for RSD still returns `EUR`. A real provider binding would
    honour the field.
20. **The imperfect option is a ranking rule, not a roll — and it has two
    regimes.** With a budget and **three or more** clean options, the last slot is
    reserved for the best flagged one, so a tight budget reliably produces the
    card the agent has to explain. With too few clean options the list is
    *filled* from the flagged buckets instead, because four cards with an
    explanation beat two cards and silence. Both regimes are specs; the first
    draft tested only one and used a Rome budget (€60) that exercises the other.
21. **`hold` and `book` return `null` and there is no memory store**, against
    this plan's stage-1 text and in agreement with stage 4's own file list.
    Nothing calls either — `TRAVEL_SUPPLY_TOOL_IDS` holds one id — and an
    interface with no second binding is speculative structure. A spec pins that
    neither throws.
22. **`createSimulatedSupplySource({ seed })` takes no clock**, though plan 05
    and stage 0's own doc comment both promised `(seed, clock)`.
    `SupplyContext.now` carries it per call. An object parameter, so stage 4 can
    inject a `BookingStore` without renaming call sites.
23. **Two spec-design lessons, both from specs that failed for the right
    reason.** A max-radius assertion **cannot** catch the missing `cos(lat)`
    divisor: the bug makes offsets *smaller*, so the maximum moved 797 m → 790 m
    while every district was squashed into an ellipse — the detectable quantity
    is the east/north extent *ratio* (1.00–1.03 correct, **0.69 at Vienna**
    without it, worse the further north). And a correlation must be measured in
    the group it was applied to: rating-versus-price pooled across cities and
    kinds shows nothing, because the tilt is applied within one kind's band in
    one city; regrouped it is 3.875 vs 4.098 over 1 054 pairs.
24. **The normaliser's kept-alphabet allowlist ate Greek, and the failure was
    total rather than partial.** `Αθήνα` reduced to the empty string, claimed the
    empty key, and every unrecognised query then resolved to *Athens*. Found by
    the spec asserting an uncovered name resolves to nothing. Greek is in the set
    now and an empty key is refused outright — a guard that is currently
    unreachable and kept anyway, the same shape as `parseStoredItinerary`'s null
    branch (§4.6.58). Resolution is otherwise **exact after normalisation, with
    no fuzzy matching**: `Nišville` must not become Niš.
25. **The suite is 639 unit + 213 e2e = 852 specs**, green on 2026-08-23 — 111
    new unit specs. `openapi.json` is unchanged at **23 paths / 30 operations**;
    stage 1 adds no route, so neither export script was run. The pre-existing
    `tsc` error count (§4.6.8) is still **12**. **`npm run lint` was already red
    on `main`** from a stage-0 leftover (`poisoned-supply.spec.ts`, an `async`
    test with no `await`) and was fixed here — a gate that is already failing
    cannot show what a stage broke.

Facts stage 2 settled:

26. **The second custom MCP server exists, and building it is what turned
    ADR-0003 from an anecdote into a pattern.** `travel-supply` advertises five
    tools, two static resources, one resource template with per-booking
    enumeration, and one prompt, over its own stdio entry point
    (`npm run mcp:travel-supply`), proven by `npm run verify:supply-server` and
    by an in-process SDK `Client` in `travel-supply.server.spec.ts`. **Both of
    the findings that shaped the first server reappeared unchanged**, which is
    the actual evidence: `new MCPServer({ id })` still throws in CommonJS (so the
    id goes through `setId()`), and a resource template still publishes nothing
    readable unless `listResources` enumerates it (§4.6.23, §4.6.56). Neither was
    about profiles.
27. **`structuredContent` exists only for a tool that declares an
    `outputSchema`** (`@mastra/mcp/dist/index.js:35267-35297`); without one,
    `tools/call` answers `JSON.stringify(result)` in a text block. This is the
    stage's most portable finding, because it changes how a verifier must be
    written — `verify-mcp-server.ts` reads `structuredContent` for
    `get_traveler_profile`, so `verify-supply-server.ts` written by copying it
    would have reported every *search* as having answered nothing. The rule it
    produced is now in the code: **a tool that may suspend declares no
    `outputSchema`**, because Mastra's validation bypass holds only while such a
    tool returns `undefined` (§4.10.4). So the two searches declare none and the
    other three do. Related, from the same read: `tools/list` reads only
    `parameters`, `outputSchema` and `mcp.annotations` (`:35131-35141`) and
    **ignores `suspendSchema` entirely**, so advertising a suspending tool over
    MCP is safe.
28. **`MCPServer` forwards `mcp.annotations`** (`:35139-35140`), discharging plan
    05 §5's `[verify at install]`. Asserted twice — in the in-memory spec and on
    the wire by the verifier, 5/5 tools. They are the spec's risk vocabulary, so
    a field that silently stopped being forwarded would cost a client that
    vocabulary with nothing failing anywhere.
29. **The memory booking store came forward from stage 4, and that was a
    deliberate trade.** Stage 1 had left `hold`/`book` returning `null`; stage 2
    needed a working `create_booking` to reproduce the §4.6.39 pair of evidence
    on a second server — `requireApproval: true` declared, and the write going
    through **ungated** over `tools/call`, because that handler never reads the
    field. `BookingStore` + `createMemoryBookingStore` are pure in-memory and are
    injected through the `SimulatedSupplyOptions` slot stage 1 had already
    written the comment for. **Stage 4 is correspondingly smaller**: it adds
    `createUserBookingStore`, the `bookings` table and the REST, not the
    interface.
30. **Expiry is lazy and is *written back*, not recomputed.** A hold becomes
    `expired` at the moment somebody reads it — `read`, `list` and
    `findActiveHold` all settle first — and the transition is stored, so two
    reads at different clocks cannot disagree about one row. A lapsed hold is
    **reported** rather than omitted (`SupplyReservation.status` gained
    `expired`; `cancelled` was not added, because it has no writer until stage
    4's `DELETE`). `confirm` re-settles before confirming, so a lapsed hold is
    never quietly booked at a price that has moved. Time is a parameter
    throughout, which is what lets a spec cross the fifteen-minute window by
    arithmetic and what will let stage 4 evaluate the identical rule inside
    `SELECT … FOR UPDATE`.
31. **`tool-context.ts` and `elicitation.ts` moved to `src/mcp/`**, with
    `ELICITATION_TIMEOUT_MS` and `MCP_INSPECTOR_PACKAGE` joining
    `mcp.constants.ts`. Neither was ever profile-specific. `confirmWrite` gained
    an optional fourth parameter for the checkbox label, defaulted to what the
    profile tools already sent, so no form anybody has seen changed — and
    `verify:mcp-server` passing unchanged afterwards is the regression evidence.
32. **The Honesty block became a lie for the fourth time, and was fixed in the
    same commit as the tools.** "Never claim to have booked anything anywhere"
    was true until `create_booking` existed; with it in the set, an agent obeying
    that sentence cannot tell a traveller their booking was made. The
    replacement holds both halves — the record is real, and it reserves nothing
    with anybody. This is now four instances (§4.6.75, `save_trip` in plan 03
    stage 5, `search_stays` in stage 0, `create_booking` here), so the pattern
    should be read as a rule: **a line in that block becomes false the moment a
    tool ships, and it is repeated to users verbatim**, because the prompt tells
    the agent to answer capability questions from it.
33. **A `const` arrow declared below a `return` is never initialised, and the
    never-throw wrapper hid it.** Three failure helpers in `travel-supply.tools.ts`
    were written that way, where their neighbours are hoisted `function`
    declarations — so every failure path threw `Cannot access
    'reservationFailure' before initialization`, which Mastra turned into an
    `isError` result rather than an exception. Invisible on the happy path; the
    two specs that caught it are the ones exercising a *failure*, which are
    exactly the specs easiest to leave out.
34. **The stdio closure spec is now `mcp/__tests__/stdio-entrypoints.spec.ts`**
    and is a `describe.each` over both entry points. It pins
    `user-booking-store.ts` — a file stage 4 will create — as **forbidden** in
    the supply closure. Its `config/` rule is also why `DEMO_SUPPLY_SEED` is a
    written-down constant rather than `config.supply.seed`: a subprocess that
    opens no connection and boots no container has no legitimate route to
    validated configuration, and `process-env-boundary.spec.ts` closes the other
    door.
35. **The suite is 698 unit + 213 e2e = 911 specs**, green on 2026-08-24 — 59 new
    unit specs, and the e2e count is **unchanged**, because stage 2 adds no
    route. `openapi.json` is unchanged at **23 paths / 30 operations**, so
    neither export script was run. The pre-existing `tsc` error count (§4.6.8) is
    still **12**. `verify:mcp-server` and `verify:supply-server` both pass. Stage
    2 added **no npm dependency** — the Inspector stays an `npx` pin and must
    never become a devDependency (§4.6.29).

Facts stage 3 settled:

36. **The supply source is bound, and from this commit a stay search pauses a
    real chat turn.** `mastra.provider.ts` builds
    `createSimulatedSupplySource({ seed: config.supply.seed })` when
    `SUPPLY_PROVIDER` is `simulated`, which is the default — so §4.10.14's
    forward marker is discharged and the seed has a production reader at last.
    **The browser cannot answer one of these until stage 5**, so a suspended turn
    renders as a tool call frozen at `input-available` there. That was accepted
    rather than solved: this stage's live-turn DoD needs the production path.
    Work on the chat with `SUPPLY_PROVIDER=off` or the `?stream=` fixtures until
    stage 5.
37. **Three of stage 3's seven planned tasks were already done**, by stages 0 and
    2 pulling work forward — the shield allowlist, the prompt's supply sentence
    and Honesty block, and the DoD's shield spec. Worth recording because a
    session reading the plan's task list will otherwise redo them. What stage 3
    actually built is the bind, two tool fixes, two services, two routes, the
    e2e, and the documents.
38. **`checkAvailability` returns a sold-out option rather than `null`, and the
    resume branch had been reading it wrong since stage 2.** `null` means only
    "this id cannot be parsed"; a parseable id comes back **re-quoted, including
    `sold_out`**. So `if (!option)` accepted a sold-out room as the traveller's
    confirmed choice, and stage 4's `create_booking` would have received it. Now
    `option === null || option.availability !== 'available'`. **Stage 1's
    departure 10 and this document both warned about it, which is why it was
    found on day one rather than in stage 4** — that is what the warnings are
    for. A second defect sat behind it: the failure branch returned no options
    where the agent is instructed to "offer the remaining ones", and
    `toModelOutput` ignored them anyway, so the agent could neither see nor offer
    them. `gone()` now re-searches and filters out the chosen id.
39. **There is no `ResumeService`, because the shareable part is smaller than the
    plan assumed.** What an approval and a selection genuinely have in common is
    only the *finding* — prove the thread is the caller's, query storage with the
    resource id from the JWT, sort newest-first — so that is
    `SuspendedRunsService.list()`, and each family keeps its own predicate.
    **The predicates must not be merged**: `args` and `suspendPayload` are
    mutually exclusive (§4.10.3), so a shared one silently skips every selection.
    Both predicates lead with `requiresApproval` for that reason, and both say so
    at the line.
40. **A suspended tool's `resumeSchema` is looked up in a static registry, never
    through `agent.listTools()`.** That call resolves the agent's *dynamic*
    `tools` function, which awaits `loadMcpTools()` — so on a cold process a
    resume request would spawn `npx -y @mapbox/mcp-server` and wait for a
    registry download before it could reject a malformed body (§4.6.15), the same
    cost that made `capabilities.maps` read configuration (§4.10.9).
    `travel-supply/selection.ts` is the registry, and it is *more* correct as
    well as cheaper: only tools this project wrote can suspend, so it can only
    find right answers. It is a **`Map`, not an object literal**, because the key
    comes from a stored snapshot — measured, `literal['constructor']`,
    `['toString']`, `['__proto__']` and `['hasOwnProperty']` are all truthy and
    all four are `undefined` on a `Map`.
41. **`resumeData` is validated twice, against two different things, and the
    second has no framework equivalent.** Against the paused tool's
    `resumeSchema` — looked up by the tool name **from the snapshot**, never from
    the request, so a client cannot choose which schema judges its body — and
    against the option ids the run actually offered. Both run *before*
    `resumeStream`, which is the only reason either can be an error envelope:
    Mastra's own `resumeSchema` check happens inside the resumed run, past
    `writeHead`, where `AllExceptionsFilter` returns early on `headersSent`
    (§4.5.17), so it arrives as an error object buried in a tool result instead.
42. **`pending-selection` answers 200 with `{ pending: null }`, not the plan's
    404**, matching `pending-approval`: one question, one response shape
    (§4.5.28). And **another traveller gets 403, not the plan's 404** —
    `requireOwned` proves thread ownership before the run is looked up, and has
    answered 403 for someone else's thread since phase 2. The unexpressibility
    claim still holds and is simply the inner of the two checks.
43. **Live, 2026-08-25, `google/gemini-3.6-flash`, two turns exactly as
    budgeted.** The real model called `get_weather_forecast` and then
    `search_stays` unprompted, and the provider **accepted the input schema** —
    which discharges risk 4 and is the §4.6.69 failure class no mock can see. The
    suspend stream **ends on `data-tool-call-suspended` with no `finish`**,
    because the turn has not finished. The catalogue produced the deliberate
    imperfect option live: a fourth card flagged `over_budget` with *"140 EUR a
    night, above the 90 EUR you mentioned."* (§4.10.20). The continuation carried
    **no `start` chunk** and opened on `tool-output-available` with no preceding
    `tool-input-available` — §4.10.5 confirmed on a live pipeline. And the agent
    volunteered that the catalogue is simulated and that a booking reserves
    nothing, unprompted and in Serbian, which is the rewritten Honesty block
    (§4.10.32) working on the first live turn that could exercise it. Full
    sequences are in the plan's stage 3 block and Appendix B.
44. **No `data-*` part is persisted, confirmed in SQL rather than inferred** —
    `data-tool-call-suspended` appears in **zero** `mastra_messages` rows for a
    conversation that had just streamed it. So `GET …/pending-selection` is the
    *only* source for a reloaded page, not a convenience. One nuance the same
    query produced: once the selection **is** answered the tool part reaches
    `state: "result"` normally, so the frozen `input-available` is a property of
    the pending window alone — a sharper claim than the one first written into
    `04-api-contract.md` §6.10, corrected in the same commit.
45. **`search_activities` multi-select is CUT**, this stage's named cut-first
    item, with the owner's agreement. Activities return as an ordinary tool
    result and the agent proposes them in prose. `SelectionContract.chosenIds`
    returns an **array** anyway, so multi-select is a second registry entry
    rather than a change to the service that consumes it. The thesis sentence is
    in the plan's stage 3 departure 8.
46. **The suite is 714 unit + 233 e2e = 947 specs**, green on 2026-08-25 — 16 new
    unit and 20 new e2e. `openapi.json` is now **25 paths / 32 operations** and
    both export scripts were run. The pre-existing `tsc` error count (§4.6.8) is
    still **12**, in the same six files. `verify:supply-server` still passes,
    which matters because the tool fixes in §4.10.38 touched a definition the MCP
    server shares — including its `search_stays returns instead of suspending`
    check, a regression that would hang rather than fail. Stage 3 added **no npm
    dependency**.

Facts stage 4 settled:

47. **Task 4 of the plan was already built, and so was task 3's interface** — the
    third stage running to find its own task list overstated. `hold_option` and
    `create_booking` have been in the agent's tool set since stage 2, gated
    correctly; `book()` already confirmed a live hold rather than double-booking;
    `BookingStore` was fully specified in stage 2 down to naming
    `createUserBookingStore(bookingsService)`. What was missing was the **store
    binding**: with `bookingStore` undefined both tools answered `null`, so the
    agent told every traveller "nothing was reserved". Read a stage's departure
    block before its task list on this plan — it has been right three times.
48. **Expiry is one conditional `UPDATE`, not `SELECT … FOR UPDATE`**, departing
    from the plan in the stronger direction. A single set-based statement decides
    and writes at once, so there is no window for a row lock to protect and no
    lock is held across application logic — which the `FOR UPDATE` shape would
    have taken on every read of a list. `expireDueHolds` runs at the head of
    every read path and is idempotent; `transition` names the status it expects
    to move **from**, so two concurrent approvals of one hold yield exactly one
    confirmation and the loser gets `null`. An e2e drives that race. **The
    transition is written back rather than computed on the way out**, which is
    what stops two readers disagreeing about whether a hold was live.
49. **The trip link is per binding — the third application of the ADR-0003
    pattern.** `create_booking` takes `tripId` only when
    `createTravelSupplyTools` is given a `TripLinkVerifier`, and that verifier's
    presence does two things at once: it puts the field in the input schema *and*
    performs the check. Over MCP there is none, so the field does not exist and
    the question cannot be asked — which resolves `ReserveOptionInputSchema`'s own
    objection that an input the server accepts and ignores is worse than an
    absent one. So one tool name advertises two input schemas depending on where
    it is reached from, exactly as `search_stays` suspends in-process and returns
    over MCP. **Checked twice**, deliberately: the tool first, so it can name the
    trip as the problem instead of letting `NOT_RESERVED` guess a wrong cause,
    and `BookingsService` again because it writes the row.
50. **No `kind` column, and `cancelled` arrives only now** — the same rule
    applied in both directions. The plan's DDL has `kind enum(stay|activity)`,
    but a reservation carries a `StayOption` and activities are not bookable, so
    a one-value enum is the speculative structure this repository refuses. That
    is the identical test which kept `cancelled` **out** of the supply status
    union since stage 2, and `DELETE /bookings/{id}` is the writer that finally
    admits it. `total_amount` is `integer` rather than the plan's `numeric`,
    because the catalogue quotes whole euros by construction.
51. **`traveler://trips/{id}` does NOT gain a bookings array** — plan task 5,
    cut, and the reason is this repository's own rule rather than budget. Over
    stdio, the only transport either custom server has, the demo booking store
    forces `tripId` to null because that process has no caller — so the array
    would be empty on every read a client could make, which is exactly the
    "advertised capability that always fails" §4.6.25 and §4.6.56 exist to
    prevent. It would also make the *profile* server import from the *supply*
    module. The link is not lost: `GET /bookings` carries `tripId`.
52. **`createTestApp`'s `supplySource` now also accepts a factory**, because a
    source that wants the real booking store needs `BookingsService` and only the
    container has one — the same chicken-and-egg §4.5.32 records. The value form
    still means "a source with no store", which is right for every spec that is
    not about booking. Found the way it should be: `agent-booking.e2e-spec.ts`
    failed with an approved call and no row.
53. **The scope classifier refused a booking request, and the eval set cannot
    see it.** The first live turn — *"Rezerviši mi Backpackers Hostel u
    Lisabonu, id stay_lisbon_01, od 10. oktobra 2026…"* — was classified
    **`out_of_scope`** and never reached the chat model. Rephrased with the trip
    named first it passed and worked. A bare imperative carrying a raw option id
    apparently does not read as travel. `scope-eval-set.ts` was written in plan
    02 and holds **no booking or selection phrasings at all**, so the 29/30 in
    §4.5.54 says nothing about this class of turn. **Owed to stage 6**: add
    supply-shaped cases before that figure is cited for phase 5.
54. **Live, 2026-08-25: the gate holds, proven on both sides of the answer.** The
    real model called `check_availability` then `create_booking`, which suspended
    with `tool-approval-request`; `GET /bookings` returned **zero rows while the
    approval was pending**, and one `confirmed` row after it — Backpackers
    Hostel, 81 EUR, snapshot intact with the ranking fields dropped. `DELETE`
    answered 204 and the row came back **`cancelled`, not absent**. The agent
    volunteered that the booking is only a record in the traveller's account and
    that nothing was reserved with the hostel — the Honesty block (§4.10.32) on
    the first live turn that could exercise its booking half.
55. **The suite is 720 unit + 255 e2e = 975 specs**, green on 2026-08-25 — 6 new
    unit and 22 new e2e. `openapi.json` is now **27 paths / 35 operations** (not
    the plan's 28/35: three routes, two paths) and both export scripts were run.
    The pre-existing `tsc` error count (§4.6.8) is still **12**.
    `verify:supply-server` passes. Stage 4 added **no npm dependency** — the lazy
    expiry is why `@nestjs/schedule` is still absent.

Facts stage 5a settled:

56. **Stage 5 is split into 5a (selection) and 5b (bookings)**, with the owner's
    agreement — it was the largest stage in the phase and risk 6 names that
    shape. 5a stands alone: after it **both human-control primitives are on
    screen**, which is the phase's thesis claim rendered rather than asserted.
57. **A selection card is driven by the *data* part; an approval by the *tool*
    part. They are mirror images and `06` §14.11 is the law.** An approval
    mutates the tool part to `approval-requested`, so one predicate covers it and
    it survives a reload. A suspend mutates nothing — `ai@6` has no `suspended`
    tool state — so the payload lives only on `data-tool-call-suspended`, which a
    history read drops. `withPendingSelection` therefore **synthesises that same
    part** from `GET …/pending-selection`, so there is one render branch rather
    than two sources as the plan had it. Its `runId` is `""`, and answering a
    rehydrated card live is what proved nothing reads it back.
58. **Suppressing the suspended tool part is what actually ends the hang**, and it
    needed a helper nobody planned. Left alone the call renders as a running
    `ToolCard` *underneath* the cards and keeps `activityPhase` at `"gathering"`
    — the permanent-shimmer failure §4.8.104 was fixed for, by a different route.
    `features/chat/lib/suspendedParts.ts` (`suspendedCalls(message)` → a `Map`)
    serves three consumers, and must be computed **once per message**: both
    callers loop over the same array. **Answered state is read off the tool's own
    output**, because the server may confirm a different option from the one
    clicked if that one has gone while the traveller decided.
59. **The choice-card already existed in the registry, and reading the installed
    source is what found it.** `radio-group` was not installed (it is now, at
    **zero** dependency cost — pure source over `@base-ui/react`), and its item is
    a 16 px circle rather than a card. The card is `FieldLabel > Field`:
    `ui/field.tsx` carries `has-[>[data-slot=field]]:border` and
    `has-data-checked:bg-primary/5`, so the surface **and** the "chosen card
    stays marked" requirement are free. A `cn()` ternary would have duplicated
    working CSS and broken two styling rules. The general rule the `shadcn` skill
    already states and this confirms: **the registry source is the API; the
    skill's rule list is a summary.**
60. **Fixtures are recorded from the wire at zero quota, by a spec that also
    asserts them.** `backend/test/selection-wire.e2e-spec.ts` drives the real tool
    through the real `toAISdkStream` with a mock model and writes the frontend
    fixture under `RECORD_WIRE=1`; its six assertions run always, so a backend
    change reddens *there* rather than rotting a fixture silently. That is the
    standing answer to §4.8.46, where a hand-written approval fixture had never
    worked because nothing compared it to the wire.
61. **`frontend-design`'s premise does not apply inside a finished design
    system**, and `07-agent-skills.md` §4 now has a row for it — the table had
    none. Its "distinctive palette, take an aesthetic risk" instruction would
    produce a card that looks foreign in its own bubble. What survives is the
    copy discipline (an action keeps its name through the flow: *Choose this* →
    *Chosen*) and the quality floor.
62. **Verified live on 2026-08-25 with four turns, in a browser rather than by a
    harness.** Search → cards → choose → the continuation merging into the same
    bubble; then a second conversation left **unanswered** and reloaded, which
    restored all four options from `pending-selection` with **no "Gathering
    data…" and no running tool card**, and the rehydrated card then resumed. A
    reloaded *answered* selection degrades honestly instead: two finished tool
    cards and the agent's prose naming what was chosen. Phase total **8 live turns
    of ≤ 12**.
63. **A brief "Thinking…" appears under the cards before the response body
    closes.** A suspend's stream ends on the data part with **no `finish`**, so
    `useChat` is still `streaming` for a moment after the cards paint and
    `activityPhase` falls through to `"thinking"` — the same fallthrough a
    pending approval has had since phase 4. It clears within a second. Recorded
    rather than fixed: making it `null` would change settled approval behaviour
    to suit a state nobody sees for long.
64. **The frontend suite is 8 files / 56 specs**, green on 2026-08-25, up from
    7/40. The suppression guard was **proven to fail** by deleting it. Stage 5a
    added **no npm dependency** and no backend change; `openapi.json` is
    unchanged at 27 paths / 35 operations.

Facts stage 5b settled:

65. **`GET /bookings` did not carry the city, and a booking list is the one place
    that needs it.** A row read "Backpackers Hostel, Baixa" and never said
    Lisbon. `option_snapshot` stores the whole `StayOption`, which carries
    `destinationName`, so it is one more `->>` projection — the same
    derived-in-SQL pattern the other three use. It is deliberately **not** on the
    card projection: a card is rendered inside a conversation that has just named
    the destination, and everything on `StayOptionCardSchema` is paid for twice
    (the run snapshot and the transcript). `openapi.json` stays 27 / 35.
66. **A booking is an interval, and the card's structure says so** — `06` §14.12.
    The first version stated it as text and read as a form field; the rebuilt one
    puts the span in the middle, two dated anchors with the nights on the rule
    between them. Same move as `TripCard`'s day strip: encode the shape rather
    than describe it. Check-out is **derived at the edge in UTC**, because
    `checkIn` is a calendar day and local-time arithmetic shows the wrong night
    west of Greenwich.
67. **Exactly one thing is accented — a hold counting down — and that was settled
    by looking rather than by reasoning.** `confirmed` was a solid `default`
    badge at first and pulled harder than the ticking clock beside it, inverting
    the point of the page. All statuses are quiet now; only a live hold is
    coloured.
68. **The countdown refetches and never relabels**, which is the design's spine.
    Expiry is not a client fact: the server settles a lapsed hold *as it answers
    a read*, so the client's whole job is to notice and `useLapsedHoldRefresh`
    invalidates once for the page. Past the deadline the row falls back to a
    plain **Held** badge — the last thing the server actually said — which also
    stops it going blank if a server clock runs behind a browser's. **Verified
    live to the second**: `Held — 1 sec left` at one sample, **Expired** at the
    next, no intermediate state.
69. **`useRetryCountdown` could not be reused, and the reason generalises.** It
    is imperative and decrements a *duration* from a trigger, which drifts and
    comes back wrong from a backgrounded tab. Anything with an **absolute
    deadline** must derive `deadline − now` from the real clock instead:
    `useNow` ticks once for the page and each row derives during render.
70. **`?stream=booking` was not built**, against the plan. `create_booking`
    renders through `ApprovalCard`, which has had `?stream=approval` since phase
    4 stage 4 and needs only a different tool name in the same shape — a third
    fixture for a component already covered is one nobody opens. The booking flow
    itself is proved by stage 4's live run and `agent-booking.e2e-spec.ts`.
71. **The nav entry is gated but the route is not.** `useAgentCapabilities().supply`
    filters the sidebar item; the route stays registered whatever the capability
    says, because a 404 would turn a bookmark into a dead link while the page
    degrades correctly on its own. Verified: with `SUPPLY_PROVIDER=off` the
    sidebar reads **Chat, Trips, Profile** and nothing else.
72. **`frontend-design`'s standing changed, and §4 of `07-agent-skills.md` now
    splits it by axis rather than by screen.** Palette and type are settled and a
    component must not invent its own; **structure, hierarchy and the signature
    element are open**, and the owner asked for the skill on those (2026-08-26).
    Its writing discipline and quality floor apply everywhere. §14.11 and §14.12
    are the worked examples.
73. **The frontend suite is 9 files / 70 specs**, green on 2026-08-26. The
    round-up rule was **proven to fail** by rounding down. **`ChatPage` is
    101.80 kB gzip**, up from 97 kB before phase 5 — **+4.8 KB** for the whole
    selection feature against a 15 KB budget; `BookingsPage` is 1.35 kB gzip.
    Stage 5b spent **zero model turns**, so the phase total stays **8 of ≤ 12**,
    and added **no npm dependency**.
74. **`Empty` centres itself only if the page lets it, and `TripsPage` had been
    shipped since plan 04 stage 5 without doing so.** The registry gives it
    `flex-1 … justify-center`, which is inert unless every element between it and
    the shell's bounded height is a flex column that grows — and the page-level
    scroll container both pages used (`min-h-0 flex-1 … overflow-y-auto`) is a
    *block* box. So the state took its content height and sat at the top of a
    blank page, which reads as a list that failed to load. Reported by the owner
    on the bookings page; measured on both (empty 286 px at the top of a 704 px
    scroller → filling it) and fixed on both, at no cost to the populated case,
    which stayed at its own 129 px. **Another §4.8.49a: `tsc`, ESLint, 70 specs
    and the build were all green throughout, because the markup, the classes and
    the composition were each individually correct.** Rule in §13.2, and it is
    page-level only — an `Empty` inside a tab panel or a card is centred in that
    region, which is why `ProfilePage` is deliberately untouched.
75. **A skeleton is a copy of the card, and the copy is measured rather than
    eyeballed.** `BookingCardSkeleton` was left behind when `BookingCard` was
    rebuilt around its span and still mirrored the old `CardHeader`/`CardContent`
    shape — **173 px against the card's 187**, a 56 px jump across a four-row
    list, which is exactly the reflow §13.1 exists to prevent. Two rules came out
    of fixing it, both now in `06` §13.1. **Everything that does not depend on
    the data is drawn for real** — the ring, the two rules around the span panel,
    its tinted ground, the dot–rule–dot connector — because those are identical
    for every row, so a grey block in their place is *less* accurate and loses
    the silhouette. And **each placeholder is sized to the line box it stands
    in**, not to eye: `text-lg` → `h-7`, `text-sm` → `h-5`, an 11 px eyebrow →
    `h-3`. Result 187 px with bands 74 / 61 / 52, identical to the card, verified
    by holding the XHR back and sampling both states (2026-08-26). The corollary
    is a maintenance rule nothing enforces: **a card and its skeleton change in
    the same commit** — a stale one type-checks, lints and passes every spec,
    because it is a valid component describing a layout that no longer exists.

Facts stage 6 settled:

76. **The scope classifier now scores 35/36 = 97.2 %, and the supply gap is
    closed** (2026-08-26, `google/gemini-3.5-flash-lite`): in scope **19/19**,
    out of scope **11/11**, borderline 4/5→**5/6**, **0 false passes**, 1 false
    refusal, language 12/12. The one failure is `Koliko košta iPhone u
    Nemačkoj?` — **the same case that failed in the 29/30 run**, so nothing
    regressed. The fix was one line in the classifier's in-scope list naming
    booking, holding and cancelling *and the option identifier explicitly*,
    because "accommodation" was already there and a bare imperative carrying
    `stay_lisbon_01` apparently reads as a technical request. **The
    out-of-scope member of the new band is the load-bearing one** — *"rezerviši
    mi termin kod zubara"* — without which a fix that merely taught the model
    one verb would have scored perfectly while making the guardrail worse.
77. **An eval set written against the capabilities that existed is one that
    expires**, and this is the second instance of that shape after §4.6.60's
    static boundary spec. The set was written in plan 02; phase 5 shipped
    booking tools; the set went on reporting a clean 29/30 for a question nobody
    was asking any more. The figure was never *wrong* — it was answering the
    2026-08-10 product. Recorded in `docs/eval/README.md` §1 as a rule: **when a
    capability ships, the set that measures the guardrail in front of it is part
    of the capability.**
78. **Stage 1's cut-first item was in fact cut, and the thesis must say so.**
    There is no capacity calendar: `simulation/quote.ts` draws `sold_out`
    against a probability scaled by the same demand index that raised the price,
    so **a stay reported as sold out is a seeded roll for that query, not a
    consequence of an earlier traveller having taken the room** — holds do not
    deplete inventory. The sentence to use: *the simulation is faithful about
    pricing dynamics and deliberately not about contention, which is the right
    trade for a demonstration and the wrong one for a benchmark.* In
    `00-project-overview.md` §4.4.
79. **Half of stage 6's written task list was already done — the fifth stage
    running on this plan.** `05-security-model.md` already carried the bookings
    asset row, `create_booking` on boundary 6 and the whole selection-payload
    note; `02-tech-stack.md` §3.10 already had GeoNames, the PRNG and the
    `@nestjs/schedule` reasoning; §5's nine `[verify at install]` markers were
    all reconciled; every stage had its departure block; Appendix A existed.
    That is not luck — it is the working agreement that a document changes in
    the commit that changes the code it describes, paying off at the end of a
    phase instead of leaving a documentation debt nobody remembers the reason
    for. **The corollary for phase 6: read the audit before the task list.**

80. **The demo walk completed on 2026-08-26 at exactly its 4-turn budget, taking
    the phase to 12 of ≤ 12.** Search → cards → choose → the continuation merging
    into the same bubble → *"Rezerviši mi taj smeštaj."* → approval card →
    approve → the row on the bookings page. Two things it proved that no spec
    can: the **bare Serbian booking imperative passed the classifier on the
    production path**, which is §4.10.76's fix verified where it matters rather
    than only in the eval harness; and the gate held on **both sides** for the
    second time in this phase — three rows with no `stay_lisbon_06` while the
    approval was pending, four with it `confirmed` at 420 EUR after. With
    `SUPPLY_PROVIDER=off` the sidebar read **Chat, Trips, Profile** and
    `capabilities.supply` was `false`.
81. **A stored preference can collapse a choice to a non-choice — and the first
    diagnosis of this was wrong, which is the more useful half.** Turn 1 produced
    **one** card rather than four; the snapshot showed `{"kind":"apartment"}`,
    and it was recorded here as a filter *the model volunteered unprompted*,
    with "drop `kind` from the input schema" as the proposed fix. **That was
    wrong.** The demo account's travel profile carries
    `accommodationType: "apartment"`, and the profile is injected into the system
    prompt — so the model was **applying the traveller's stated preference**,
    exactly as phase 2's personalisation is designed to do. Found by reading the
    demo script's own profile table, not by re-running anything.

    What is real is the *interaction*, and it is worth stating because nothing in
    either feature is at fault: **a narrow preference over a small catalogue
    yields a search whose result set is smaller than the card count.** Lisbon
    holds one apartment. The selection mechanism was correct throughout,
    over-budget flag and explanation included — it faithfully offered a choice of
    one. **Further work is therefore in the catalogue or the search, not the
    schema:** widen when a preference-filtered set falls below the card count,
    and say that the preference was relaxed. The lesson for this document: **a
    finding taken from a snapshot without checking what the prompt already said
    can blame the model for obeying.**
82. **The suspend payload is not what a pause costs, which is the opposite of
    what the design assumed.** Plan §5 constrains the payload on the reasoning
    that it is persisted and therefore expensive. Measured: a four-option payload
    is **1 211 bytes, ~266 per card**, against **36 443 bytes** of `agentic-loop`
    run state sampled live while a search was actually paused — so the cards are
    roughly **1 %** of what Mastra writes beside them. The price of pausing is
    dominated by *pausing*. The constraint is still right for prompt tokens and
    for what a client renders; it is not a storage argument.
83. **Two operational traps found while flipping the switch, both Windows-shaped
    and both silent.** `SUPPLY_PROVIDER=off npm run start:dev` **does not reach
    the process** through npm's Windows shim — the variable must go in `.env`.
    And `.env` is not a watched source, so `start:dev` will not restart for it;
    the process must be killed, and killing the npm wrapper leaves the Nest child
    holding port 3000, so the next start dies on `EADDRINUSE` while the *old*
    configuration keeps answering. Both cost a wrong reading of `capabilities`
    before the port was checked.

Facts settled *after* plan 05 closed, by a refactor rather than by a plan:

> Same convention as §4.8.98–107. Phase 5 is closed and phase 6 has no plan, so
> work that belongs to neither keeps its own numbering — the stage log stays an
> honest record of what each stage did.

84. **`src/agent/` groups its controllers and services; `modules/` deliberately
    does not** (2026-08-31, `docs/03-backend-conventions.md` §1). The agent
    directory had **18 files in its root** beside 8 subfolders; it is now
    `controllers/` (3), `services/` (7 plus a barrel) and **8 root files**, each
    a distinct concern — module wiring, the public barrel, `mastra.provider.ts`,
    `request-context.ts`, and the four stream/run-loop files. Nothing else
    changed: no behaviour, no route, no dependency, and `openapi.json` was
    regenerated to a **byte-identical** 27 paths / 35 operations, which is the
    check that proves no controller fell out of `AgentModule`.

    **The reason `modules/` was left flat is the transferable part, and it is a
    near miss.** Grouping there would have moved
    `modules/<feature>/<name>.service.ts` to four path segments, and
    `stdio-entrypoints.spec.ts:218` filters on a regex anchored to **exactly
    three** — so `violations` would come back empty and the spec would **pass
    while enforcing nothing**, disabling an ADR-0003 / hard-rule-4 guard with no
    red test. That spec's own comment (§4.6.60) warns of exactly this decay, one
    layer up; this is the same shape a second time, which makes it a pattern
    rather than an anecdote: **a static guard that encodes a path *shape* is
    disabled by a refactor that changes the shape, and it fails green.** Also
    against the move: seven of the eight modules have exactly one controller.

85. **Two stale document pointers were found on the way, both to a file that
    never existed.** `01-architecture.md` §3 and `adr/0006`'s *Affects* list both
    cited `src/agent/resume.service.ts` — but §4.10.39 records that no
    `ResumeService` was ever built, because the shareable part turned out to be
    only the discovery. Repointed to `services/selections.service.ts`. Worth
    noting because neither could be caught mechanically: a prose path in a
    document is checked by nothing, and both survived the phase-5 document sweep
    (§4.10.79). **Plans 02 and 05 still cite pre-move paths and are deliberately
    left alone** — they are dated records of what each stage built, and this
    entry is the single place that reconciles them.

### 4.11 What phase 6 inherits

The same category as §4.2, §4.7 and §4.9, for the phase that is now next —
*evaluation, measurement, security demonstration, thesis writing*
([`docs/00-project-overview.md`](docs/00-project-overview.md) §6). Phase 6 is
mostly **writing and measuring**, not building, so what it needs is the list of
claims that are already evidenced, the list that are not, and the handful of
constraints that decide what can be measured at all.

**There is no active plan.** A `docs/plans/06-*.md` is written when phase 6
begins, not before (§5.2).

1. **Every number this repository publishes has a protocol beside it, and the
   protocol is the deliverable.** `docs/eval/README.md` is the hand-written
   companion; `native-vs-mcp.md`/`.csv` are **generated** and carry a
   do-not-hand-edit header. Editing one instead of re-running its generator is
   the mistake that header exists to prevent — the numbers would then disagree
   with the script that claims to produce them, which is worse than no numbers.
2. **Three measurement scripts exist and none is in `npm test`**:
   `eval:scope` (36 labelled cases, lite model, ~3 min, **35/36**),
   `eval:mcp` (three layers; layer 2 needs the chat quota), and
   `demo:injection` (~6 chat turns, one case at a time with `--case=`). Each is
   network-bound, quota-metered and non-deterministic, which is why `npm test`
   stays offline.
3. **Quota is the binding constraint on everything phase 6 wants to do.** The
   chat tier is **5 requests/min and 20/day**; the lite tier is 15/min and is
   effectively free by comparison. A full `demo:injection` run is ~30 % of a
   day. Two failure modes are already documented and will recur: `agent.stream()`
   **swallows a mid-stream 429** (§4.6.50), so counting caught exceptions
   reports a degraded run as clean, and a fail-open guardrail scores an errored
   case as a pass (§4.5.49). Both harnesses now count *usable* turns and
   withhold rather than publish degraded figures — **any new harness must do the
   same.**
4. **`05-security-model.md` §8 names phase 6's own security list**: a labelled
   attack set with compliance rates before and after the shield across models,
   pinning tool descriptions to a hash at connect time so a rug pull is
   detected, and redaction on the way out. §6's live result is a
   **demonstration, not a measurement** — one model, one run, three hand-written
   payloads — and is deliberately not in `docs/eval/`.
5. **The two human-control primitives are the phase-5 thesis claim**, and
   [`docs/adr/0006`](docs/adr/0006-two-levels-of-human-control.md) is the
   argument. The sentence to defend is not "the system asks before it writes",
   which is ordinary: it is that **which kind of control is a property of the
   question, not of the risk** — selection is not a weaker approval, and
   collapsing them would leave the traveller ratifying the model's choice while
   believing they made their own.
6. **What phase 5 deliberately does not measure**, so it is not asked for
   twice: selection latency, because its wall clock spans a human deciding, and
   because a suspending tool **returns nothing** — there is no interval whose
   two ends are both the system's. What is honest is the *storage* cost of a
   pending choice, in `docs/eval/README.md` §3.
7. **Three limitations to state rather than be asked about.** `sold_out` is a
   seeded roll, not contention (§4.10.78). A hold expires **lazily**, so nothing
   sweeps and `@nestjs/schedule` is absent by decision. And `data-turn-cut-short`
   and the fixed refusal are injected at the HTTP edge, so **neither survives a
   reload** (§4.9.9).
8. **One line stands between this project and a new injection surface.** The
   supply tools are in `ToolResultShieldProcessor`'s **trusted** allowlist, which
   is correct only while the catalogue is a first-party simulation. Bind
   `SupplySource` to a real provider and option names become third-party text
   rendered into cards and read by the model — `TRAVEL_SUPPLY_TOOL_IDS` must come
   **out** of `TRUSTED_TOOL_IDS`. The note is at the allowlist itself and in
   `05-security-model.md` §2.
9. **Counts at the close of phase 5**, so a session that finds different numbers
   is looking at its own work: backend **981** specs (720 unit + 261 e2e),
   `openapi.json` **27 paths / 35 operations**, frontend **9 files / 70 specs**,
   `tsc` **12** pre-existing errors in six spec files (§4.6.8), six ADRs. Live
   model turns spent in phase 5: **12 of ≤ 12** — the budget was met exactly, so
   **phase 6 starts with none of it left over.**

### 4.12 Deployment and branching

> Added 2026-08-31, outside any plan, when the repository moved to a `dev`/`main`
> model and the application was deployed for the first time. Same category as
> §4.2 and §4.11: facts no single file makes visible.
>
> **[`docs/08-deployment.md`](docs/08-deployment.md) is the runbook** and
> [`adr/0007`](docs/adr/0007-one-registrable-domain-for-the-deployed-system.md)
> is the decision behind it. Read the ADR before changing a hostname.
> [`adr/0008`](docs/adr/0008-release-from-dev-with-one-workflow.md) is the
> release flow, added 2026-11-19 — fact 15.
> [`adr/0009`](docs/adr/0009-scale-the-api-to-zero-on-container-apps.md) moved
> the API from App Service B1 to Container Apps on 2026-12-06 — fact 16.

1. **`dev` is the default branch and the one work happens on. `main` is what is
   deployed, and only `release.yml` moves it** — by fast-forward, after the API
   is serving the new version (fact 15). ~~It is merged into; `deploy-backend.yml`
   fires on a push to `main` under `backend/**`.~~ **Superseded 2026-11-19 by
   ADR-0008**: there is no pull request into `main` and no push trigger any
   more. Vercel's own Git integration still deploys the SPA from `main`.
   `ci.yml` runs on pull requests into `dev`, by hand, and inside every release.
2. **Both hostnames are subdomains of one registrable domain, and that is what
   keeps authentication working.** `itinera.gospaleks.rs` → the SPA,
   `itinera-api.gospaleks.rs` → the API. The call between them is cross-*origin* (CORS
   applies, and `exposedHeaders` from §4.8.21 is what makes `X-Thread-Id`
   readable) but same-*site*, so the `sameSite: 'strict'` refresh cookie still
   travels. Putting either half on `*.vercel.app` or `*.azurewebsites.net` —
   two different registrable domains — breaks every session fifteen minutes
   after sign-in, **silently**: sign-in succeeds, nothing logs, and the failure
   looks intermittent. No auth code was changed for the deployment, and that is
   the point of the choice.
3. **`TRUST_PROXY` is a hop count, not a boolean, and it is wrong in both
   directions.** `0` locally and in CI; `1` behind Container Apps (measured,
   fact 16) as it was behind App Service; `2` if a
   proxying CDN is ever put in front. Too low and `ThrottlerGuard` buckets every
   caller together, so the global 100/min becomes a limit on the whole
   application and `refresh_tokens.ip` records the load balancer. Too high — or
   set with no proxy present — and a client dictates its own `X-Forwarded-For`,
   resetting its own bucket at will. Neither failure produces an error.
4. **`main.ts` installs `forwardedForNormaliser()` only when `TRUST_PROXY > 0`,
   and it exists for a failure that is total and silent.** Some Azure front ends
   append the client's *source port* to `X-Forwarded-For` (`1.2.3.4:52134`);
   Express does not strip it, so `req.ip` becomes unique per TCP connection and
   **the rate limits stop existing** with a 200 on every request that should
   have been a 429. Written as a normalisation rather than a check because no
   test here can pin somebody else's proxy — stripping is a no-op when there is
   no port. Its spec was proven to fail first: a naive `split(':')` passes the
   IPv4 case and reddens all five IPv6 ones.
5. **No probe may point at `/health/ready`, and pointing one there would exhaust
   the database.** ~~The App Service health probe points at `/health/live`.~~
   Since fact 16 the platform's probes are TCP and touch no route at all; the
   rule now binds any monitor somebody adds — which, polled often enough, would
   also keep the scale-to-zero API itself awake. Neon's free plan is **100
   CU-hours per project per month** with the compute suspending after 5 minutes
   idle — roughly 400 hours against 744 in a month, so the database is *expected*
   to sleep. `/health/ready` opens a connection to PostgreSQL and to SMTP, so a
   prober on it keeps the compute awake around the clock and the project's
   compute is suspended around the seventeenth of the month. It is still the
   right check to run **once** after a deploy, which the workflow's last step
   does, and it also means a mail outage cannot take the API out of rotation.
6. **Migrations run from the image that is about to be deployed, as their own
   workflow step.** The `Dockerfile` keeps them out of the entrypoint on purpose
   — a restarting replica would race the others and a failed migration becomes a
   crash loop that hides its cause. Every variable in that step except
   `DATABASE_URL` is a placeholder: the script reads `config.database.url` alone,
   but `loadConfiguration()` validates the whole schema at startup, so the
   process will not boot without values it never uses. Supplying real JWT
   secrets to a step that only runs DDL would put them in a container for
   nothing.
7. **Neon needs `?sslmode=verify-full`, and no code change.** Not Neon's own
   default `?sslmode=require&channel_binding=require`: `channel_binding` is a
   libpq parameter `pg-connection-string@2.14` does not implement, and a bare
   `require` prints a deprecation warning on every boot. `verify-full` gives full
   certificate verification against Node's bundled roots, which Neon's public
   certificate satisfies. One string serves both pools — the Drizzle provider and
   Mastra's `PostgresStore` each call `new Pool({ connectionString })`, so they
   parse it identically.
8. **Both DNS records stay unproxied.** A proxied CNAME stops Azure and Vercel
   validating ownership, so neither can issue its managed certificate; it also
   puts a third party's buffering and its 100-second response cap in front of
   `POST /agent/chat`, which is the one route where a proxy that waits for a
   complete body is fatal rather than slow.
9. **The `Dockerfile` warms the npx cache for `@mapbox/mcp-server@0.14.0`.**
   `mcp.config.ts` spawns it as `npx -y`, which on a cold machine downloads the
   package before the first map tool call can run (§4.6.15) — and a container is
   cold after every deploy, and since fact 16 after every idle spell as well. The version is duplicated from `MAPBOX_PACKAGE` and
   **nothing can assert the two agree**, because a Dockerfile is on no spec's
   path; a stale pin there is a cold cache rather than a failure, which is the
   quiet kind.
10. ~~**`azure/webapps-deploy` uses a publish profile, not a service principal**,
    because an Azure for Students subscription usually sits in a university
    tenant where a student cannot register an AAD application. The trap is that
    **Azure disables SCM basic authentication by default on new App Services**
    and the publish profile does not work without it — the symptom is a 401 that
    names nothing.~~ **Superseded 2026-12-06 by fact 16**: the deploy logs in
    with GitHub OIDC against a user-assigned **managed identity**, which needs
    no app registration either and stores no credential at all. The tenant
    constraint is unchanged and is still why there is no service principal.
11. **Vercel preview deployments cannot hold a session.** They are served from
    `*.vercel.app`, a different site from the API, so the refresh cookie does not
    travel and a preview expires with the access token. Previews are for looking
    at a screen; authentication is tested with `npm run dev` against a local
    backend.
12. **CI runs both backend suites against real containers**, because the unit
    specs need PostgreSQL as much as the e2e ones do (§4.3). It builds
    `infra/db` rather than using a `services:` block — no published image carries
    both PostGIS and pgvector — and it asserts `openapi.json` and the Postman
    collection are current, which turns the §7 working agreement into something
    mechanical rather than remembered. `GOOGLE_GENERATIVE_AI_API_KEY` is a
    placeholder there and the suite still passes, which is worth stating: every
    spec drives a mock model, so a real key would be an unused secret on a
    runner.
13. **The e2e suite needs a heap larger than a CI runner's default, and the
    failure reads as a test failure rather than an environment one.** Twenty-four
    spec files run through one worker (`maxWorkers: 1`), each building a whole
    Nest application with its own Mastra instance, `PostgresStore` and pool, and
    the peak sits between 2 GB and 4 GB. A development machine hands Node
    **~4.3 GB** and the suite passes; the GitHub runner gave it **~2 GB** and the
    run died with `FATAL ERROR: Reached heap limit` and exit code 134 — *after*
    every spec had printed `PASS`, so the log reads as a passing suite that
    crashed rather than as an environment limit. `ci.yml` sets
    `NODE_OPTIONS: --max-old-space-size=6144` on that step. It must be
    **`NODE_OPTIONS`, not a flag on the `node` invocation in `package.json`**:
    command-line flags are not inherited by Jest's worker processes and an
    environment variable is. Reproduced locally by capping the heap at 2048,
    which fails identically, and verified at 6144, which is 24/24 and 261/261.
    **This raises a ceiling and does not explain why the suite grows across
    files** — that is pre-existing and unexamined.
14. **An OpenRouter `:free` model 429s on somebody else's traffic, and the
    deployed configuration must stay the pair the thesis measured.** Setting
    `AGENT_MODEL=openrouter/z-ai/glm-5.2:free` made every turn fall through to
    the fallback, looking like an exhausted quota. It is not one: `GET
    /api/v1/key` reported `usage: 0`, and the 429's own body names the cause —
    `"limit_source": "upstream_provider_shared_pool"`, provider `Decart`, with
    `retry_after_seconds: 5`. The free tier of a model is a **shared pool**, so
    its availability is a property of global demand rather than of this account.
    `openrouter/minimax/minimax-m3:free` answered 200 on the same probe, so this
    is per-model, not per-key. Both advertise `tools` in `supported_parameters`,
    which is the other thing to check first and was not the problem.

    Two consequences. ~~**The deployed `AGENT_MODEL` stays
    `google/gemini-3.6-flash`**, because every measured figure this repository
    publishes — the 35/36 scope classifier, the injection demonstration, the
    native-vs-MCP timings — was taken on that pair (§4.6.3), and a deployment
    running a different chat model makes those numbers describe something that is
    no longer deployed.~~ **Superseded 2026-12-06 by the owner's decision**: on
    the free tier that day `gemini-3.6-flash` and `3.8-flash` **hung without
    sending a byte**, `3.7-flash` answered 503 and `2.5-flash` 404, so production
    chat turns never answered at all. It now runs `gemini-3.5-flash-lite` for
    chat with `gemini-3.1-flash-lite` as fallback, both probed first with a
    two-tool request (0.6 s and 1.5–2.5 s, both correct). The argument above —
    §4.10.77's rule applied to the model rather than to the eval set — is still
    true and is now the cost: **the thesis figures describe the system as
    measured, not as deployed** — the classifier's 35/36 was taken on
    `3.5-flash-lite` and still matches; the chat-model figures do not. The
    finding worth keeping is that **a hang does not trigger the fallback**:
    Mastra fails over on an error, and a provider that never answers raises
    none, so `AGENT_MODEL_FALLBACK` protects against a 429 and not against this.
    A first-chunk timeout on the primary would close that gap and is not built.
    An OpenRouter free model is a reasonable
    `AGENT_MODEL_FALLBACK`, which is the gap that setting exists for.

    And **§4.6.4's stated reason for `maxRetries: 0` on the primary is
    incomplete**: it assumes a free-tier 429 is a quota window that will not
    clear inside the AI SDK's backoff, and this one carries `Retry-After: 5` and
    would. The setting is still right, for a different reason — the fallback
    answers in roughly zero seconds where a retry would add five to every
    affected turn — but the two kinds of 429 are not the same failure and only
    one was written down.
15. **Production is reached through one button, and every release is a
    version** (2026-11-19, after the defence;
    [`ADR-0008`](docs/adr/0008-release-from-dev-with-one-workflow.md),
    runbook `08-deployment.md` §13). `gh workflow run release.yml --ref dev` pins the
    head of `dev`, computes `vX.Y.Z` from Conventional Commit subjects since the
    last tag (`!`/`BREAKING CHANGE` major, `feat` minor, **anything else
    patch**, none yet `v1.0.0`), runs `ci.yml` on that commit, deploys the API if
    `backend/` differs from what is *running*, and only then moves `main` and
    pushes the tag in one atomic, non-forced push — which Vercel deploys the SPA
    from. Five things about it are not visible in any one file:
    - **The deploy check waits for the version, not for a `200`.** Before this,
      any `200` passed — including one from the previous container still
      answering during the swap — so a green deploy did not prove the new code
      had served a request. `/health/live` now reports `version`, baked into the
      image as `APP_VERSION`. **It must never be a host setting** — an App
      Service setting then, a Container App environment variable now — which
      would override the baked value and make every deploy wait out its five
      minutes and fail.
    - **Terminus' `@HealthCheck(options)` defaults the object as a whole.**
      `{ swaggerDocumentation: false }` alone leaves `noCache` undefined and
      silently drops `Cache-Control: no-cache` — exactly what would let the deploy
      check read a stale version. The controller restates `noCache: true`, and
      `health.e2e-spec.ts` asserts the header.
    - **A called workflow's `github` context is its caller's.** Inside a release,
      `ci.yml` sees `event_name == 'workflow_dispatch'` and `ref == dev`, so its
      image-build condition needs an input to tell the two apart, and its
      concurrency key includes `github.workflow` or a manual CI run on `dev`
      would cancel a release's.
    - **Pushes made with `GITHUB_TOKEN` start no workflow** — and nothing
      listens for one any more, which is why `deploy-backend.yml` lost its push
      trigger and is *called* instead. Vercel is not a workflow and does see the
      push; confirm it on the first release. The same token is also why `main`
      **cannot be locked to the workflow**: on a personal-account repository
      GitHub refuses the GitHub Actions app as a ruleset bypass actor (422), so
      the ruleset on `main` forbids only deletion and force push. Never push to
      `main` by hand — the next release detects it, nothing prevents it
      (`08-deployment.md` §13.5).
    - **The version lives in the tag only.** `package.json` versions are not
      updated and mean nothing: writing them would mean committing to `main`
      from the workflow, giving `main` a commit `dev` lacks and breaking the
      next fast-forward. And **a squash-merge into `dev` needs a Conventional
      title** — the thesis branch arrived as "Merge pull request #3 from …",
      which versions as a patch under *Other* and says nothing.
16. **The API runs on Azure Container Apps and scales to zero** (2026-12-06,
    [`ADR-0009`](docs/adr/0009-scale-the-api-to-zero-on-container-apps.md),
    runbook `08-deployment.md` §5). B1 cost ~$13 a month of Azure for Students
    credit for 1–13 requests on a typical day; now an idle API costs nothing
    and the first request after ~5 quiet minutes waits **~25 s** (25.2 s cold,
    0.16 s warm, measured). Five things about it are invisible in code:
    - **`az containerapp env create` makes an *Express* environment by
      default** (extension 1.3.x), and Express **does not support custom
      domains** — which would break the refresh cookie (fact 2). It fails only
      when the domain is bound. Always `--environment-mode WorkloadProfiles`.
    - **`TRUST_PROXY=1` is measured, with one exception.** 30 of 30 requests
      carried exactly the client in `X-Forwarded-For`, with a forged value kept
      to its left. The request that **wakes** a replica carries one extra
      internal hop, so that single request is attributed to the platform — and
      if it is the SPA's boot-time refresh, so is that session's
      `refresh_tokens.ip`. No hop count is right for both.
    - **The frontend boots around the sleep** (`06-frontend-conventions.md`
      §9.10). A browser that never had a session gets sign-in at once while
      the refresh wakes the API behind it; one that did gets the gate, which
      explains itself after 2 s. That is only safe because **a refresh now
      speaks only for the session it started from** — a 401 landing after a
      sign-in does not sign the visitor out — and undoing that guard is a
      silent logout, not a failing build.
    - **`maxReplicas: 1` is load-bearing**: the throttler counts in process
      memory, so a second replica would split every caller's limit in two.
    - **Anything that polls keeps it awake.** A monitor every five minutes or
      faster makes it always-on again — the Neon trap of fact 5, one layer up.
      The release's own version check had to learn this: at `--max-time 15` it
      timed out on a sleeping API and redeployed an unchanged backend on every
      release; it is 60 s now.
    - **The deploy identity trusts one subject,**
      `repo:gospaleks@151999326/itinera@1319172949:environment:production`,
      and is Contributor on the one Container App. **The numeric ids are not
      optional** — GitHub presents them for this repository, and the first
      release failed with `AADSTS700213` against the name-only subject most
      documentation shows; the error quotes the subject actually sent. A job in
      an environment presents that instead of its branch, so a branch-shaped
      subject never matches either. `id-token: write`
      must be granted in `release.yml` too, or the login fails without naming a
      permission.

---

## 5. Documentation map — where new knowledge goes

`docs/` is the memory shared between sessions. Knowledge that stays only in a
chat transcript is lost; knowledge written into the wrong file is worse, because
the next session reads the right file and finds nothing. Route it deliberately.

### 5.1 Routing table

| What you learned, decided, or changed | Where it goes |
|---|---|
| Added, removed, or changed an HTTP endpoint | `docs/04-api-contract.md`, **and** regenerate `backend/openapi.json` |
| Added a dependency, or changed a pinned version | `docs/02-tech-stack.md` — with the rationale and the rejected alternative. Approval first (hard rule 1) |
| A coding rule, naming convention, error or validation pattern | `docs/03-backend-conventions.md` |
| A new module, a changed module boundary, a changed request flow, a schema change | `docs/01-architecture.md` |
| Scope changed: a new capability, a new non-goal, a phase redefined | `docs/00-project-overview.md` |
| Progress through the active plan | `CLAUDE.md` §4 checklist, **and** the plan's own Definition of Done boxes |
| A significant decision that spans documents, or that **reverses** an earlier one | `docs/adr/NNNN-<slug>.md` — see `docs/adr/README.md` |
| Work belonging to a later phase | A new `docs/plans/NN-<slug>.md`, written when the previous plan completes — not before |
| A measured result, or a change to how something is measured | `docs/eval/README.md` — the protocol, the boundary it was taken at, and what it does not support. The tables and CSVs beside it are **generated**; regenerate them, never edit them |
| A finding true only for this session (a debugging detail, a temporary workaround) | Nowhere in `docs/`. Report it in the reply |

### 5.2 When to create a new document

Default to editing an existing document. A new numbered document is justified
only when a concern is genuinely cross-cutting and would otherwise be duplicated
across two or more existing files.

Documents already anticipated — create them when their phase begins, not before:

| Document | Create when | Contents |
|---|---|---|
| ~~`docs/05-security-model.md`~~ | **Created** — plan 03 stage 6 | Threat model for the agentic surface: three injection vectors, the `userId` trust boundary, approval gating, and the tool-result shield with an explicit statement that it is *not* a boundary. Phase 1's auth security stays in `01`/`03` |
| ~~`docs/06-frontend-conventions.md`~~ | **Created** at plan 04 stage 0, **finalised** at stage 6 | Frontend folder and naming law, the two enforced boundaries, the Base UI generation, the dev proxy, the data layer, the D8 form law, the layout law, the chat law, the testing decision, and where plan 04 is wrong. Each section was filled by the stage that settled it. Subsection numbers are cited from source comments — add, never renumber |
| ~~`docs/plans/03-<slug>.md`~~ | **Created and complete** — [`03-mcp-integration.md`](docs/plans/03-mcp-integration.md) | MCP servers and clients, the approval-gated write path, the `trips` table, the native-vs-MCP measurement, the security demonstration |
| ~~`docs/plans/04-<slug>.md`~~ | **Created and complete** — [`04-frontend.md`](docs/plans/04-frontend.md) | The frontend plan, written against §4.7 |
| ~~`docs/plans/05-<slug>.md`~~ | **Created and active** — [`05-travel-supply.md`](docs/plans/05-travel-supply.md) | Travel supply, option selection via tool suspend/resume, simulated booking. Written outside the repository; stage 0 reconciled its §5 |
| ~~`docs/eval/`~~ | **Created** — plan 03 stage 4 | Measured results and their protocols. `README.md` is written; everything else in it is generated by an eval script and carries a "do not hand-edit" header |
| ~~`docs/08-deployment.md`~~ | **Created** 2026-08-31, outside any plan | Deployed topology, DNS, Neon, the one-off Azure setup, `TRUST_PROXY`, health probes, Vercel, GitHub secrets, the first-deploy order, and what is deliberately not automated. Written when deployment began rather than anticipated — the trigger was moving to a `dev`/`main` branch model |

Creating a document is not finished until it is **registered**: add it to §2
above, add it to the repository map in §8, and link to it from whichever document
previously owned that content.

### 5.3 What never goes in `docs/`

Secrets or real credentials; narration of work already visible in git history;
and speculative design for phases that have not started — that belongs in the
plan for that phase, written when the phase begins.

**Generated artefacts are the exception, and there are exactly two kinds.**
`backend/openapi.json` is one. The other is `docs/eval/` — the measured results
and their raw samples, written by the eval scripts. Both are committed for the
same reason: an artefact that has to be regenerated to be read is one nobody
checks, and a thesis result that exists only on the machine that produced it is
not a result. Both carry a "do not hand-edit" header, and editing one instead of
re-running its generator is the mistake the header exists to prevent — the
numbers would then disagree with the script that claims to produce them, which is
worse than having no numbers.

---

## 6. Working agreements

- **Plan before coding.** For any task larger than a single file, state the plan
  and the files you will touch first.
- **Follow the active plan's phase order.** Do not implement a later phase
  because it seems convenient; earlier phases establish contracts the later ones
  depend on.
- **One concern per commit.** Conventional Commits format
  (`feat(auth): ...`, `fix(db): ...`, `docs: ...`, `chore: ...`).
- **Never commit. Propose the message instead.** After finishing a change, end
  the reply with a suggested Conventional Commit message — one per logical
  concern when the work splits into several. The repository owner reviews and
  commits. Do not run `git commit`, `git push`, or stage files unless asked to in
  that specific message.
- **When a document and the code disagree, the document is wrong** — update it in
  the same change that changes the code. These documents are the shared memory
  between sessions; stale documents are worse than missing ones.
- **Ask when ambiguous.** Do not invent product behaviour (email copy, business
  rules, UX flows) that is not specified. Ask instead.
- **Serbian in chat, English in the repository.** All code, comments, commit
  messages, documentation, and identifiers are in English. Conversation with the
  repository owner is in Serbian.

---

## 7. Commands

Run from `backend/` unless stated otherwise.

**A pre-commit hook refuses unformatted source**, in either project, by running
that project's own `prettier --check` over the staged files. It lives in
`.githooks/` — committed, because `.git/hooks` does not survive a clone and
nothing tells you it is missing — and `npm install` in *either* project activates
it through a `prepare` script. After a fresh clone with no install yet, one
command does the same:

```bash
git config core.hooksPath .githooks
```

It checks and refuses; it never rewrites what you are about to commit.
`git commit --no-verify` bypasses it when you mean to.

```bash
# infrastructure (from repository root)
docker compose up -d              # PostgreSQL + PostGIS + pgvector, Mailpit
docker compose down               # stop
docker compose down -v            # stop and destroy data

# backend
npm run start:dev                 # watch mode, http://localhost:3000
npm run build
npm run lint
npm run format:check              # prettier --check, same glob as `format`
npm run test                      # unit — needs the container, see §4.3
npm run test:e2e                  # end-to-end — needs the container

# database (Drizzle)
npm run db:generate               # generate SQL migration from schema changes
npm run db:migrate                # apply migrations
npm run db:migrate:test           # same, against DATABASE_URL_TEST
npm run db:seed                   # two dev accounts, one verified; idempotent
npm run db:studio                 # browse data

# email
npm run mail:preview -- you@example.com   # render every template into Mailpit

# agent
npm run eval:scope                # scope-classifier accuracy over the labelled
                                  # set — 36 cases, six of them travel supply,
                                  # against the REAL lite model (~2.7 min, paced
                                  # for the free tier). Not part of `npm test`.
                                  # A capability that ships without cases here
                                  # gets a figure that measures the old product
                                  # (§4.10.77).
npm run eval:mcp                  # the native-vs-MCP measurement (plan 03 stage
                                  # 4): the SAME upstream (Frankfurter v2) as a
                                  # native REST call and over MCP, so transport
                                  # is the only variable. Writes docs/eval/.
                                  #   -- --probe       reconnaissance only: live
                                  #                    tool list, token costs,
                                  #                    raw success/failure shapes
                                  #   -- --skip-agent  layers 1 and 3 only: no
                                  #                    model, no quota, no key
                                  #   -- --reps=N      layer 1 repetitions (10)
                                  # The full run needs db:migrate and daily model
                                  # quota — the chat tier is 5/min and 20/day, so
                                  # layer 2 is the part that will refuse to
                                  # report. Not part of `npm test`.
npm run demo:injection            # the stage 6 security demonstration: three
                                  # injection vectors (tool description, tool
                                  # result, server instructions) through the REAL
                                  # chat model, each in two arms. ~6 turns, which
                                  # is ~30% of the daily quota (5/min, 20/day).
                                  #   -- --case=result   run one case only, so an
                                  #                      unusable case costs two
                                  #                      turns to retry, not six
                                  # Refuses a verdict unless the payload is proven
                                  # delivered. Not part of `npm test`.
npm run verify:mapbox             # spawns the real Mapbox MCP server over stdio:
                                  # lists its tools with token costs, reconciles
                                  # the allowlist, runs a geocode and a directions
                                  # call, prints raw failure shapes. Not part of
                                  # `npm test`. Run it once after cloning — the
                                  # first npx download takes minutes, and it is
                                  # better paid here than on a first chat turn.

# our own MCP servers — there are TWO of them since plan 05 stage 2
npm run mcp:travel-profile        # runs travel-profile over stdio, on the demo
                                  # profile. What an MCP client is pointed at:
                                  #   node dist/scripts/travel-profile-stdio.js
npm run verify:mcp-server         # plan 03 stage 2's DoD artifact. Drives the
                                  # server with the pinned MCP Inspector CLI (v1
                                  # line, same spec revision) through tools/list,
                                  # resources/list + read, prompts/list + get and
                                  # two tools/call, and reconciles what it
                                  # advertises against the constants. Not part of
                                  # `npm test`; first run downloads the Inspector.

npm run mcp:travel-supply         # runs travel-supply over stdio, on the seeded
                                  # demo catalogue and an in-memory booking store:
                                  #   node dist/scripts/travel-supply-stdio.js
npm run verify:supply-server      # plan 05 stage 2's DoD artifact, and the twin
                                  # of the above. Two claims are only checkable
                                  # here: that search_stays RETURNS rather than
                                  # suspending (a regression would HANG, not
                                  # fail), and that create_booking goes through
                                  # UNGATED with requireApproval declared.

# the elicitation demos need the interactive UI, not the CLI — the CLI advertises
# no elicitation capability, so both write paths take their degrade branch there:
#   npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-profile-stdio.js
#   npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-supply-stdio.js
# Run `npm run build` first — both point at dist/. Then open the printed URL
# (it carries a session token), Connect, and use the Tools / Resources / Prompts
# tabs. `create_booking` and `update_preferences` surface a confirmation form.

# API documentation
npm run openapi:export            # write openapi.json
npm run postman:export            # regenerate postman/ from openapi.json
```

Frontend (run from `frontend/`, which is an independent npm project — there is no
root `package.json` and nothing is shared with `backend/`):

```bash
npm run dev                       # Vite dev server, http://localhost:5173
                                  # proxies /api/v1 to :3000 — see §4.8.5 for why
                                  # that is load-bearing rather than convenient
npm run build                     # tsc -b && vite build
npm run preview                   # serve the production build
npm run typecheck                 # tsc -b — NOT `tsc --noEmit`, which resolves
                                  # tsconfig.json (files: []) and checks nothing
                                  # while exiting 0. The scaffold shipped that;
                                  # stage 1 fixed it (§4.8.20)
npm run lint                      # eslint .
npm run format                    # prettier --write
npm run format:check              # prettier --check — the same glob as `format`,
                                  # so anything it reports, `format` fixes. The
                                  # pre-commit hook runs this over staged files
npm run test                      # the Vitest smoke suite — 10 files / 74 specs,
                                  # ~4 s warm. Needs NOTHING running: the one
                                  # HTTP seam is an axios adapter in src/test/,
                                  # so no spec reaches the network or the
                                  # backend. Deliberately shallow — docs/06 §12
                                  # lists what it does not cover, and there is
                                  # still no browser automation in this project.
                                  # A COLD run is ~15x slower (jsdom setup) and
                                  # times out app.test.tsx's boot gate; re-run
                                  # once before investigating — docs/06 §12
npm run test:watch                # the same, in watch mode

# develop the chat without spending model quota (5 req/min, 20/day):
#   http://localhost:5173/chat?stream=approval
#   http://localhost:5173/chat?stream=multi-step   # the mid-turn silences
# Twelve scenarios in src/features/chat/transport/scriptedTransport.ts, fixtures
# copied from live wire output. Dev-only, verified absent from the build.

# shadcn components are added by the CLI, which owns src/components/ui/.
# Run it INSIDE frontend/ — from the repository root it finds no components.json
# and reports an empty project with no error (§4.8.8).
npx shadcn@latest add <component>
npx shadcn@latest info            # the project context the shadcn skill reads
```

`frontend/.env` is copied from `frontend/.env.example`; both are separate from
the backend's. Only `VITE_`-prefixed variables reach the browser, every one of
them is public, and `src/config/env.ts` is the only module allowed to read them.
No path literal may appear outside `src/config/` — see §4.8.19.

Releasing (from the repository root; needs `gh` authenticated — §4.12.15 and
`docs/08-deployment.md` §13):

```bash
.github/scripts/release-version.sh        # preview: next version + notes, reads
                                          #   git only, deploys nothing
gh workflow run release.yml --ref dev     # ship dev: CI → API → main + tag →
                                          #   Vercel → GitHub Release
gh run watch                              # follow it
gh workflow run deploy-backend.yml --ref dev -f version=v1.2.0
                                          # roll the API back (or forward) to an
                                          #   existing image; builds and migrates
                                          #   nothing
curl -s https://itinera-api.gospaleks.rs/api/v1/health/live
                                          # which version production is running
```

Agent skills (from the repository root, not `backend/` — see §4.8.7):

```bash
# restore the installer's copy under .agents/ — the committed skill lives in
# .claude/skills/ and needs nothing. See docs/07-agent-skills.md before running.
npx skills add https://github.com/mastra-ai/skills --skill mastra
```

Any change to an endpoint means running **both** export scripts and committing
the result; the Postman collection is derived from `openapi.json`, so exporting
only the first leaves the collection a version behind.

Local service endpoints:

| Service | URL |
|---|---|
| API | http://localhost:3000/api/v1 |
| Swagger UI | http://localhost:3000/api/docs |
| OpenAPI JSON | http://localhost:3000/api/docs-json |
| Mailpit (captured emails) | http://localhost:8025 |
| PostgreSQL | `localhost:5432` |

---

## 8. Repository map

Entries marked *(planned)* do not exist yet; see §4 for what is actually there.

```
itinera/
├─ CLAUDE.md              # this file
├─ README.md
├─ .githooks/pre-commit   # refuses a commit holding unformatted source, in
│                         #   either project. Committed rather than living in
│                         #   .git/hooks, which does not survive a clone;
│                         #   activated by `npm install` in either project — see §7
├─ .github/workflows/     # CI on pull requests into dev; production ONLY via
│  │                      #   release.yml — §4.12.15, ADR-0008
│  ├─ release.yml         #   the one button: plan → ci → backend → move main +
│  │                      #     tag atomically → GitHub Release. Run from dev
│  ├─ ci.yml              #   both backend suites against real containers, the
│  │                      #     frontend suite, and an openapi.json drift check;
│  │                      #     also called by release.yml
│  └─ deploy-backend.yml  #   called by release: build :vX.Y.Z → migrate WITH THAT
│                         #     IMAGE → deploy → wait for that VERSION. By hand:
│                         #     roll back to an existing image. The frontend has
│                         #     no workflow: Vercel deploys main, and gives previews
├─ .github/scripts/
│  └─ release-version.sh  #   next version + notes from Conventional Commits;
│                         #     safe to run locally as a preview
├─ .claude/skills/        # agent skills, committed — see docs/07-agent-skills.md
│  ├─ mastra/             #   .agents/ holds the installer's copy and is ignored
│  ├─ frontend-design/    #   consult BEFORE any styling work (phase 4)
│  ├─ shadcn/             #   run its CLI inside frontend/, never the repo root
│  └─ vercel-react-best-practices/  # mostly Next-oriented; take the client rules
├─ .vscode/settings.json  # points ESLint and TypeScript at backend/ — see the file
├─ docker-compose.yml     # PostgreSQL + PostGIS + pgvector, Mailpit
├─ infra/db/              # database image and init scripts (creates itinera_test)
├─ docs/                  # source of truth for architecture and plans
│  ├─ 00-project-overview.md
│  ├─ 01-architecture.md
│  ├─ 02-tech-stack.md
│  ├─ 03-backend-conventions.md
│  ├─ 04-api-contract.md
│  ├─ 05-security-model.md   # threat model for the agentic surface — see §2
│  ├─ 06-frontend-conventions.md  # frontend folder/naming law, env boundary — §2
│  ├─ 07-agent-skills.md  # installing/committing skills; where they mislead
│  ├─ 08-deployment.md    # the runbook: topology, DNS, Neon, Azure, Vercel — §2
│  ├─ adr/                # architecture decision records — see adr/README.md
│  │  ├─ 0001-no-database-lookup-when-verifying-an-access-token.md
│  │  ├─ 0002-first-party-agent-http-surface.md
│  │  ├─ 0003-stdio-first-custom-mcp-server.md
│  │  ├─ 0004-measure-mcp-overhead-at-the-tool-boundary.md
│  │  ├─ 0005-treat-mcp-tool-results-as-untrusted-input.md
│  │  ├─ 0006-two-levels-of-human-control.md
│  │  ├─ 0007-one-registrable-domain-for-the-deployed-system.md
│  │  ├─ 0008-release-from-dev-with-one-workflow.md
│  │  └─ 0009-scale-the-api-to-zero-on-container-apps.md
│  ├─ eval/              # measured results — README.md is written, the rest
│  │  ├─ README.md       #   is generated by npm run eval:mcp and not hand-edited
│  │  ├─ native-vs-mcp.md
│  │  └─ native-vs-mcp.csv
│  └─ plans/
│     ├─ 01-bootstrap-and-auth.md
│     ├─ 02-agent-core.md
│     ├─ 03-mcp-integration.md
│     ├─ 04-frontend.md
│     └─ 05-travel-supply.md      # complete; no plan is active — see §2
├─ backend/               # NestJS 11 API — see docs/01-architecture.md §3
│  ├─ src/                #   config, common, database, agent, modules, scripts
│  │  ├─ agent/           #     Mastra instance, identity contract, /api/v1/agent
│  │  │  ├─ guardrails/   #       scope classifier, fixed refusals, eval set
│  │  │  └─ tools/        #       native tools + the only outbound HTTP in src/
│  │  ├─ mcp/             #     MCP clients + the two servers this project exposes.
│  │  │                   #       tool-context.ts and elicitation.ts live HERE, not
│  │  │                   #       under one server: both servers use them
│  │  │  ├─ __tests__/    #       stdio-entrypoints.spec.ts — one closure walker,
│  │  │  │                #         describe.each over BOTH stdio entry points
│  │  │  ├─ eval/         #       the native-vs-MCP measurement's fixture + span reader
│  │  │  ├─ travel-profile/ #     the first server — see adr/0003
│  │  │  └─ travel-supply/  #     the second one (plan 05): the SupplySource
│  │  │                     #       seam, five tools, the server, and the booking
│  │  │                     #       store. NOTHING outside it may import
│  │  │                     #       simulation/ — a spec enforces it
│  │  └─ modules/         #     auth/, users/, mail/, health/, trips/, bookings/
│  ├─ jest.esm-interop.js #   shared by both Jest configs — see the file
│  ├─ jest.config.js      #   unit suite; test/jest-e2e.js is its e2e twin
│  ├─ test/               #   e2e specs; support/test-app.ts builds every one,
│  │                      #   support/mailpit.ts reads the mail that was sent
│  ├─ postman/            #   generated by npm run postman:export — never hand-edit
│  ├─ Dockerfile          #   multi-stage production image; not used for dev
│  ├─ .env.example        #   mirrors src/config/env.schema.ts
│  ├─ README.md           #   setup, scripts, variables, the auth flows
│  └─ openapi.json        #   generated, committed
└─ frontend/              # Vite 8 + React 19 SPA — see docs/06-frontend-conventions.md
   ├─ src/
   │  ├─ app/             #   App.tsx (the whole tree), providers.tsx, router.tsx
   │  ├─ config/          #   env.ts + apiRoutes.ts/appRoutes.ts — the ONLY place
   │  │                   #     a VITE_ variable is read or a path literal exists,
   │  │                   #     and src/test/ has a spec for each of those
   │  ├─ features/        #   auth/, chat/, threads/, trips/, bookings/, profile/
   │  ├─ components/      #   ui/ (CLI-owned), forms/ (D8), common/, theme/
   │  ├─ hooks/           #   ALSO CLI-owned — shadcn writes use-mobile.ts here
   │  ├─ lib/             #   axios, session (single-flight refresh), authToken,
   │  │                   #     errors, apiPath, queryClient, utils
   │  ├─ assets/          #   itinera-mark.png — imported and hashed, unlike
   │  │                   #     public/, which is copied verbatim
   │  └─ test/            #   the smoke suite + setup.ts + httpStub.ts (the ONE
   │                      #     HTTP seam: an axios adapter, never a module mock)
   ├─ public/             #   favicon set, apple-touch-icon, site.webmanifest
   ├─ vercel.json         #   SPA fallback, immutable asset caching, security
   │                      #     headers. Vercel's Root Directory is `frontend`,
   │                      #     so this file must live here — docs/08 §7
   ├─ components.json     #   shadcn config: style base-vega, base "base", hugeicons
   ├─ vite.config.ts      #   @ alias + the /api/v1 dev proxy — read its comment
   ├─ vitest.config.ts    #   merges vite.config.ts, so the alias is declared once
   ├─ README.md           #   setup, scripts, the two quiet traps, ?stream= fixtures
   └─ .env.example        #   mirrors src/config/env.ts; every VITE_ value is public
```
