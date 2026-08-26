# 00 — Project Overview

> **Purpose of this document:** give any agent or developer a complete mental
> model of *what Itinera is and what it must do*, independent of implementation
> detail. Read this before `01-architecture.md`.
>
> Status: living document. Last updated 2026-08-01.

---

## 1. One-paragraph summary

**Itinera** is a full-stack web application in which an autonomous AI agent
plans personalised trips through natural-language conversation. The agent is a
large language model equipped with a decision loop and a set of tools. Most of
those tools are not built into the application: they are supplied at runtime by
**MCP servers** — one third-party server (Mapbox, for geospatial data) and one
or more servers written as part of this project (user travel profile, and later
simulated travel supply). Users authenticate, so every plan is grounded in that
specific user's stored preferences and travel history, and the user retains
control: the agent's steps are visible in real time, can be interrupted, and any
state-changing action requires explicit approval.

---

## 2. Academic context

This repository is the practical component of a bachelor's thesis:

- **Title:** *Agentski AI sistem zasnovan na velikim jezičkim modelima i Model
  Context Protocol-u za inteligentno planiranje putovanja*
- **Institution:** Faculty of Electronic Engineering, University of Niš,
  Department of Computer Science and Informatics
- **Supervisor:** prof. dr Dragan Stojanović
- **Implementation start:** 1 August 2026

Two consequences follow, and they shape every decision in this repository:

1. **The MCP integration is the contribution, not the travel domain.** Travel
   planning is the vehicle. What is being demonstrated is how an agentic system
   consumes and exposes tools over a standard protocol. Where a shortcut would
   bypass MCP, take the longer path.
2. **Decisions must be defensible in an oral defence.** Every significant choice
   (ORM, protocol revision, simulation strategy, security control) has a written
   rationale in `docs/`. If a rationale is missing, that is a defect.

---

## 3. What the system does

### 3.1 Core user journey

1. A user registers and signs in. Each user owns exactly one **travel profile**.
2. The user states an intent in natural language, for example:
   *"I'm going to Rome from 12 to 16 September, budget €600, I love food and
   I hate early mornings."*
3. The agent loads that user's stored profile and history through a custom MCP
   server — it does not ask for information it already knows.
4. The agent calls geospatial tools (geocoding, points of interest, routing,
   isochrones) through the Mapbox MCP server, and native tools for weather and
   currency conversion.
5. The agent streams its progress to the interface: which step it is on, which
   tool it is calling, what it found.
6. Where the agent is not confident, it **presents options instead of choosing** —
   the user picks.
7. Before any action that changes stored state, the agent **stops and asks for
   approval**.
8. The result is a day-by-day itinerary that the user can save, revisit, and
   give feedback on. Feedback updates the profile, so the next plan is better.

### 3.2 Design principles

| Principle | Meaning in practice |
|---|---|
| **Transparency over magic** | The user sees every step the agent takes. No opaque spinner. |
| **Bounded autonomy** | The agent decides *how* to reach a goal, never *whether* to commit a change. State-changing tools require approval. |
| **Identity is a trust boundary** | An agent acting for user A can never read or write user B's data, regardless of what the model generates. |
| **The model produces data, the UI produces presentation** | Tools return structured payloads; the interface renders them. The model writes only connective prose. |
| **Protocol over glue** | Capabilities are exposed as MCP servers wherever it demonstrates the standard, even when a local function would be simpler. |

### 3.3 Explicit non-goals

- **Real bookings.** No real money, no real reservations. Travel supply is
  simulated (see §5).
- **Production-scale operations.** No Kubernetes, no multi-region, no
  autoscaling. Docker Compose on one machine is the target.
- **Mobile applications.** Responsive web only.
- **Multi-language interface.** English UI, English content.
- **Social features.** No sharing, following, or collaborative editing.
- **GitHub / social login.** Deferred; email and password only for now.

> **Under consideration, not planned work: a hosted deployment for the defence.**
> Showing the system to the committee from a public URL rather than from a laptop
> would be worth having. The shape being considered is the React frontend on
> Vercel or Netlify and the backend on **Azure**, where student credits are
> available and a NestJS application has already been deployed successfully.
>
> One technical blocker is already known and is recorded here so it is not
> rediscovered under time pressure. `buildMapboxServer` spawns the Mapbox MCP
> server with `npx -y @mapbox/mcp-server@0.14.0`, which means a production
> container **downloads the package from the npm registry on the first chat
> turn**. That needs egress to the registry, a writable npx cache, and minutes of
> cold-start latency — none of which a hardened container image can be assumed to
> have. The fix is to install the package as a real dependency and spawn
> `node node_modules/@mapbox/mcp-server/dist/esm/index.js` instead; it also
> removes the orphaned-grandchild problem (`CLAUDE.md` §4.6.12). Verified safe for
> hard rule 5 — `@mapbox/mcp-server@0.14.0` declares
> `@modelcontextprotocol/sdk@^1.29.0`, which deduplicates onto the pinned
> `1.30.0`. The cost is its transitive tree (`@opentelemetry/auto-instrumentations-node`,
> `@turf/turf`) entering the lockfile, and adding it requires approval under hard
> rule 1.
>
> Serverless hosting (AWS Lambda, Azure Functions) is **not** viable and is not
> being considered: `POST /agent/chat` streams into the Express `Response`,
> `AgentModule` owns a shutdown ordering contract, and an MCP subprocess would be
> respawned on every invocation.

---

## 4. System capabilities by area

### 4.1 Identity and accounts *(current focus)*

Email-and-password authentication with the full account lifecycle: registration,
login, token refresh with rotation, logout, optional email verification, forgot
and reset password, change password. Multi-user by design — the user identifier
is the key that connects a session to a travel profile and therefore to the
agent's personalised tools.

Email verification is **optional**: an unverified user can use the application
and sees a non-blocking prompt to verify.

### 4.2 Conversation and agent *(later phase)*

A streaming chat interface backed by an agent that reasons in multiple steps,
calls tools, reports progress, can be interrupted, requests approval for
sensitive operations, and remembers conversation threads per user.

### 4.3 Travel profile *(exposed over MCP since phase 3)*

Everything the system knows about a user: preferences and constraints, budget
profile, saved places, past trips with ratings, and semantic search over free-text
travel history. Exposed through a project-owned MCP server as tools, resources,
and prompts.

The preferences half and the past-trips half are built, and both are exposed by
the `travel-profile` MCP server — four tools, two resources plus one templated
family, two prompts. Saved places, trip ratings and semantic search are later
phases. One boundary is worth knowing before reading that server's code: over
stdio it serves a **demo** profile and demo trips, never a real user's, because a
stdio connection carries no per-request identity. The agent reads the signed-in
caller's own rows through the same tools, bound to different data sources.
[`docs/adr/0003`](adr/0003-stdio-first-custom-mcp-server.md) is the argument.

### 4.4 Travel supply *(phase 5 — built)*

A simulated catalogue of stays and activities with deterministic pricing and
availability, plus a booking flow that never touches real money. **Flights are
out of scope**, by decision with the supervisor's constraints in mind: stays and
activities carry the same demonstration at less than half the data work.

**Three things exist, and the middle one is what the thesis argues from.** The
**seam**: supply reaches the agent through one interface (`SupplySource`) behind
one environment variable, so the catalogue can be switched off entirely or
replaced by a real provider without touching a tool, a route, a schema or a
screen. The **selection mechanism**: a search *suspends the agent run*, the
interface renders the options as cards, the traveller picks one, and the run
continues with their choice — which is `§3.1` item 6, *"where the agent is not
confident, it presents options instead of choosing"*, implemented as a framework
guarantee rather than as a prompt instruction. Together with the approval gate it
gives the system **two distinct levels of human control**, which is the phase's
contribution and is argued in
[`docs/adr/0006`](adr/0006-two-levels-of-human-control.md). And the **record**: a
`bookings` table the traveller owns, written only through the approval gate, with
a snapshot of the option so the catalogue can be re-rolled or replaced and a
booking still says what was booked.

The catalogue is a seeded generator over ten curated destinations, reproducible
from a single `SEED`: the same query on the same day returns the same
prices, and it carries the four levers hotel revenue management actually uses —
season, weekend, lead time and length of stay. A **second custom MCP server**,
`travel-supply`, exposes the same tools over stdio.

**One limitation is worth naming, because the thesis should state it rather than
be asked about it:** a stay reported as sold out is a *seeded roll for that
query*, not a consequence of an earlier traveller having taken the room. There is
no capacity calendar, so holds do not deplete inventory. The simulation is
faithful about *pricing dynamics* and deliberately not about *contention*, which
is the right trade for a demonstration and would be the wrong one for a
benchmark. A per-day capacity ledger is recorded as further work.

A hold expires **lazily** — it lapses at the moment somebody reads it, evaluated
as one conditional `UPDATE` — so nothing sweeps the table and there is no
scheduler in this project. Two readers at different clocks cannot disagree about
whether a hold was live, because the transition is written back rather than
recomputed on the way out.

A **Booking.com MCP server** is under consideration as the eventual real
provider, and is recorded here as a candidate rather than a plan: its
availability, licensing and pricing are unverified, and researching them is
explicitly not phase 5's work. The seam is what makes it a later decision instead
of a rewrite.

### 4.5 Itinerary output *(persistence built in phase 3; the views are phase 4)*

Day-by-day plans with a map view, timeline, cost breakdown against budget, and
persistence so plans can be reopened and refined.

**The persistence half exists.** A `trips` table holds each saved plan as one
closed, versioned document — days, stops, times, coordinates and costs — and the
agent writes to it through an approval-gated `save_trip` tool: it proposes the
plan, the user confirms, and only then is anything stored. That is what makes
"the database, not the transcript, is the source of truth for itineraries" a
statement about the system rather than an intention. The map, timeline and
budget *views* over that document are phase 4, and the coordinates the map will
need are already in it.

---

## 5. Data: what is real and what is simulated

The supervisor has approved simulated data, because real booking APIs are
closed, paid, or discontinued. The boundary is deliberate and documented — this
table belongs in the thesis as-is.

| Domain | Source | Status |
|---|---|---|
| Geocoding, points of interest, routing, isochrones | Mapbox, via MCP | **Real** |
| Weather forecast | Open-Meteo | **Real** |
| Currency rates | Frankfurter (ECB) | **Real** |
| Airports, cities, coordinates, airlines | Open datasets, seeded | **Real** |
| ~~Flight prices and availability~~ | — | **Out of scope** — phase 5 covers stays and activities only |
| Accommodation offers | Deterministic generator over real coordinates | **Simulated** — behind a seam and an environment switch, so a real provider can replace it (§4.4) |
| Bookings | Own database | **Simulated** |
| User profiles and history | Own database (seeded for demo) | **Simulated** |
| Hostile MCP server, for the security demonstration | Fixture, harness-only | **Simulated, and deliberately unreachable** — registered by `npm run demo:injection` and never by `buildMcpServers`, so no deployment can connect to it ([`05-security-model.md`](05-security-model.md)) |

Simulation rules: a real skeleton with synthetic content, a **seeded
deterministic generator** so the same query always returns the same result,
realistic price dynamics (season, weekend, lead time, length of stay), and
deliberate failure cases (sold out, over budget, cancelled) so the agent has to
recover from problems rather than always succeeding.

---

## 6. Delivery phases

The repository advances one phase at a time. Each phase has its own plan in
`docs/plans/`.

| Phase | Scope | Outcome |
|---|---|---|
| **1** | Repository bootstrap, backend skeleton, **full authentication system**, email delivery, API documentation | A running, documented, secured API with a real user lifecycle |
| **2** | Agent core: LLM integration, streaming chat endpoint, conversation memory, native weather and currency tools | The agent answers and streams through the API |
| **3** | MCP integration: Mapbox MCP client, custom `travel-profile` MCP server (tools, resources, prompts, elicitation) | The thesis contribution is demonstrable |
| **4** | Frontend: chat interface, agent step visibility, approval cards, option selection, map and itinerary views | Demonstrable end-to-end product |
| **5** | Custom `travel-supply` MCP server, **option selection via tool suspend/resume**, simulated booking flow, approval-gated actions | Depth — and the second of the two human-control primitives |
| **6** | Evaluation, measurement, security demonstration, thesis writing | Results chapter |

Current phase is recorded in `CLAUDE.md`, section 4.

---

## 7. Glossary

| Term | Meaning |
|---|---|
| **LLM** | Large language model. Generates text; cannot act on the outside world by itself. |
| **Tool** | A function the model may request to be called. The application, not the model, executes it. |
| **Agent** | An LLM plus tools plus a decision loop that pursues a goal over multiple steps. |
| **Agent loop** | Reason → act → observe → reason again, until the goal is met. |
| **MCP** | Model Context Protocol. Open standard for connecting AI applications to tools and data. |
| **MCP host** | The AI application that wants to use tools — here, the Itinera backend. |
| **MCP client** | Component inside the host holding a connection to exactly one server. |
| **MCP server** | A program that exposes tools, resources, and prompts over MCP. |
| **Tools / Resources / Prompts** | The three things an MCP server can offer: callable functions, readable context, reusable prompt templates. |
| **Elicitation** | An MCP server asking the user for structured input mid-operation. |
| **HITL** | Human in the loop. The user approves or rejects an agent action before it executes. |
| **Travel profile** | The per-user record of preferences, constraints, saved places, and trip history. |
| **Itinerary** | The generated day-by-day plan; the primary output of the system. |
| **Prompt injection** | Hidden instructions planted in data the agent reads, aiming to hijack its behaviour. |
| **Tool poisoning** | A malicious MCP server describing its tools so as to extract data from other tools. |
