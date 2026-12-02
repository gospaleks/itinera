# 02 — Technology Stack

> Every technology used, the version to target, and why it was chosen.
> **Read before adding any dependency.** Adding something not listed here
> requires approval and an update to this document in the same change.
>
> Version information verified 2026-07-31. Re-verify with `npm view <pkg> version`
> before installing; the numbers below are the state at project start, not
> permanent truth.

---

## 1. Summary

| Layer | Choice | Rejected alternative | Deciding reason |
|---|---|---|---|
| Runtime | Node.js 24 LTS | Node 22 | 22 moved to maintenance LTS; 24 is active LTS with the longer support window |
| Language | TypeScript 5.x, `strict` | JavaScript | Type safety is load-bearing across the agent tool contract |
| Backend framework | NestJS 11 on **Express 5** | Fastify platform | Every `app.use()` in `main.ts` is Express middleware and the streaming response writes to the Express `Response` |
| ORM | **Drizzle ORM** + Drizzle Kit | TypeORM | Native PostGIS `geometry` and pgvector support; both are hard requirements |
| Database | PostgreSQL 18 + PostGIS 3.6 + pgvector 0.8.2 | MongoDB | One engine for relational domain, geospatial queries, vector search, and agent memory |
| Validation | **Zod** + `nestjs-zod` | `class-validator` DTOs | One schema drives validation, TypeScript types, and OpenAPI; the same schemas describe agent tools later |
| API docs | `@nestjs/swagger` 11.x | Hand-written OpenAPI | Generated from code, exported to Postman |
| Auth | Passport (`local`, `jwt`) + JWT access/refresh | Server-side sessions | Stateless, works with streaming responses, no shared session store |
| Password hashing | **argon2id** | bcrypt | OWASP default for new systems; memory-hard, no 72-byte limit |
| Email | **Nodemailer** + typed TypeScript templates | `@nestjs-modules/mailer` + Handlebars | No template files to copy into `dist/`, no template engine dependency, typed props |
| Email in development | **Mailpit** | Real SMTP, Ethereal | Zero configuration, nothing leaves the machine, web UI to inspect messages |
| Rate limiting | `@nestjs/throttler` | Custom middleware | First-party, per-route configuration |
| Agent framework | Mastra 1.x, mounted by first-party controllers | Bare AI SDK, LangGraph.js | Ships an MCP client *and* server, approval primitives, memory, tracing. The first-party NestJS adapter was evaluated and rejected — `docs/adr/0002` |
| MCP | Spec **2025-11-25**, `@modelcontextprotocol/sdk` **^1.x** | Spec 2026-07-28, SDK v2 | v2 SDK is prerelease; Mastra and Mapbox do not negotiate the new revision yet |
| Frontend | Vite 8 + React 19 + Tailwind v4 + shadcn/ui (**Base UI** generation) | Next.js | The backend is NestJS; Next.js would add a second server for nothing. Scaffolded at plan 04 stage 0 — dependencies in §7 |
| Orchestration | Docker Compose | Kubernetes, cloud | Local, reproducible, sufficient for a defence |

---

## 2. Backend dependencies

### 2.1 Phase 1 — install these

```jsonc
{
  // framework
  "@nestjs/common": "^11",
  "@nestjs/core": "^11",
  "@nestjs/platform-express": "^11",   // Express platform — NOT Fastify
  "@nestjs/config": "^4",
  "@nestjs/swagger": "^11",
  "@nestjs/throttler": "^6",
  "@nestjs/terminus": "^11",           // health checks
  "reflect-metadata": "^0.2",
  "rxjs": "^7",

  // database
  "drizzle-orm": "^0.45",
  "pg": "^8",
  "drizzle-kit": "^0.31",              // devDependency

  // validation and contracts
  "zod": "^4",
  "nestjs-zod": "^5",

  // authentication
  "@nestjs/passport": "^11",
  "@nestjs/jwt": "^11",
  "passport": "^0.7",
  "passport-local": "^1",
  "passport-jwt": "^4",
  "argon2": "^0.45",
  "cookie-parser": "^1.4",

  // email
  "nodemailer": "^9",

  // operations
  "helmet": "^8",
  "nestjs-pino": "^4",
  "pino-http": "^11",
  "pino-pretty": "^13"                 // devDependency
}
```

Type packages: `@types/passport-local`, `@types/passport-jwt`,
`@types/cookie-parser`, `@types/nodemailer`, `@types/pg`.

**Versions reconciled at the phase 1 boundary (2026-08-02).** Two lines moved
from what this document originally pinned, per the re-verification rule in §4.5:

- **`nodemailer` `^7` → `^9`.** 9.0.3 is current. The surface this project uses —
  `createTransport` with SMTP settings, `sendMail` with `html` and `text` — is
  unchanged across those majors, and defending a library two majors behind with
  no recorded reason is worse than defending the upgrade. Note that
  `@types/nodemailer` tracks the v8 line; adequate here, since nodemailer ships
  no types of its own and the used surface predates the gap.
- **`pino-http` `^10` → `^11`.** The document was simply stale: `nestjs-pino`
  4.6.1 accepts `^6` through `^11`.

Installed and verified: NestJS 11.1.28, Zod 4.4.3, nestjs-zod 5.5.0,
drizzle-orm 0.45.2, drizzle-kit 0.31.10, argon2 0.45.1, PostGIS 3.6.4,
pgvector 0.8.5.

### 2.2 Phase 2 — agent runtime (installed 2026-08-06)

Pinned **exact** — no `^` — unlike everything in §2.1. Two reasons, both from
`docs/plans/02-agent-core.md` §5: the June 2026 `@mastra` republishing incident
(a weaponized burst of 140+ packages adding an `easy-day-js` dependency; a
lockfile-level test, `src/__tests__/supply-chain.spec.ts`, asserts that package
never enters the tree), and Mastra's release cadence — several releases a week,
with real API drift inside a major. A floating range would make every install a
potential API change.

| Package | Pinned | Note |
|---|---|---|
| `@mastra/core` | 1.57.0 | Plan 02 was written against 1.55.0; re-verified and bumped at install per §4.5 |
| `@mastra/memory` | 1.26.0 | |
| `@mastra/pg` | 1.19.0 | `PostgresStore` — threads, messages, traces in the application's PostgreSQL |
| `@mastra/ai-sdk` | 1.7.2 | AI SDK-compatible streaming |
| `@mastra/observability` | 1.16.5 | `MastraStorageExporter` (the artist formerly known as `DefaultExporter`) |
| `ai` | 6.0.244 | Mastra 1.x tracks the AI SDK **v6** contract; v7 exists and is deliberately not used (§4 rule 3) |

**`@mastra/nestjs` was installed and then removed** in stage 1 of plan 02, and
must not be reintroduced. Its `prefix` option mounts nothing (the controller is
`@Controller()` + `@All('*')`, registering at the application's global prefix),
it never sets `MASTRA_RESOURCE_ID_KEY` from the authenticated user, and its
catch-all exposes roughly thirty route groups including
`POST /workspaces/:id/fs/write`. The agent surface is first-party controllers
under `/api/v1/agent` instead. Full evidence, alternatives and the condition
that would justify revisiting this are in
[`docs/adr/0002-first-party-agent-http-surface.md`](adr/0002-first-party-agent-http-surface.md).

**Jest needs a flag to import and run Mastra.** Two problems, one fix.
`@mastra/core`'s CommonJS bundle requires ESM-only packages, and executing an
agent makes Mastra resolve part of its model pipeline with a dynamic `import()`.
Node 24 handles both, so the built application and every script run unmodified;
Jest's VM handles neither. Both `npm test` and `npm run test:e2e` therefore
invoke `node --experimental-vm-modules node_modules/jest/bin/jest.js` rather
than the `jest` binary — running `npx jest` directly skips the flag and fails.
The shared settings and the full reasoning are in
`backend/jest.esm-interop.js`.

### 2.3 Phase 3 — MCP toolchain (installed 2026-08-12)

Pinned **exact**, for the §2.2 reasons and for one more that is specific to
these two packages: the MCP specification revision is a *dependency* property
here, not a code property, so a caret range is the one thing that could move the
thesis off the standard it claims to implement.

| Package | Pinned | Note |
|---|---|---|
| `@mastra/mcp` | **1.15.0** | **Not `latest`.** The last version on the v1 SDK line — see below |
| `@modelcontextprotocol/sdk` | 1.30.0 → **1.32.0** (§4.3) | Already a transitive dependency of both `@mastra/core` and `@mastra/mcp`; declared directly so the tree cannot be moved off `1.x` without editing `package.json` |

Everything deduplicates onto a single `@modelcontextprotocol/sdk@1.30.0` — the
copy `@mastra/core@1.57.0` was already resolving to. The install added 61 lines
to the lockfile.

**`@mastra/mcp@1.16.0` cannot be used, and this is the whole reason the pin is
exact.** The §3.4 trap — "v2 is a package *rename*, not a version bump" — stopped
being theoretical between the writing of plan 03 and its stage 0, and the version
boundary turned out to be a single minor release:

| Version | MCP SDK dependency |
|---|---|
| `@mastra/mcp@1.15.0` | `@modelcontextprotocol/sdk@^1.29.0` |
| `@mastra/mcp@1.16.0` | `@modelcontextprotocol/{core,client,server,server-legacy,node}@2.0.0` |

So `npm install @mastra/mcp` — with no version, the obvious command — installs
revision 2026-07-28 and breaks CLAUDE.md hard rule 5, with no compile error and
nothing visibly different at runtime. `src/mcp/__tests__/mcp-sdk-boundary.spec.ts`
is what turns that into a failing test: it reads `package-lock.json` (not
`package.json`, so a v2 package arriving three levels down as somebody else's
dependency is caught too), asserts none of the five v2 package names appear at
any path, and asserts every installed `@modelcontextprotocol/sdk` copy is `1.x`
and that at least one exists.

**What the version freeze costs.** Plan 03's peer-range risk (risk 1) resolved
the other way: `@mastra/mcp@1.15.0` declares `@mastra/core: >=1.0.0-0 <2.0.0-0`,
a wide window that accepts the pinned 1.57.0 comfortably, so the *core* pin is
unconstrained. What is frozen is `@mastra/mcp` itself, which will keep releasing
on the v2 line — every later feature and fix in that package is now out of reach
until the project migrates revisions, which is Further Work by decision (§3.4).
That is the accepted price of the standard the thesis analyses.

---

## 3. Decision records

### 3.1 ORM: Drizzle, not TypeORM

**Decision: Drizzle ORM with Drizzle Kit for migrations.**

The deciding factor is column types. PostGIS geometry and pgvector vectors are
not optional extras in this project — geospatial queries drive itinerary
planning, and vector similarity drives semantic recall of past trips.

- **Drizzle** has a native `geometry` column type
  (`geometry('location', { type: 'point', mode: 'xy', srid: 4326 })`), documented
  pgvector support, and GiST index support through its index API.
- **TypeORM** has neither as a first-class type; both require raw SQL or custom
  transformers.

Supporting reasons:

- **Coexistence with Mastra.** `@mastra/pg` manages its own tables in the same
  database. Drizzle is SQL-first and only ever manages the schema you declare,
  so scoping it to application tables is natural. An ORM that expects to own the
  whole schema would fight the migration tool over Mastra's tables.
- **No runtime reflection**, so behaviour is predictable and close to the SQL
  actually executed — which matters when the thesis has to explain query
  behaviour.
- **Type inference end to end**, including query results, without decorators.

**What TypeORM would have been better at**, stated honestly for the defence:
first-party NestJS integration (`@nestjs/typeorm`) versus a hand-written
provider here, and a decorator-based entity model that is more familiar in the
NestJS ecosystem. TypeORM 1.0 shipped in May 2026 and its maintenance situation
has genuinely improved, so this is a real trade-off, not a dismissal — the
geospatial and vector requirements simply outweigh it.

**Integration approach:** a plain NestJS provider that constructs a `pg.Pool` and
a Drizzle client, exported from a global `DatabaseModule`. Community
Drizzle-NestJS modules exist but vary in maintenance quality, and the provider is
about fifteen lines — more transparent, and easier to explain.

### 3.2 Validation: Zod with nestjs-zod, not class-validator

Zod is already the natural schema language for the rest of the project: agent
tool inputs and outputs are Zod schemas, so using `class-validator` for HTTP
would mean maintaining two parallel schema systems for the same concepts.

`nestjs-zod` bridges Zod to NestJS: `createZodDto` turns a schema into a class
NestJS can use as a DTO, a validation pipe enforces it, and `zodToOpenAPI` feeds
`@nestjs/swagger`. One schema produces the runtime validator, the TypeScript
type, and the OpenAPI documentation.

Note that plain `@nestjs/swagger` cannot read raw Zod schemas; `nestjs-zod` is
what makes the combination work.

### 3.3 Email: Nodemailer with TypeScript templates

**Decision: Nodemailer directly, wrapped in a project-owned `MailModule`, with
email templates as typed TypeScript functions.**

A template is a function, not a file:

```ts
export function passwordResetEmail(p: { name: string; resetUrl: string; expiresInMinutes: number }): EmailContent
```

returning `{ subject, html, text }`.

Rejected: `@nestjs-modules/mailer` with Handlebars. It is more popular, but:

- `.hbs` files are not copied into `dist/` unless `nest-cli.json` asset
  configuration is added — a recurring source of "works in development, breaks in
  Docker" failures. TypeScript templates compile with the rest of the code.
- For four simple transactional emails, a template engine adds a dependency,
  path configuration, and a loss of type checking, in exchange for nothing.
- Template props are type-checked, so a renamed field is a compile error rather
  than a blank space in a delivered email.

**Styling:** deliberately minimal. Inline styles, a single-column table layout, no
MJML, no react-email, no CSS framework. These are transactional emails for a
demo; the content matters and the packaging does not.

**Development:** Mailpit in Docker Compose. The application always speaks SMTP;
only the host and port change between development and production, so the code
path under test is the real one. Production points at the `@gospaleks.rs`
mailbox.

**`send()` never throws.** A failed verification email must not fail the
registration that triggered it — the account exists, the user can request
another, and turning a mail outage into a 500 would lose the account instead.
Callers get a boolean they may ignore; the reason is logged either way. The
transport also carries explicit connection, greeting and socket timeouts,
because those are what the readiness probe waits on: an SMTP host that accepts a
connection and then goes quiet would otherwise hang `/health/ready` rather than
fail it.

**Deliverability note:** SPF, DKIM, and DMARC records on `gospaleks.rs` determine
whether mail lands in an inbox or in spam. Irrelevant for a local demo, worth
five minutes before showing it to anyone else.

### 3.4 MCP: revision 2025-11-25 and SDK 1.x

**Decision: build on specification revision 2025-11-25 with
`@modelcontextprotocol/sdk` pinned to `^1.x`.**

The 2026-07-28 revision was published on schedule on 28 July 2026 — three days
before implementation started. It is the largest change since MCP was created:
a stateless core (the `initialize` handshake and protocol-level sessions are
removed), a governed extensions framework, MCP Apps for server-rendered UI, a
Tasks extension for long-running operations, OAuth 2.1 and OIDC alignment in
authorization, and a formal deprecation policy with a minimum twelve-month
transition window.

It is nonetheless the wrong base for this project right now:

1. The v2 TypeScript SDK ships as **new packages** (`@modelcontextprotocol/server`,
   `@modelcontextprotocol/client`) at prerelease versions, with the maintainers
   stating that stable v1 releases remain the recommendation for anything that is
   not an experiment.
2. Two hard dependencies — `@mastra/mcp` and the Mapbox MCP server — negotiate
   only pre-2026 protocol versions today. **[Half-corrected 2026-08-12]** this
   was true of every `@mastra/mcp` release up to and including 1.15.0, and
   stopped being true at 1.16.0, which moved to the v2 packages outright. It is
   now a statement about the *pinned* version rather than about the package —
   see §2.3.
3. The demo is roughly a month away. A prerelease protocol library in the
   critical path is an unnecessary risk.
4. The twelve-month deprecation window means everything used here keeps working
   well past the defence date.

**Trap to avoid:** v2 is a package *rename*, not a version bump of
`@modelcontextprotocol/sdk`. A dependency scanner watching the old package name
will report the project as up to date while a whole major version behind. Stay
on `@modelcontextprotocol/sdk` deliberately, and pin `^1.x`.

**The trap sprang on 2026-08-12, one level up.** It did not arrive as a scanner
misreport but as an ordinary transitive bump: `@mastra/mcp@1.16.0` swapped
`@modelcontextprotocol/sdk` for the five v2 packages, so installing that
package's `latest` tag adopts revision 2026-07-28 silently. §2.3 records the
pin, the evidence and the lockfile-level test that now enforces it. Point 1
above — "stable v1 remains the recommendation for anything that is not an
experiment" — is unchanged by this; what changed is that the ecosystem began
moving anyway, which is precisely why the boundary is asserted mechanically
rather than trusted.

**How this appears in the thesis:** the theory chapter compares the stateful
(2025-11-25) and stateless (2026-07-28) architectures — handshake removal,
implications for horizontal scaling without sticky sessions, the extensions
model, the deprecation policy — and justifies the chosen base on ecosystem
maturity. Migration to the new revision goes in *Further Work*. Few
undergraduate theses can say the standard they analyse changed its core during
the writing; that is an asset, not a problem.

### 3.5 Authentication parameters

**argon2id**, using the OWASP Password Storage Cheat Sheet baseline:

```ts
{ type: argon2id, memoryCost: 19456 /* 19 MiB */, timeCost: 2, parallelism: 1 }
```

The alternative equivalent profile is 46 MiB with `timeCost: 1`. Benchmark on
the target machine and choose the variant that lands in roughly 250–500 ms per
hash; document whichever is used.

**Measured in stage 4** on the development machine (Node 24.18.1, argon2 0.45.1,
twelve samples after a warm-up): **median 57 ms per hash, 58 ms per verify** at
the 19456 / 2 / 1 baseline. That is below the band above, and the baseline is
kept regardless. Three reasons: 19 MiB × 2 passes is the figure OWASP publishes
as sufficient rather than as a starting point; the floors in
`backend/src/config/env.schema.ts` are written against it, so raising the default
would mean raising them too; and the speed of one development laptop says
nothing about the machine a deployment would land on. The parameters are
configuration and are floor-validated, so a deployment that wants more raises
`ARGON2_MEMORY_COST` without a code change. The measurement is repeated in a
comment on `PasswordService` so it is visible where the cost is paid.

bcrypt remains safe but is not memory-hard and silently truncates passwords at
72 bytes. For a new system in 2026 the recommendation is argon2id.

**GitHub OAuth is deferred.** It was in earlier planning and is now out of scope
for the demo. The schema leaves room for it (`password_hash` is nullable), and
adding an `oauth_accounts` table plus a strategy later is a contained change.
`passport-github2` remains the maintained fork if it is revisited.

### 3.6 Node 24, PostgreSQL 18

Node 22 entered maintenance LTS; Node 24 is active LTS and has the longer
support runway. Mastra requires at least Node 22.13, so 24 satisfies it.

PostgreSQL 18 is generally available and supported by PostGIS 3.6 and pgvector
0.8.2. Use **pgvector 0.8.2 or later** — earlier versions carry a buffer overflow
in parallel HNSW index builds (CVE-2026-3172).

PostgreSQL 18 also ships a native **`uuidv7()`**, which this project uses for
every primary key. A v7 identifier embeds a timestamp in its high bits, so keys
are generated in ascending order: inserts append to the right edge of the B-tree
instead of dirtying a random page each time, and rows sort by creation without a
secondary index. The cost is that an id discloses when its row was created —
irrelevant here, where `created_at` sits in the same row anyway. Before 18 this
would have meant an extension or application-side generation.

### 3.7 Container base image: Debian, not Alpine

`backend/Dockerfile` builds on `node:24-bookworm` and ships on
`node:24-bookworm-slim`. Alpine would produce a smaller image and would work —
`argon2` 0.45 ships prebuilt binaries for musl as well as glibc, loaded by
`node-gyp-build` at require time, which is also why npm 12's blocking of install
scripts costs nothing here.

It is still the wrong trade for this project. The single native dependency in the
tree is the one that hashes every password and verifies every login, and a musl
build of it is the least-exercised path in a stack that is otherwise pure
JavaScript. The image is a thesis deliverable run a handful of times, not a fleet:
100 MB is worth less than not having to debug argon2 under musl at all. Revisit
only if the image is ever deployed for real.

The image is not used for development. `npm run start:dev` on the host against
the compose containers stays the workflow (`docs/01-architecture.md` §7).

### 3.8 Outbound HTTP: the runtime's `fetch`, not an HTTP client

Phase 2 stage 5 added the first outbound HTTP in `src/` — the two native agent
tools call Open-Meteo and Frankfurter. **axios was proposed and declined**, and
no HTTP client was added; `backend/src/agent/tools/http.ts` is the whole
transport layer, built on Node 24's built-in `fetch`.

The surface being served is three GET requests with a query string and a JSON
body: no auth, no retries, no interceptors, no uploads, no cookies. Against
that, four arguments:

1. **It removes no code.** `fetch` + `URLSearchParams` + `AbortSignal.timeout()`
   already covers the requirement inside the `requestJson()` helper, and that
   helper exists regardless because these responses must be **Zod-parsed** —
   they are parallel arrays and optional fields from services we do not control,
   under `noUncheckedIndexedAccess`. axios would sit *under* `requestJson`, not
   replace it.
2. **Dependency surface.** This repository keeps a supply-chain assertion in its
   test suite (`src/__tests__/supply-chain.spec.ts`, §4.1) because of the June
   2026 `@mastra` incident. axios pulls `follow-redirects`, `form-data` and
   `proxy-from-env`, and carries its own advisory history. The built-in adds
   nothing to the tree.
3. **Testing.** An injected `fetch` is a smaller seam than `jest.mock('axios')`
   or an injected axios instance. The repository contains **zero** `jest.mock`
   calls, and §5 below records how fragile the Jest/ESM setup already is — one
   fewer package inside it is a concrete gain. `nock` and `msw` were rejected on
   the same ground.
4. **Idiom.** Every `createTool` example in the installed Mastra docs uses
   `fetch` with `{ signal: abortSignal }`, and `test/support/mailpit.ts` already
   uses the global `fetch`.

Revisit only if a later phase needs retries, interceptors, or a growing number
of HTTP integrations. Phase 3's MCP integrations do not count toward that, and
for two different reasons. Mapbox runs over **stdio**, a different transport
entirely. Stage 4's Frankfurter twin *is* HTTP — but it is spoken by
`@mastra/mcp`'s own Streamable HTTP transport, not by anything in
`src/agent/tools/http.ts`, and the seam it exposes is
`fetch?: MastraFetchLike`. So argument 3 above got stronger rather than weaker:
the library's single injection point is a `fetch`, which is what lets
`src/mcp/__tests__/frankfurter-client.spec.ts` drive a **real `MCPClient`**
through a full JSON-RPC handshake with no network at all.

### 3.9 External services used by the agent tools

The two native ones are keyless and free for non-commercial use, which is why
neither base URL is an environment variable
(`docs/03-backend-conventions.md` §7.1). Mapbox, added in phase 3, is neither —
see the end of this section.

| Service | Endpoint | Notes |
|---|---|---|
| Open-Meteo geocoding | `geocoding-api.open-meteo.com/v1/search` | Resolves a place name to coordinates **and its IANA timezone** |
| Open-Meteo forecast | `api.open-meteo.com/v1/forecast` | Daily variables; **16-day** horizon, enforced before the call |
| Frankfurter | `api.frankfurter.dev/**v2**/rates` | Exchange rates — see below |

**Frankfurter is pinned to v2, and v1 must not be restored.** v1 still responds
and most examples still show it, but it is disqualified for this project on two
counts. It serves only the ~31-currency ECB reference set, which does **not**
include **RSD** — the single most likely currency question from a user planning
travel out of Serbia — and it omits an unsupported code from the response
*silently*: `/v1/2026-08-08?base=EUR&symbols=USD,RSD` answers `200` with
`{"date":"2026-08-07","rates":{"USD":1.1535}}`, half the question quietly
dropped. v2 covers 180 currencies, returns **422** for an unknown code, and
answers with a flat array of `{date, base, quote, rate}` rather than v1's `rates`
map. A unit spec rejects a v1-shaped payload so the older shape cannot creep
back.

The cost of v2 is that it aggregates providers beyond the ECB, so its figures are
not strictly ECB reference rates and it publishes on weekends. That is recorded
rather than hidden: the effective date always travels with the rate, and
`providers=ECB` is available if a later phase wants ECB-only determinism.
Verified against `api.frankfurter.dev/v2/openapi.json` on 2026-08-09.

**Mapbox, added in phase 3, is different in three ways that all needed a
decision.**

| | |
|---|---|
| Reached over | **MCP, not REST** — `@mapbox/mcp-server` spawned over stdio, so this is the only external service the backend does not call with `fetch` |
| Credential | `MAPBOX_ACCESS_TOKEN`, **optional**. Absent means the server is not registered and the agent truthfully stops offering maps |
| Version | Pinned in an **`npx` argument string**, `@mapbox/mcp-server@0.14.0` |

*The version pin is the unusual one.* This is the only dependency in the project
that `package.json` never declares and the lockfile never records, because it is
fetched from the registry at first connect by an argument. Neither hard rule 1
nor `src/__tests__/supply-chain.spec.ts` can see it. A bare
`npx -y @mapbox/mcp-server` would therefore run whatever was published that
morning, inside a repository that pins every Mastra package exact *because of* a
supply-chain incident (§2.2). Pinning in `MAPBOX_PACKAGE`
(`src/mcp/mcp.constants.ts`) restores the property everything else gets from the
lockfile, and `mcp-config.spec.ts` asserts the argument stays pinned. Bumping it
carries the same weight as bumping a lockfile entry: re-run
`npm run verify:mapbox` afterwards, because the advertised tool names are part
of that package's surface and the allowlist is matched against them.

*On the token and the subprocess environment.* `@mastra/mcp` hands the child
`{ ...getDefaultEnvironment(), ...env }` unconditionally — the `inheritDefaultEnv`
option that older material describes does not exist in 1.15.0. That default is
the MCP SDK's fixed OS whitelist (`PATH`, `TEMP`, `USERPROFILE`, `APPDATA`,
`SYSTEMROOT`, … on Windows) and **no application secret is on it**: not this
token, not `GOOGLE_GENERATIVE_AI_API_KEY`, not `DATABASE_URL`, neither JWT
secret. So the subprocess receives the OS essentials plus exactly one variable
chosen deliberately, read from validated configuration rather than from
`process.env`.

*On cost.* Mapbox has **no hard spending cap** and no way to set one. Four
bounds compensate, three in code — a per-turn call budget, the chat rate limit,
and Mastra's own five-step ceiling — and one outside it: the account carries no
payment method, so exceeding the free tier (100 000 geocoding requests and
50 000 map loads a month) suspends the service rather than billing for it. That
is the only genuinely hard limit available, and it is the reason to keep billing
off the account rather than an oversight.

*On what the tools cost the prompt.* 29 tools are advertised, ~2 400 tokens of
descriptions in total; the four-tool allowlist costs ~328 tokens per turn.
Measured by `npm run verify:mapbox` on 2026-08-13, and re-runnable — it prints
the table. **Read those two figures as a floor, not as estimates.** They come
from `estimateTokens`, which assumes 4 characters per token; stage 4 measured
the real ratio for a *serialised tool definition* at **1.57**, against the
provider's own tokeniser (`docs/eval/README.md` §2.4). A JSON Schema is braces,
quotes and keywords, most of them a token each — nothing like prose. The
allowlist's true cost is therefore nearer **800** tokens a turn and the full set
nearer **6 000**. The heuristic is left at 4 for continuity across the figures
already published, not because it is right.

#### Frankfurter over MCP — the measurement twin

Stage 4 adds a **second** external MCP server, and it is the first this project
reaches over **Streamable HTTP** rather than stdio. It exists to be measured
against the native `convert_currency` tool, not to be used.

| | |
|---|---|
| Server | `lineofflight/frankfurter-mcp`, hosted at `https://mcp.frankfurter.dev/` |
| Transport | **Streamable HTTP**, `POST /`. Verified 2026-08-14: a `GET /` answers 405 |
| Upstream | Frankfurter **v2** — the same API version and the same host the native tool calls, which is the entire point |
| Credential | none |
| Registered by | the **eval harness only**. `buildMcpServers` does not return it, so no deployment connects to it |

*Why it is not shipped.* The twin is strictly worse than the native tool at the
same job: MCP `convert` answers `{ amount, currency }` pre-rounded to the target
currency's minor units, with nowhere to report that Frankfurter rolled the date
back over a weekend — which the native tool does report (CLAUDE.md §4.5.44).
Shipping both would put two tools for one job in every prompt at ~594 tokens a
turn, and the measurement found the model choosing the *native* one on 4 turns
out of 4. Reasoning and rejected alternatives in
[ADR-0004](adr/0004-measure-mcp-overhead-at-the-tool-boundary.md).

*The unofficial `anirbanbasu/frankfurtermcp` must not be substituted.* It
defaults to wrapping **v1**, which serves ~31 ECB currencies, excludes RSD, and
drops an unsupported code silently with a 200. A v1 twin would not be a twin: it
would compare two different services and lose the dinar.

*What was measured.* Warm median **29.8 ms** native against **108.0 ms** over
MCP — about 3.6×, or +78 ms a lookup — with this project's own wrapper costing
nothing detectable. Values agree exactly except where the twin's upstream
rounding differs; it also passes the upstream's raw 422 body through to the
model where the native tool produces a sentence. Full protocol, tables and
caveats in [`docs/eval/README.md`](eval/README.md).

*One live-behaviour note.* The server advertises **three** tools — `convert`,
`get_rates`, `list_currencies` — not the four plan 03 §5 lists;
`list_providers` is not advertised. Same class of drift as the "Mapbox has 9
tools" figure, and from the same cause: the list came from documentation rather
than from the server.

### 3.10 Data sources and licences for the simulated catalogue

Added at plan 05 stage 1. Nothing here is a runtime dependency — the catalogue
makes **no network call at all**, at seed time or at query time — so this section
records *provenance* rather than a service. It sits beside §3.9 rather than in §5
because §5 is a table of traps; plan 05 stage 6 task 3 says "§5" and is wrong
about which section, which is recorded in that stage's departure block.

**Destination skeleton: GeoNames, CC BY 4.0.** The ten cities in
`backend/src/mcp/travel-supply/data/destinations.ts` and their 3–5 districts each
carry hand-curated approximate centroids from [GeoNames](https://www.geonames.org).
The attribution is in that file's header, where a reader of the data will see it.
There is no address, no venue and no business in the file: the stays and
activities placed around those centroids are invented by `simulation/`.

**Mapbox was rejected, and it is a legal decision rather than a technical one.**
The obvious shortcut — a seed script that geocodes ten city names through the
Mapbox account this project already has — would breach the Product Terms
(1 October 2025) §2.7, which forbid using geocoding results *"to develop a general
database of points-of-interest, locations, addresses"*; results from the temporary
tier may not be stored at all, and the permanent tier is paid **and carries the
same prohibition**. Since this is the one paid-capable account the project has,
the shortcut would have put it at risk to save an afternoon of curation. Mapbox
stays what it is: the runtime map and the live geospatial tools.

**OpenStreetMap via Overpass was also rejected**, for a softer reason. ODbL's
share-alike attaches to a derivative *database*, and a stored table of places is
close enough to one that the question would have to be answered rather than waved
at. A thesis does not need that argument.

**Open-Meteo geocoding is used by nothing.** Plan 05 offered an optional
`verify:supply-skeleton` script to cross-check the curated centres against it;
stage 1 skipped it and replaced it with an in-suite invariant instead — every
district must sit within 15 km of its city centre — which catches the failure a
cross-check would actually have caught (a transposed coordinate) with no network
and inside `npm test`.

| | |
|---|---|
| **PRNG: `splitmix32`, no dependency** | Eight lines, full 2³² period, seeded from the first four bytes of a SHA-256 over a key. Not cryptographic, which is irrelevant — a hotel price must be reproducible, not unpredictable. `mulberry32` is the equivalent alternative and was a coin toss; a package for eight lines was not considered. **`Math.random` is forbidden** under `mcp/travel-supply/` by a static spec, and so is reading the wall clock inside `simulation/`. |
| **No `@nestjs/schedule`** | Plan 05 decision 4.7: a hold expires *lazily*, evaluated on read, so there is no sweeper. PostgreSQL has no row TTL, and a timer would mean a dependency with exactly one consumer plus multi-instance locking this deployment will never need. A hold that expires the moment somebody looks at it is indistinguishable from one that expired on a timer, for every purpose this demo has. |
| **No new npm package at all** | Stage 1 added none, on either side. Hard rule 1 was never engaged. |

---

## 4. Version pinning policy

1. **Commit the lockfile.** Always.
2. **Pin the MCP SDK to `^1.x`.** Never allow a major upgrade.
3. **Pin one AI SDK major** across the project when phase 2 begins, and match
   whatever `@mastra/ai-sdk` targets by default. Mixing majors produces stream
   format mismatches that are painful to debug.
4. **Freeze dependencies in the week before the defence.** No upgrades, no
   `npm update`, no "quick fix" of a transitive warning.
5. **Re-verify versions at each phase boundary**, not continuously. Mastra
   releases quickly; chasing it mid-phase costs more than it returns.
6. **Never run `npm audit fix --force`.** Read what it proposes first. On
   2026-08-03 it offered to "fix" two advisories by *downgrading*
   `drizzle-kit` 0.31.10 → 0.18.1 and `@nestjs/swagger` 11.4.6 → 11.4.5. The
   first would break `drizzle-orm@0.45`, the config format and every generated
   migration. Transitive advisories are pinned through `overrides` instead —
   see §4.1.

### 4.1 Security overrides on transitive dependencies

`backend/package.json` carries an `overrides` block. Each entry exists because
the vulnerable version is reachable only through a package that offers no
upgrade path, and each is scoped to one dependency edge rather than applied
globally.

| Override | Advisory | Why no direct upgrade | Reachability | Remove when |
|---|---|---|---|---|
| `@esbuild-kit/core-utils` › `esbuild` → `^0.25.12` | GHSA-67mh-4wv8-2f99, moderate — the esbuild dev server answers requests from any origin | `drizzle-kit@0.31.10` is the latest stable release and still declares the deprecated `@esbuild-kit/esm-loader`, even though it already ships `esbuild@0.25.12` and `tsx` directly. Only the `1.0.0-rc` line drops it, and that is out of scope | None. It is a `devDependency`, never present in a production image, and drizzle-kit never starts `esbuild serve` | `drizzle-kit` drops `@esbuild-kit/*` |
| `@ai-sdk/provider-utils` › `undici` → `^6.28.0` | Twelve undici advisories on `<=6.27.0`, worst high (request smuggling, response-queue poisoning) | `@ai-sdk/provider-utils@4.0.41` declares `undici@^5.29.0` and no patched 5.x exists; the only upstream "fix" is `ai@7`, a major this project does not use | Low. `provider-utils` touches undici in exactly one place — `Agent` + `fetch` for its DNS-pinned download fetch — and both APIs are unchanged in 6.x (verified against `dist/index.js` before overriding) | `@ai-sdk/provider-utils` declares `undici >= 6.28` |

A third entry, `@nestjs/swagger` › `js-yaml` → `5.2.3` (GHSA-pm4m-ph32-ghv5),
was **removed on 2026-12-02** because its removal condition was met:
`@nestjs/swagger@11.4.8` depends on `js-yaml@5.5.0` by itself (§4.3).

Both remaining overrides deduplicate onto a copy the tree already contains, so
neither adds an install. The `esbuild` one is deliberately **not** a global pin:
`tsx` keeps its own `0.28.1`, which a global override would have dragged
backwards.

Verified after applying them: `npm audit` reports zero vulnerabilities,
`npm run db:generate` reads `drizzle.config.ts` and reports no drift — which is
the code path that actually uses esbuild — and all 87 specs pass.

### 4.2 Accepted residual advisories

Since phase 2, "zero vulnerabilities" no longer holds — and the honest position
is to document what remains rather than to game the scanner:

- **GHSA-866g-f22w-33x8 — 2 × low** on the aliased
  `@ai-sdk/provider-utils-v5` (a v5-compat copy at `3.0.30` that
  `@mastra/core` pins exactly). Uncontrolled resource consumption in JSON
  response handling, CVSS 4.3: a DoS requiring a malicious *model provider*
  response, and this project's providers are Google and OpenRouter over TLS.
  No patched release exists — the affected range is `<=3.0.97` and the newest
  v3 is `3.0.31` — and `npm audit fix` claims a fix but its dry run is "up to
  date". Overriding the alias to v4 would swap the API contract underneath
  Mastra's compat layer, a worse risk than the advisory. **Remove when**
  `@mastra/core` bumps its pinned alias or a patched `3.0.x` ships.

### 4.3 Dependency security pass (2026-12-02)

When the repository went public, GitHub Dependabot opened **205 alerts** at once
(6 critical, 73 high). That count is inflated: each advisory is counted once per
lockfile and once per patched range, and about a hundred of the frontend alerts
came from the `shadcn` CLI being listed as a runtime dependency (§7.1). One pass
made these changes, all inside the same major version except `nodemailer`:

| Package | From → to | Why |
|---|---|---|
| `@modelcontextprotocol/sdk` (backend, exact pin) | 1.30.0 → **1.32.0** | Direct runtime advisories. **Still 1.x**, so hard rule 5 holds, and `@mastra/mcp@1.15.0` declares `^1.29.0`. `mcp-sdk-boundary.spec.ts` passed afterwards. It also lifts the SDK's `express` → `proxy-addr` 2.0.8, the one critical alert that reached the running API (§4.12.3 of `CLAUDE.md`: a hop-count `TRUST_PROXY` never took the vulnerable subnet path, but the patch costs nothing) |
| `@nestjs/swagger` | 11.4.6 → **11.4.8** | Depends on `js-yaml@5.5.0` itself, which retires the §4.1 override |
| `nodemailer` | 9.1.1 → **10.6.3** | Fourteen advisories, two high (quadratic address parsing, which `register` and `forgot-password` reach with user input). The only breaking change in 10.0.0 is Node ≥ 20. See the DNS trap below |
| `zod` (both projects) | 4.4.3 → **4.6.7** | Memory exhaustion validating oversized constrained collections. Kept identical on both sides (§7.4) |
| `nestjs-zod` | 5.5.0 → **5.6.0** | **Required by the `zod` bump**, see below |
| `axios`, `react-router`, `vite` (frontend) | 1.21.1, 8.5.3, 8.4.1 | Direct advisories |
| `shadcn` (frontend) | `dependencies` → `devDependencies` | §7.1 |
| transitive (`npm audit fix`, never `--force`) | | `handlebars`, `cross-spawn`, `undici`, `hono`, `fast-uri`, `qs`, … |

After the pass the frontend reports **zero** vulnerabilities. The backend has
none left except the two groups below. Both suites are green (737 unit, 263
e2e), and `openapi.json` and the Postman collection were regenerated.

**`nodemailer` 10 cannot send to `localhost` from this network, and the
failure is intermittent.** Version 10 resolves the host with `dns.resolve4` and
`resolve6` before falling back to the OS `dns.lookup`, and it now caps the
whole lookup at `min(dnsTimeout, connectionTimeout)`. That is **5 s** in
`MailService`. `resolve*` asks the network's DNS server and ignores the hosts
file. On the development machine it took **20 s to time out** for `localhost`,
while `lookup` answered in 6 ms. So the deadline fired before the fallback ran,
`sendMail` failed with `EDNS` / `DNS lookup for localhost timed out`, and
`MailService.send` returned `false` exactly as designed. The only visible
symptom was 11 e2e specs in `email-verification` and `password-recovery`
waiting for mail that never came. Whether it reproduces depends on how a given
resolver answers `localhost`, which is why the spec passed when run alone.
`nodemailer` skips DNS entirely for an IP literal, so **`MAIL_HOST` is
`127.0.0.1`, not `localhost`**, in `.env.example` and `ci.yml`. Production's
`mail.gospaleks.rs` is a real name a real resolver answers. A `.env` copied
before this change still says `localhost` and needs the same edit.

**`zod` 4.6 with `nestjs-zod` 5.5 writes a wrong OpenAPI document, and nothing
fails.** Every nullable scalar, such as `avatarUrl`, `homeAirport` or
`currency`, was exported as `{"type":"array","items":{"type":"string"}}` rather
than a nullable string. Runtime validation was unaffected, so every suite stayed
green. Only the regenerated `openapi.json` diff showed it. `nestjs-zod` 5.6.0
exports them correctly again. What remains in that diff is regex text Zod itself
rewrote: the email pattern (same rules, ReDoS-safe form), and `z.iso.datetime()`,
which now requires seconds. Every `datetime` field is a response field
serialised by `toISOString()`, so no request changes meaning.

**Accepted residuals, all behind Mastra.** `@mastra/core` and `@mastra/memory`
report high advisories through `@mastra/schema-compat` → `zod-from-json-schema`
→ a nested `zod` < 4.6.6, and through `image-size` (`@mastra/memory`). The
upstream fix is `@mastra/core@1.87.0` / `@mastra/memory@1.42.0`: thirty minor
releases past the pins that every measured figure in `docs/eval/` was taken on
(§2.2). That upgrade is a project of its own, with a hard-rule-5 check of
whatever `@mastra/mcp` it then needs, and not a security patch. Reachability is
low. The nested Zod converts *this project's own* tool schemas, and
`image-size` sizes images in message history, which this application never
attaches. The rest is development tooling only: Jest 30.5's `babel-plugin-istanbul`
chain, `@nestjs/cli`'s `glob`/`minimatch`, and `js-yaml` 4.x under ESLint. None
of it is in the production image. **Remove when** Mastra is upgraded deliberately.

---

## 5. Known issues and traps

| Trap | Effect | Mitigation |
|---|---|---|
| `MastraModule` registers `@All('*')`, and its `prefix` option does not mount it anywhere | Intercepts unrelated routes; identity cannot be derived from the JWT | Avoided entirely — the agent surface is first-party controllers. `docs/adr/0002` |
| Fastify platform | Every `app.use()` in `main.ts` and the streaming response write are Express | Stay on `@nestjs/platform-express`; note it in the README |
| `@mastra/core`'s CommonJS bundle requires ESM-only packages | Jest fails with `SyntaxError: Unexpected token 'export'`; the built application is unaffected, since Node 24 has `require(esm)` | Run Jest with `--experimental-vm-modules`, which the npm scripts do by invoking `node` directly. Transpiling those packages to CommonJS instead *looks* like it works and then breaks the next trap |
| Mastra resolves part of its model pipeline with a dynamic `import()` | Under Jest's VM this throws `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG`, which Mastra reports as **"Exhausted all fallback models"** — a message that blames the model and hides the runner | The same `--experimental-vm-modules`. Do not chase the model configuration; check that Jest was started through the npm script |
| `toAISdkStream` defaults to `version: 'v5'` | The project pins `ai@6`. The mismatch does not throw — parts silently go missing in the client | Pass `version: 'v6'` explicitly at every call site |
| `@mastra/ai-sdk`'s `toAISdkFormat` | Renamed. It is now declared `(): never` and throws if called | Use `toAISdkStream`. Older Mastra docs and plan 02 §5 still use the old name |
| `Memory` option `options.threads.generateTitle` | Still present in the type definitions, but **throws at runtime**: "The threads.generateTitle option has been moved" | Use the top-level `options.generateTitle` |
| `new MCPServer({ id })` in a CommonJS build | Throws `TypeError: (0 , _sindresorhus_slugify.default) is not a function` before the server is constructed. `MCPServerBase` slugifies a supplied id (`@mastra/core/dist/mcp/index.cjs:121`) and the CJS bundle reaches the function through `__toESM(require('@sindresorhus/slugify'), 1)` — the package is ESM-only, so `require()` already returns an `__esModule`-flagged namespace and the second wrap puts the function at `.default.default`. **This backend is CommonJS**, so it fires every time | Omit `id` from the constructor and call `server.setId(…)` after, which assigns directly and slugifies nothing. `travel-profile.server.ts` does this, and a spec asserts the id took |
| stdout in a stdio MCP server | It **is** the protocol — newline-delimited JSON-RPC — so one `console.log` makes the client's parser fail on a message nobody sent. `console.info` counts, and Mastra's own `ConsoleLogger.info` is `console.info`: `startStdio()` logs through it *after* connecting | Redirect `console.log`/`info`/`debug` onto `console.error` at the top of the entry point, before anything else runs. Fixes every library at once rather than the one that was noticed. Never boot NestJS (pino writes to stdout) |
| `resources/read` in `@mastra/mcp` re-lists before reading | It calls `listResources` again and rejects any URI absent from it with `InvalidParams`, *before* `getResourceContent` runs (`dist/index.js:35366-35372`). A **resource template** with no concrete instances is therefore an advertised capability that always fails | Advertise a template only once `listResources` can enumerate real instances. `traveler://trips/{id}` waits for stage 5's table |
| `MastraPrompt.version` | Deprecated in 1.15.0 and **never sent over the wire** (`dist/server/types.d.ts:47-55`), so it looks like prompt versioning while being invisible to every client | Give a second version a second name (`plan_trip_v2`). Plan 03 stage 2 asks for the field; it is deliberately not used |
| `getPromptMessages`'s return type in the shipped Mastra docs | `dist/docs/references/reference-tools-mcp-server.md:693` says `{ prompt, messages }`; the installed `.d.ts` and the handler at `dist/index.js:35495` say a bare `PromptMessage[]`. Following the doc type-errors, or worse, compiles and returns nothing a client can read | Trust the `.d.ts`. The reference shipped inside a package is not automatically in step with it |
| `@modelcontextprotocol/inspector` as a devDependency | The 2.x line depends on all five v2 SDK packages directly, so installing it puts spec revision 2026-07-28 in the lockfile and fails `mcp-sdk-boundary.spec.ts` — hard rule 5, breached by a tool | Run it through `npx` only, pinned. `verify:mcp-server` pins the `v1-latest` line (`1.0.1`), which is on `@modelcontextprotocol/sdk@^1.25.2` and therefore on the same spec revision as the server it verifies |
| `spawnSync('npx.cmd', …)` on Windows | Since Node's fix for CVE-2024-27980, spawning a `.cmd` without a shell fails with `EINVAL` and an **empty** stdout, stderr and status — indistinguishable from a child that answered nothing | Pass `shell: true` with the command pre-assembled as one string (an args array alongside `shell: true` is deprecated, DEP0190), and always report `result.error`, or a launch failure reads as a silent empty response |
| Mastra initialises its storage lazily, on the first call to any store method | Left alone that call is `close()` at teardown, so ~36 tables of DDL run during shutdown — or inside the first test, where it exceeds the timeout | `AgentModule.onApplicationBootstrap` initialises at boot, and `db:migrate` creates the tables ahead of both |
| Express 5 wildcard syntax | Bare `*` routes throw "Missing parameter name" | Use named wildcards (`/*splat`) |
| MCP SDK package rename | Silent major-version drift | Depend on `@modelcontextprotocol/sdk` only, pinned `^1.x` |
| AI SDK v5 versus v6 stream format | Streamed parts silently missing in the UI | Pin one major; match `@mastra/ai-sdk` |
| LLM free-tier quota | Demo fails with HTTP 429 mid-presentation | Agentic loops spend one request per step; switch to a paid key before the defence. **Measured 2026-08-14:** `gemini-3.6-flash` allows **5 requests a minute and 20 a day** — three times tighter than the lite model's 15/min that `eval:scope` paces for, so a script written against the lite figure exhausts the chat quota |
| `agent.stream()` swallows a mid-stream provider failure | A turn that hit a 429 returns without throwing, so a script counting caught exceptions reports zero failures and a degraded sample looks like a clean one | Count *usable results* rather than absent exceptions. `eval-mcp.ts` compares turns that produced a token figure against turns attempted, and withholds the comparison rather than publishing a median over one turn against a median over two |
| `estimateTokens` (4 chars per token) applied to a **tool definition** | Understates by ~2.5×: a serialised JSON Schema is braces, quotes and keywords, most of them a token each. Measured ratio for a tool definition is **1.57** chars per token | Fine for prose and for relative comparisons; read every absolute tool-cost figure it produces as a floor. The measured method is `usage.inputTokens` on a `model_generation` span — `docs/eval/README.md` §2.4 |
| `allowedHosts` on an `@mastra/mcp` HTTP server definition | Silently ignored — the option **does not exist** in 1.15.0, despite older material listing it. Same class as `inheritDefaultEnv` on the stdio arm | Nothing to do but know it. `connectTimeout` (HTTP-only, default 3 000 ms) is the real option in that area, and is separate from the client-wide `timeout` |
| Repeated failing requests to Frankfurter | Progressive stalling, not a 429: the first invalid-currency calls answer in ~130 ms and later ones take 13–25 s. A measurement loop reports it as transport latency | Measure error cases once rather than N times, and pace the loop. The per-call deadline in `wrapMcpTools` bounds the damage — an unwrapped call held for 25 s where the wrapped one was abandoned at 8 |
| Handlebars templates absent from `dist/` | Emails fail only in the container | Avoided entirely — templates are TypeScript |
| pgvector below 0.8.2 | CVE-2026-3172 | Pin 0.8.2 or later in the Docker image |
| `class-validator` creeping in alongside Zod | Two parallel schema systems | Zod plus `nestjs-zod` only |
| `ConfigModule`'s `validate` option with a **transforming** schema | `@nestjs/config` writes the *validated* result back to `process.env` through `assignVariablesToProcess`, which copies only string, number and boolean values. A variable the schema turns into an array or object never returns, and the next read fails with "expected string, received undefined" | Validate inside the `load` factory instead, not via `validate`. Encountered and fixed in stage 1 |
| `z.coerce.boolean()` on an environment variable | Uses JavaScript truthiness, so the string `"false"` becomes `true` — the setting silently means its opposite | Parse the accepted spellings explicitly; see `envBoolean` in `src/config/env.schema.ts` |
| npm 12 blocks package install scripts by default | Native and postinstall-dependent packages appear installed but may be unusable | Verified in stage 1: `argon2`, `esbuild`/`drizzle-kit` and `eslint` all work with scripts blocked, so no approval is needed and `@scarf/scarf` telemetry stays inert. Re-check after adding a native dependency |
| `pg.Pool` without an `error` listener | node-postgres emits `error` on **idle** clients when the connection drops. Node treats an unhandled `error` event as fatal, so the whole API exits the moment the database restarts — precisely when the readiness probe was supposed to report it | `pool.on('error', …)` in `drizzle.provider.ts`. Encountered for real in stage 2: `docker compose stop db` killed the process |
| A `.ts` file outside `src/` (such as `drizzle.config.ts`) | TypeScript infers `rootDir` from the common ancestor of all compiled files, silently relocating the build to `dist/src/…` and breaking `node dist/main`, the OpenAPI export and the migration runner | `rootDir` and the config file's `exclude` are both pinned in `tsconfig.build.json` |
| `tsBuildInfoFile` outside `outDir` with `deleteOutDir: true` | Every build after the first wipes `dist/`, then TypeScript reads the surviving build info, concludes nothing changed and emits no JavaScript — leaving a `dist/` containing only copied assets | Pinned to `./dist/tsconfig.build.tsbuildinfo`, so it is deleted together with the output |
| `Unsupported route path: "/api/*"` at startup | Cosmetic. It originates inside `SwaggerModule.setup` (absent from runs that do not call it) and NestJS auto-converts it to `/api/{*path}` | Nothing to do, but do not add bare `*` routes of your own — see the Express 5 row above |
| `@types/nodemailer` tracks the v8 line while the runtime is v9 | An unparameterised `Transporter` field defaults its generic to `any`, so `sendMail` results silently become `any` and defeat the strict lint rules | Declare `Transporter<SMTPTransport.SentMessageInfo>` and type the options object as `SMTPTransport.Options`. Do **not** pass a generic to `createTransport` — that selects an overload whose options type no longer accepts `host` |
| An `overrides` entry that npm silently ignores | The old version keeps resolving. Neither `npm install` nor `npm install --package-lock-only` reconsiders a nested `node_modules/<pkg>/node_modules/<dep>` path that is already written into `package-lock.json`; it is treated as settled. A clean resolution of the *same* `package.json` applies the override correctly, which is how the difference was proved | Delete those lockfile entries — and the directory under `node_modules/` — then reinstall. Encountered while adding the `esbuild` override in §4.1 |
| Jest's 5-second default timeout on e2e specs | The first run opens the first database connection and the first SMTP connection inside one test window and loses the race; every warm run afterwards passes, so it reads as flakiness | `testTimeout: 30000` in `test/jest-e2e.json`. The e2e suite talks to the real containers, so `docker compose up -d` is a precondition for `npm run test:e2e` |

---

## 6. Frontend scaffolding — run at plan 04 stage 0 (2026-08-16)

`frontend/` was empty until phase 4 (`CLAUDE.md` §4). The stack in §1 was created
with the pinned command, from the repository root:

```bash
npx shadcn@latest init --name frontend --template vite --preset b1Z6BvbGa --pointer
```

Recorded verbatim because the preset id is opaque: it identifies a specific
shadcn configuration the repository owner chose, and nothing in this repository
would let it be reconstructed. "Initialise shadcn with our preset" is not a
recoverable instruction. `--name frontend` is the one addition to plan 04's
command — the plan's form assumes the shell is already inside the target
directory, and `init` needs `--name` to create the project rather than adopt an
existing one. **Do not re-run it over the populated tree.**

What the preset resolves to, decoded with `npx shadcn@latest preset decode b1Z6BvbGa`
and confirmed against the generated `components.json`:

| Field | Value |
|---|---|
| style | `vega` (`components.json` records `base-vega`) |
| base | **`base` — Base UI (`@base-ui/react`)**, not Radix |
| baseColor / theme / chartColor | `zinc` / `blue` / `blue` |
| iconLibrary | **`hugeicons`** |
| font / fontHeading | `inter` / inherit |
| radius | `large` |
| menuAccent / menuColor | `subtle` / `default` |

The `base` field is the consequential one and the preset code does **not** encode
it — it came from the CLI's default. It decides component APIs (`render` instead
of Radix's `asChild`) and which toast implementation applies; see
[`06-frontend-conventions.md`](06-frontend-conventions.md) §2.1.

The three frontend agent skills — `frontend-design`, `shadcn` and
`vercel-react-best-practices` — were installed in the same stage and are recorded
in [`07-agent-skills.md`](07-agent-skills.md) §3, with the places they mislead in
its §4.

---

## 7. Frontend dependencies (installed 2026-08-16)

`frontend/` is an independent npm project; nothing here is shared with
`backend/`. Versions are as resolved at install, recorded so drift is visible.

### 7.1 From the scaffold

`react` / `react-dom` 19.2.6, `vite` 8, `typescript` 6, `tailwindcss` 4 with
`@tailwindcss/vite`, `@base-ui/react` 1.7, `@hugeicons/react` +
`@hugeicons/core-free-icons`, `@fontsource-variable/inter`, `tw-animate-css`,
`class-variance-authority`, `clsx`, `tailwind-merge`, plus ESLint 10, Prettier 3
with `prettier-plugin-tailwindcss`, and `@vitejs/plugin-react`.

`shadcn` itself was a **runtime** dependency in the scaffold's `package.json`.
`src/index.css` does `@import "shadcn/tailwind.css"`, so the package must resolve
at build time, but no JavaScript from it is bundled. **It moved to
`devDependencies` on 2026-12-02** (§4.3): build time is what `devDependencies`
is for in a SPA, as `vite` itself shows, and the runtime label made Dependabot
report the CLI's whole tree (the MCP SDK, Express, Hono, `cross-spawn`) as
production exposure. That was about a hundred alerts for code that never
reaches a browser.

### 7.2 Added at stage 0

| Dependency | Version | Rationale (hard rule 1) |
|---|---|---|
| `ai` | 6.0.256 | `DefaultChatTransport`, UI-message-stream types, `readUIMessageStream`. **Must stay on the v6 line** — §7.3 |
| `@ai-sdk/react` | 3.0.259 | `useChat` against the backend's AI SDK v6 stream. **Must stay on the v3 line** — §7.3 |
| `@tanstack/react-query` | 5.101.4 | Every non-chat fetch, cache and mutation. There is no React Query v6 |
| `@tanstack/react-query-devtools` | 5.101.4 | dev only |
| `axios` | 1.19.0 → **1.21.1** (§4.3) | HTTP client; chosen for interceptors, which is what makes the single-flight refresh one place instead of every call site |
| `react-router` | 8.3.0 → **8.5.3** (§4.3) | Routing in data mode. **The package is `react-router`, not `react-router-dom`** — v7 consolidated them and v8 removed the old name entirely |
| `react-hook-form` | 7.85.0 | Form state, consumed only through the `FormBase` layer (plan 04 D8) |
| `@hookform/resolvers` | 5.9.0 | `zodResolver`; supports Zod 4 |
| `zod` | 4.4.3 → **4.6.7** (§4.3) | Boundary validation, and **exactly** the backend's version — §7.4 |

Deferred with their consumers, deliberately, because hard rule 1 wants a
consumer rather than an anticipated one: `react-map-gl` + `mapbox-gl` (stage 5,
the trip map) and `vitest` + `@testing-library/react` (stage 6, the smoke suite).

**`sonner` was installed and removed in the same stage.** Plan 04's dependency
table lists it as "shadcn's recommended toast", which is true for Radix and React
Aria projects and false for this one: the scaffold's base is Base UI, and the
shadcn registry's `toast` component wraps `@base-ui/react/toast` and exports
`Toaster`, `toast` and `useToastManager` with no third-party dependency. Adding
`sonner` would have shipped a second toast system alongside a primitive the
project already has.

### 7.2.1 Added at stage 3 (installed 2026-08-17)

| Dependency | Version | Rationale (hard rule 1) |
|---|---|---|
| `@shadcn/react` | 0.3.0 | Arrives transitively with the registry's `message-scroller`. First-party, headless, and it is the whole runtime cost of the chat UI |
| `react-markdown` | 10.1.0 | Renders assistant prose. Emits **plain unstyled HTML**, which is exactly what `typeset` styles, and allows **no raw HTML** by default — load-bearing, since assistant text can quote an untrusted tool result |
| `remark-gfm` | 4.0.1 | Tables, strikethrough and autolinks. The agent writes day-by-day tables |
| `remend` | 1.3.0 | Heals markdown that is still arriving, so an open `**` or fence does not render as literal characters and then reflow. **Zero dependencies**, and it is the package `streamdown` uses internally for this |
| `@fontsource-variable/geist-mono` | 5.3.0 | `--font-mono`, which `typeset` needs for code spans |

`src/typeset.css` is **owned source, not a dependency** — 12 KB downloaded from
`ui.shadcn.com/typeset.css`, committed, and replaced by re-downloading rather
than hand-edited.

**Rejected: Vercel AI Elements.** Plan 04 stages 3–5 were written against it, and
the conflict was left for stage 3 to settle (`06-frontend-conventions.md` §7).
Measured against the live registries on 2026-08-17, the shadcn primitives cost
**one** first-party npm package and AI Elements costs nine third-party ones:
`lucide-react` (a second icon library, in every installed file, against this
project's hugeicons), `use-stick-to-bottom` (duplicating `MessageScroller`,
which the shadcn skill's chat rules forbid replacing),
`streamdown` + `@streamdown/{code,math,mermaid,cjk}` (whose core hard-depends on
**`mermaid`**), `@radix-ui/react-use-controllable-state` (Radix inside a Base UI
application), `motion`, and `nanoid`. What would have been gained is thin: its
`Confirmation` is `Alert` + `Button`, its `Tool` and `ChainOfThought` are
`Collapsible` + `Badge`. And **`Response`, the streaming-markdown component plan
04 names, no longer exists in AI Elements** — markdown moved inside its `message`
via streamdown. Its sources were read as reference; none was installed.

**Rejected: `streamdown`.** The markdown renderer AI Elements now uses. It ships
its own Tailwind classes, which would fight `typeset` rather than compose with
it, and its dependency list is 16 packages including `mermaid`.

**Rejected: `@shadcn/helpers`.** It provides exactly the scripted transport
stage 3 wanted (`createChat().user().assistant()`), and **cannot be installed
here**: both published versions (0.1.0, 0.2.0) declare
`peer ai@">=7.0.0 <8"`, while this project is pinned to the v6 line against the
backend (§7.3). Taking it past its peer range for a development convenience is
the shape of mistake hard rule 5 exists to prevent. The fixtures in
`src/features/chat/transport/scriptedTransport.ts` replace it, are dev-only, and
emit chunk shapes copied from the live wire — including the two-part Mastra
approval event, which `@shadcn/helpers`' generic `needsApproval` does not
produce.

### 7.2.2 Added at stage 5 (installed 2026-08-19)

| Dependency | Version | Rationale (hard rule 1) |
|---|---|---|
| `react-map-gl` | 8.1.2 | The maintained React wrapper for Mapbox GL JS (plan 04 D4). Imported from `react-map-gl/mapbox`; gives a declarative `<Map>`/`<Marker>`/`<Source>`/`<Layer>` and owns the camera and lifecycle synchronisation |
| `mapbox-gl` | 3.28.1 | Its required peer (`>= 3.5.0`). The renderer itself |
| `react-resizable-panels` | 4.12.3 | Arrives with the registry's `resizable`, which is what the trip screen's draggable itinerary/map split is built from. **Not in plan 04's dependency table** — requested by the repository owner by name during stage 5, and recorded here in the same change per hard rule 1 |

Stage 5's four registry components cost one npm package between them:
`toggle-group` (with `toggle` transitively), `tabs` and `resizable` are
**source**, and all four compile and lint exactly as generated — no local edit,
unlike stage 2's `ui/spinner.tsx`. Only `resizable` brings a runtime dependency.

**`react-resizable-panels` v4 reads a bare number as *pixels*.** A string is a
percentage. So `defaultSize={58}` is fifty-eight pixels of itinerary, not
fifty-eight percent — and shadcn's own documentation example is written in the
numeric form. Sizes on this screen are strings. The same major also dropped
`autoSaveId` (v2/v3), so a persisted split would now be `onLayoutChanged` plus
storage of our own; stage 5 does not persist it.

**They are behind a `React.lazy` boundary and it is not decoration.** Measured on
the stage-5 build:

| Chunk | Raw | gzip |
|---|---|---|
| `mapbox-gl` | 1 823 KB | **502 KB** |
| `ChatPage` | 345 KB | 97 KB |
| `TripMap` (+ its CSS, 41 KB / 5.6 KB) | 24 KB | 8.5 KB |
| `TripDetailPage` | 9.6 KB | 3.2 KB |
| `TripsPage` | 4.4 KB | 1.6 KB |

The renderer alone is **five times the entire chat page**. Imported eagerly it
would land in the trips chunk and, through the shared route graph, be paid by
people who never open a trip. Only opening one downloads it.

**Rejected: hand-rolled `mapbox-gl` in a `useEffect`.** One dependency instead of
two, and it is D4's recorded fallback rather than its choice: it re-implements
the camera and lifecycle synchronisation the wrapper exists for, and does it
against React 19 effect semantics that run effects twice in development. The map
here is a pure render from stored data — markers and a line per day — which is
precisely the shape the declarative API is good at.

**One trap that is invisible until a layer renders.** Mapbox paint properties are
parsed by mapbox-gl's own colour parser, **not** by CSS, and it does not
understand `oklch()` — which is how every colour token in this project is
authored. So `TripMap` reads the token from the live stylesheet (keeping dark
mode automatic and honouring "semantic tokens, never raw values") and normalises
it through a canvas `fillStyle`, which is the one colour conversion the platform
performs for us. Passing the token's text straight to a `line-color` type-checks
and silently draws nothing.

### 7.2.3 Added at stage 6 (installed 2026-08-20)

The first and only test dependencies in `frontend/`, all four `devDependencies`.

| Dependency | Version | Rationale (hard rule 1) |
|---|---|---|
| `vitest` | 4.1.11 | Plan 04's choice. It reads `vite.config.ts`, so the `@` alias and the React plugin are declared once and a spec resolves imports exactly as the build does |
| `@testing-library/react` | 16.3.2 | Plan 04's choice. Brings `@testing-library/dom` 10.4.1 as a peer, which npm installs automatically and which is therefore **not** declared here |
| `jsdom` | 30.0.1 | **Not in plan 04's table.** Vitest's default environment is `node`, where `document` does not exist, so nothing can render without it. The plan names `vitest` + `@testing-library/react` and stops one package short of a suite that runs |
| `@testing-library/jest-dom` | 7.0.1 | **Not in plan 04's table.** `toBeVisible`, `toHaveAccessibleName`, `toHaveAttribute`, and failure output that prints the offending DOM rather than `null`. Registered through its `/vitest` entry point in `src/test/setup.ts` |

Plan 04's table was written before anything was installed and its `^` ranges were
guesses; the resolved majors above differ from every one of them (it expected RTL
17, jest-dom 6, jsdom 28). Take this table as the record.

**Rejected: `msw`.** The suite needs one seam, and it is an axios adapter —
twenty lines in `src/test/httpStub.ts`, no service worker, no request-handler
DSL, and it leaves `session.ts`, `axios.ts` and its interceptors running their
real code. `msw` would be a dependency and a second HTTP model to keep in step
with the one the application actually uses.

**Rejected: `happy-dom`.** Faster, and the suite is already 3–5 s. `jsdom` is the
better-documented of the two for the three things this suite leans on —
`matchMedia` being absent, `XMLHttpRequest` existing, and `history` backing
`createBrowserRouter` — and a smoke suite is the wrong place to spend a debugging
afternoon on an environment difference.

**Rejected: `@vitest/coverage-v8`.** A coverage number over a deliberately
partial suite invites reading it as a quality figure. Comprehensive frontend
testing is recorded as deferred (`06-frontend-conventions.md` §12); a percentage
would blur that decision rather than express it.

**Rejected: `@testing-library/user-event`.** Nothing here drives a multi-step
interaction — the form spec asserts wiring, not typing. It is the right addition
the day a spec needs a real keystroke sequence.

#### Brand assets, and the one that had to be changed

The mark was delivered as PNG (no SVG), 1:1, transparent, in the usual favicon
set. Three facts about it are worth not rediscovering:

- **The artwork is not square.** Its alpha bounding box is 972 × 860 of a
  1254 × 1254 canvas — 1.13:1, because the orbital ring extends sideways — with
  12–18% padding around it. Right for a favicon, wrong for a 20 px lockup, so
  `src/assets/itinera-mark.png` is cropped to those bounds and downscaled to
  192 px wide (25 KB), and `Brand.tsx` owns the spacing instead of the export.
- **`apple-touch-icon.png` arrived transparent and is committed opaque.** iOS
  composites a transparent touch icon **on black** rather than honouring the
  alpha, so it was flattened onto `#FFFFFF` — the same colour
  `site.webmanifest` declares as `background_color`.
- **The mark carries the only gradient and the only violet in the application.**
  Sampled: `#1095FC` → `#3F32ED` → `#7B42FB`. The UI palette is Tailwind blue on
  zinc and **is not being changed to match**: the brand appears where a brand
  belongs and nowhere else, which is also why no violet token was added.
- **"Works in both themes" is true of the silhouette, not of every pixel**, and
  it was measured rather than taken on trust. **33% of the mark's opaque pixels
  fall below 3:1 against white** — the pale orbital ring and the white rims on
  its three waypoint dots — while its darkest pixel (`#1620A6`, the pin's shaded
  underside) is only **1.70:1 against `#09090B`**. So each theme loses a
  different secondary detail: the orbit softens on light, the pin's shading
  merges on dark. What carries the shape in both is the mid-range blue-to-violet
  body (3–7:1 on white, brighter still on dark) and the three solid dots, so the
  mark is recognisable either way at the 20–32 px it is actually rendered at.
  Recorded because the alternative — two assets, one per theme — is a real cost
  and this measurement is what says it is not worth paying.

Both derived files were produced by a throwaway Node script (decode, crop,
box-downscale over premultiplied alpha, flatten, re-encode with Paeth filtering)
rather than by adding an image library. It is not committed — the outputs are.

### 7.3 The AI SDK pair rule

`ai` and `@ai-sdk/react` version together, and the npm `latest` tag points at the
**wrong** pair for this backend. Verified against the live registry 2026-08-16:

| Package | `latest` | `ai-v6` dist-tag | Installed |
|---|---|---|---|
| `ai` | 7.0.66 | 6.0.256 | **6.0.256** |
| `@ai-sdk/react` | 4.0.69 | 3.0.259 | **3.0.259** |

The backend runs `ai@6.0.244`. A plain `npm install ai @ai-sdk/react` adopts the
v7/v4 pair, which compiles and then disagrees with the server's stream format at
runtime — the same class of trap as hard rule 5's `@mastra/mcp@1.16.0`, where one
ordinary install command crosses a protocol line with no compile error. Always
install as `ai@6` and `@ai-sdk/react@3`.

### 7.4 Zod resolves to v3 unless you ask for v4

`npm install zod` alongside `ai@6` produced **3.25.76**, not the `latest` 4.4.3.
The `@ai-sdk/*` packages declare `peer zod@"^3.25.76 || ^4.1.8"`, and npm picks
the lowest version satisfying every constraint rather than the newest. Nothing
fails — Zod 3 is a working library, and the mismatch with the backend's Zod 4
would only surface as schema-API differences much later.

Requesting `zod@^4` explicitly fixed it. The frontend now runs **4.4.3, the same
version as the backend**, which is what makes "one schema idea on both sides of
the wire" (plan 04 D5) literally true rather than approximately true. Both moved
to **4.6.7** together on 2026-12-02 (§4.3). Keep them in step.
