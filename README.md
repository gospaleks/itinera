# Itinera

An agentic AI travel-planning web application. A large language model plans
personalised trips through conversation, calling tools that are supplied at
runtime over the **Model Context Protocol (MCP)** — a third-party server
(Mapbox) for geospatial data, and two servers written as part of this project,
for the traveller's profile and for simulated travel supply.

The agent has two distinct ways of handing control back to the person: when it
offers options it pauses and asks *which of these*, and when it wants to write
something durable it pauses and asks *may I*. Those are different questions with
different answer types, and keeping them apart is what stops the traveller from
ratifying a choice the model already made — see
[ADR-0006](docs/adr/0006-two-levels-of-human-control.md).

Itinera is the practical component of a bachelor's thesis at the Faculty of
Electronic Engineering, University of Niš, Department of Computer Science and
Informatics:

> *Agentski AI sistem zasnovan na velikim jezičkim modelima i Model Context
> Protocol-u za inteligentno planiranje putovanja*
> — supervisor: prof. dr Dragan Stojanović

The MCP integration is the contribution; travel planning is the vehicle for
demonstrating it. **The full thesis text (in Serbian) is
[`docs/thesis/zavrsni-rad.pdf`](docs/thesis/zavrsni-rad.pdf).**

**Stack:** NestJS 11 · Mastra · Model Context Protocol · Gemini · PostgreSQL 18
(PostGIS, pgvector) · React 19 · Vite · shadcn/ui · Mapbox

![A saved five-day plan for Lisbon: the itinerary beside a map of its stops](docs/thesis/figures/screenshots/5-05-plan-na-mapi.png)

<table>
  <tr>
    <td width="50%"><img src="docs/thesis/figures/screenshots/5-08-izbor-smestaja.png" alt="The agent pauses and offers four accommodation options to choose from"></td>
    <td width="50%"><img src="docs/thesis/figures/screenshots/5-09-odobrenje.png" alt="The agent asks for approval before writing to the traveller's saved preferences"></td>
  </tr>
  <tr>
    <td><b>Which of these?</b> The agent pauses a search and the traveller picks the option.</td>
    <td><b>May I?</b> Nothing durable is written until the traveller approves it.</td>
  </tr>
</table>

---

## Status

**Complete, and defended in November 2026.** The project is now in maintenance.
The application runs end to end: a traveller signs in, plans a trip in
conversation with an agent that calls tools over MCP, chooses between
accommodation options the agent offers, approves what gets written, and sees the
result on a map and in a list of bookings.

| Phase | Scope |
|---|---|
| 1 | Backend skeleton, full authentication, email, API documentation |
| 2 | Agent core: streaming chat, memory, native tools, scope guardrail |
| 3 | MCP: Mapbox client, `travel-profile` server, approval gate, measurement |
| 4 | Frontend: chat, agent steps, approval cards, map and itinerary, profile |
| 5 | `travel-supply` server, option selection via suspend/resume, bookings |
| 6 | Evaluation, measurement, security demonstration, thesis writing |

How each phase was built and why is in [`docs/plans/`](docs/plans/); the
decisions that shaped it are in [`docs/adr/`](docs/adr/).

Work happens on **`dev`**, which is the default branch. **`main` is moved only
by the Release workflow**: it runs CI on the head of `dev`, deploys the API to
Azure Container Apps and waits until the new version is serving, then advances
`main` and tags the release `vX.Y.Z`, and Vercel deploys the SPA from `main`.
The runbook is [`docs/08-deployment.md`](docs/08-deployment.md), and the
reasoning is [ADR-0008](docs/adr/0008-release-from-dev-with-one-workflow.md).

---

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | **24 LTS** | Node 22 is in maintenance LTS and is not the documented runtime |
| npm | 11 or later | Ships with Node 24 |
| Docker | with Compose v2 or later | Docker Desktop on Windows and macOS |

Check with `node -v` and `docker compose version`.

---

## Quick start

```bash
# 1. infrastructure — PostgreSQL (PostGIS + pgvector) and Mailpit
docker compose up -d --build

# 2. backend
cd backend
cp .env.example .env          # then fill in the JWT secrets
npm ci
npm run db:migrate
npm run db:seed               # optional: two development accounts
npm run start:dev

# 3. frontend — a separate npm project; there is no root package.json
cd ../frontend
cp .env.example .env
npm ci
npm run dev
```

Generate each JWT secret separately — they must differ, and the process refuses
to start if they do not:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

The backend needs `GOOGLE_GENERATIVE_AI_API_KEY` to start. `MAPBOX_ACCESS_TOKEN`
is optional: without it the agent has no map tools and its system prompt says so
truthfully, which is the mode the entire test suite runs in.

[`backend/README.md`](backend/README.md) covers the scripts, every environment
variable, the two MCP servers, the authentication flows and the Postman
collection. [`frontend/README.md`](frontend/README.md) covers the SPA, including
how to develop the chat without spending model quota.

The database image is built locally: no published image carries both PostGIS and
pgvector, so [`infra/db/Dockerfile`](infra/db/Dockerfile) adds pgvector on top of
`postgis/postgis:18-3.6`. The `--build` flag is only needed the first time and
after that file changes.

### Verify the infrastructure

```bash
docker compose exec db psql -U itinera -d itinera \
  -c "select name, default_version from pg_available_extensions
      where name in ('postgis','vector');"
```

Then open Mailpit at <http://localhost:8025>.

### Service endpoints

| Service | URL |
|---|---|
| Web application | <http://localhost:5173> |
| API | <http://localhost:3000/api/v1> |
| Swagger UI | <http://localhost:3000/api/docs> |
| OpenAPI JSON | <http://localhost:3000/api/docs-json> |
| Mailpit — captured email | <http://localhost:8025> |
| PostgreSQL | `localhost:5432`, user/password/database `itinera` |

No email leaves the machine in development: the application always speaks SMTP,
and Mailpit captures everything it sends.

### Stopping

```bash
docker compose down       # stop, keep data
docker compose down -v    # stop and destroy data, including itinera_test
```

---

## Documentation

Everything architectural lives in [`docs/`](docs/), which is the source of truth
for this repository — when a document and the code disagree, the document is
updated in the same change.

| Document | What it covers |
|---|---|
| [`docs/00-project-overview.md`](docs/00-project-overview.md) | Domain, scope, delivery phases, glossary |
| [`docs/01-architecture.md`](docs/01-architecture.md) | System architecture, module structure, auth design |
| [`docs/02-tech-stack.md`](docs/02-tech-stack.md) | Every technology, its version, and why it was chosen |
| [`docs/03-backend-conventions.md`](docs/03-backend-conventions.md) | Coding rules, validation, errors, security, testing |
| [`docs/04-api-contract.md`](docs/04-api-contract.md) | Canonical HTTP endpoint catalogue |
| [`docs/05-security-model.md`](docs/05-security-model.md) | Threat model for the agentic surface: injection vectors, what actually stops each |
| [`docs/06-frontend-conventions.md`](docs/06-frontend-conventions.md) | How the frontend is written — the authority, not plan 04 |
| [`docs/07-agent-skills.md`](docs/07-agent-skills.md) | Installed agent skills, and where their generic advice is wrong here |
| [`docs/08-deployment.md`](docs/08-deployment.md) | How it is deployed — Vercel, Azure Container Apps, Neon — and the one-off setup to reproduce it |
| [`docs/eval/`](docs/eval/README.md) | Measured results and their protocols. The tables are generated — never hand-edited |
| [`docs/adr/`](docs/adr/) | Architecture decision records |
| [`docs/plans/`](docs/plans/) | Implementation plans, one per phase |
| [`backend/README.md`](backend/README.md) | Running the API: scripts, configuration, MCP servers, flows, Postman, Docker |
| [`frontend/README.md`](frontend/README.md) | Running the SPA, and developing the chat without model quota |

[`CLAUDE.md`](CLAUDE.md) is the entry point for AI-assisted sessions: hard rules,
current state, and where new knowledge belongs.

---

## What is real and what is simulated

Real booking APIs are closed, paid, or discontinued, so travel supply is
simulated — with the supervisor's approval, and the boundary is documented
rather than hidden.

**Real:** geocoding, points of interest, routing and isochrones (Mapbox);
weather (Open-Meteo); currency rates (Frankfurter/ECB); destination coordinates
curated from [GeoNames](https://www.geonames.org) (CC BY 4.0).

**Simulated:** accommodation and activity offers, and bookings. **Flights are
out of scope** by decision — stays and activities carry the same demonstration
at less than half the data work.

The simulation is **seeded, not mocked**. A single `SEED` fixes the catalogue,
so the same query on the same day returns the same answer on any machine, and
prices move with the four levers hotel revenue management actually uses: season,
weekend, lead time and length of stay. Sold-out and minimum-stay cases are
reproducible, so the agent has real failures to recover from.

One limitation is stated rather than hidden: **a stay reported as sold out is a
seeded roll for that query, not a consequence of an earlier traveller having
taken the room.** There is no capacity ledger, so holds do not deplete
inventory. The simulation is faithful about pricing dynamics and deliberately
not about contention.

All of it sits behind one interface and one environment variable
(`SUPPLY_PROVIDER`), so a real provider can replace it without touching a tool,
a route, a schema or a screen. Setting it to `off` removes the capability
entirely — and the agent then says it cannot search for stays because the tool
is absent, not because it was told to say so.

No real money and no real reservations are involved at any point.

---

## License

All rights reserved. The source is published so it can be read; no licence to
use, copy, modify or redistribute it is granted.
