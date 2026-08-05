# Itinera

An agentic AI travel-planning web application. A large language model plans
personalised trips through conversation, calling tools that are supplied at
runtime over the **Model Context Protocol (MCP)** — a third-party server
(Mapbox) for geospatial data, and servers written as part of this project for
the user's travel profile and simulated travel supply.

Itinera is the practical component of a bachelor's thesis at the Faculty of
Electronic Engineering, University of Niš, Department of Computer Science and
Informatics:

> *Agentski AI sistem zasnovan na velikim jezičkim modelima i Model Context
> Protocol-u za inteligentno planiranje putovanja*
> — supervisor: prof. dr Dragan Stojanović

The MCP integration is the contribution; travel planning is the vehicle for
demonstrating it.

---

## Status

**Phase 1 of 6 is complete.** The backend is a running, documented, rate-limited
NestJS API with the whole email-and-password account lifecycle — registration,
sessions with refresh-token rotation and reuse detection, optional email
verification, password recovery and change — behind 131 passing tests against a
real PostgreSQL and a real SMTP server.

**Phase 2 — the agent core — is next.** The frontend directory stays intentionally
empty until phase 4. Current progress is tracked in [`CLAUDE.md`](CLAUDE.md) §4;
how phase 1 was built and why is in
[`docs/plans/01-bootstrap-and-auth.md`](docs/plans/01-bootstrap-and-auth.md).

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
```

Generate each JWT secret separately — they must differ, and the process refuses
to start if they do not:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

[`backend/README.md`](backend/README.md) covers the scripts, every environment
variable, the authentication flows, and the Postman collection.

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
| [`docs/adr/`](docs/adr/) | Architecture decision records |
| [`docs/plans/`](docs/plans/) | Implementation plans, one active at a time |
| [`backend/README.md`](backend/README.md) | Running the API: scripts, configuration, flows, Postman, Docker |

[`CLAUDE.md`](CLAUDE.md) is the entry point for AI-assisted sessions: hard rules,
current state, and where new knowledge belongs.

---

## What is real and what is simulated

Real booking APIs are closed, paid, or discontinued, so travel supply is
simulated — with the supervisor's approval, and the boundary is documented
rather than hidden.

**Real:** geocoding, points of interest, routing and isochrones (Mapbox);
weather (Open-Meteo); currency rates (Frankfurter/ECB); airports, cities and
coordinates from open datasets.

**Simulated:** flight prices and availability, accommodation offers, and
bookings — generated deterministically, so the same query always returns the same
result, including deliberate failure cases the agent has to recover from.

No real money and no real reservations are involved at any point.
