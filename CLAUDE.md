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
| [`docs/plans/01-bootstrap-and-auth.md`](docs/plans/01-bootstrap-and-auth.md) | The currently active implementation plan. |

Plans live in `docs/plans/`. Exactly one plan is active at a time; it is named
in section 4 below.

---

## 3. Hard rules

These are non-negotiable. Violating them breaks the thesis architecture.

1. **Never introduce a dependency that is not listed in `docs/02-tech-stack.md`**
   without first proposing it and getting explicit approval. If approved, add it
   to that document in the same change.
2. **Backend runs NestJS on the Express platform.** Never switch to Fastify —
   `@mastra/nestjs` is Express-only and fails at bootstrap otherwise.
3. **`MastraModule` must be imported last** in `AppModule` and mounted under its
   own prefix. It registers a catch-all controller that will otherwise swallow
   application routes.
4. **The user identity (`userId`) never comes from the LLM.** It is read from a
   verified JWT and injected into the Mastra request context. No agent tool may
   accept `userId` as a model-supplied input parameter.
5. **MCP stays on specification revision `2025-11-25` and
   `@modelcontextprotocol/sdk` major version `1.x`.** The `2026-07-28` revision
   and the v2 SDK packages (`@modelcontextprotocol/server`, `.../client`) are
   explicitly out of scope; they are thesis "further work". Never run an upgrade
   that crosses this line.
6. **No secrets in the repository.** `.env` is git-ignored; `.env.example` is
   committed and must stay in sync with `src/config/env.schema.ts`.
7. **Validation happens at the boundary with Zod.** No unvalidated `any` crosses
   a controller boundary. See `docs/03-backend-conventions.md`.
8. **Do not weaken auth for convenience.** Password hashing parameters, token
   lifetimes, rotation, and rate limits are specified in the plan and are part of
   the thesis contribution.

---

## 4. Current state

- **Active plan:** `docs/plans/01-bootstrap-and-auth.md`
- **Current phase:** Phase 0 — repository bootstrap (nothing implemented yet)
- **Focus:** backend only. The frontend directory exists but is intentionally
  empty; its structure will be decided later and is **not** to be scaffolded
  proactively.

Update this section when a phase completes.

---

## 5. Working agreements

- **Plan before coding.** For any task larger than a single file, state the plan
  and the files you will touch first.
- **Follow the active plan's phase order.** Do not implement a later phase
  because it seems convenient; earlier phases establish contracts the later ones
  depend on.
- **One concern per commit.** Conventional Commits format
  (`feat(auth): ...`, `fix(db): ...`, `docs: ...`, `chore: ...`).
- **When a document and the code disagree, the document is wrong** — update it in
  the same change that changes the code. These documents are the shared memory
  between sessions; stale documents are worse than missing ones.
- **Ask when ambiguous.** Do not invent product behaviour (email copy, business
  rules, UX flows) that is not specified. Ask instead.
- **Serbian in chat, English in the repository.** All code, comments, commit
  messages, documentation, and identifiers are in English. Conversation with the
  repository owner is in Serbian.

---

## 6. Commands

Run from `backend/` unless stated otherwise.

```bash
# infrastructure (from repository root)
docker compose up -d              # PostgreSQL + PostGIS + pgvector, Mailpit
docker compose down               # stop
docker compose down -v            # stop and destroy data

# backend
npm run start:dev                 # watch mode, http://localhost:3000
npm run build
npm run lint
npm run test                      # unit
npm run test:e2e                  # end-to-end

# database (Drizzle)
npm run db:generate               # generate SQL migration from schema changes
npm run db:migrate                # apply migrations
npm run db:studio                 # browse data
npm run db:seed                   # seed development data

# API documentation
npm run openapi:export            # write openapi.json for Postman import
```

Local service endpoints:

| Service | URL |
|---|---|
| API | http://localhost:3000/api/v1 |
| Swagger UI | http://localhost:3000/api/docs |
| OpenAPI JSON | http://localhost:3000/api/docs-json |
| Mailpit (captured emails) | http://localhost:8025 |
| PostgreSQL | `localhost:5432` |

---

## 7. Repository map

```
itinera/
├─ CLAUDE.md              # this file
├─ README.md
├─ docker-compose.yml     # PostgreSQL (PostGIS + pgvector), Mailpit
├─ docs/                  # source of truth for architecture and plans
│  ├─ 00-project-overview.md
│  ├─ 01-architecture.md
│  ├─ 02-tech-stack.md
│  ├─ 03-backend-conventions.md
│  ├─ 04-api-contract.md
│  └─ plans/
│     └─ 01-bootstrap-and-auth.md
├─ backend/               # NestJS 11 API + agent + custom MCP servers
└─ frontend/              # Vite + React 19 (not started — do not scaffold)
```
