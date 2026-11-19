# Itinera backend

NestJS 11 API on the Express platform. See the repository [`README.md`](../README.md)
for what Itinera is, and [`docs/`](../docs/) for architecture, conventions and the
active plan.

Phase 1 is complete: the whole email-and-password account lifecycle, documented,
rate limited and tested. The agent, MCP and the frontend arrive in later phases.

## Running

Infrastructure must be up first (`docker compose up -d` from the repository root).

```bash
cp .env.example .env    # then generate the two JWT secrets, see below
npm ci
npm run db:migrate
npm run db:seed         # optional: two development accounts
npm run start:dev       # http://localhost:3000/api/v1
```

Generate each secret separately — they must differ, and the process refuses to
start if they do not:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build` | Compile to `dist/` |
| `npm run lint` | ESLint with `--fix` |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests |
| `npm run db:generate` | Generate a migration from schema changes |
| `npm run db:migrate` | Apply migrations, then create Mastra's own tables |
| `npm run db:migrate:test` | The same, against `DATABASE_URL_TEST` |
| `npm run db:seed` | Two development accounts, one verified and one not |
| `npm run db:studio` | Browse the data |
| `npm run mail:preview -- you@example.com` | Render every email template into Mailpit |
| `npm run eval:scope` | Score the scope classifier against the labelled set |
| `npm run eval:mcp` | Measure the native REST tool against the same service over MCP |
| `npm run demo:injection` | Run the three prompt-injection attacks against the real model |
| `npm run verify:mapbox` | Spawn the real Mapbox MCP server and exercise it |
| `npm run mcp:travel-profile` | Run the `travel-profile` MCP server over stdio |
| `npm run verify:mcp-server` | Prove that server standards-compliant with MCP Inspector |
| `npm run mcp:travel-supply` | Run the `travel-supply` MCP server over stdio |
| `npm run verify:supply-server` | The same proof for the second server |
| `npm run openapi:export` | Rebuild and write `openapi.json` |
| `npm run postman:export` | Regenerate the Postman collection from `openapi.json` |

**Run `npm run verify:mapbox` once after cloning**, if you have set
`MAPBOX_ACCESS_TOKEN`. The Mapbox MCP server is fetched by `npx` at first
connect, and that first download takes minutes — better paid here, where you are
watching, than on a user's first chat message. It also prints the tools the
server advertises with their prompt-token cost, reconciles them against the
allowlist in `src/mcp/mcp.constants.ts`, runs a geocode and a directions call,
and prints raw failure shapes. Warm, the whole thing takes a few seconds.

The token is **optional**. Without it no Mapbox server is registered, the app
starts normally, and the agent's system prompt stops claiming it can read maps —
that degraded mode is the one the entire test suite runs in. Leave billing off
the Mapbox account: there is no spending cap upstream, so an account with no
payment method is the only hard limit that exists.

## The MCP server this project exposes

`travel-profile` is the server Itinera publishes rather than consumes, and it
carries all three MCP primitives: two tools (`get_traveler_profile`,
`update_preferences`), two resources (`traveler://profile`,
`traveler://preferences/schema`) and two prompts (`plan_trip`,
`refine_itinerary`).

`npm run verify:mcp-server` is the proof. It drives the server through MCP
Inspector — a client that knows nothing about this project — over every one of
those, and fails if what the server advertises has drifted from the constants the
codebase imports. The Inspector is pinned to the `v1-latest` line (`1.0.1`)
because it speaks the same specification revision, `2025-11-25`, that the server
does. It is fetched by `npx`, so it never enters the lockfile — and it must not,
since the 2.x line would drag in the v2 SDK packages that `mcp-sdk-boundary.spec.ts`
forbids.

To poke at it by hand, or to see the elicitation form that
`update_preferences` raises when a client supports it:

```bash
npm run build
npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-profile-stdio.js
```

Open the URL it prints **including the `?MCP_PROXY_AUTH_TOKEN=…`** — plain
`localhost:6274` loads the UI but cannot reach the proxy — then press *Connect*.
Run it from `backend/`, since the argument path is relative.

Calling `update_preferences` there raises a confirmation form with a checkbox;
declining it writes nothing. The **CLI** takes the other path, because it
advertises no elicitation capability, and writes without asking — the same
degrade the Mapbox server performs against this project's own client. Neither is
a fallback for the other: a half-supported elicitation must never become a hang.

**Over stdio it serves a demo profile, never a real user's.** That is not a
limitation to be fixed later: a stdio connection carries no per-request identity,
so there is no honest way for that process to know whose profile to read. The
agent reads the signed-in caller's own row through the *same tools*, bound to a
different data source, with the user id coming from the verified JWT and never
from the model. `docs/adr/0003-stdio-first-custom-mcp-server.md` is the full
argument; the short version is that the stdio process has no import path to
`UsersService` at all, and a test walks the import graph to keep it that way.

## The second MCP server: `travel-supply`

`travel-supply` is the phase-5 server, and it exists to show that the pattern
behind the first one generalises rather than having been a one-off. It advertises
five tools (`search_stays`, `search_activities`, `check_availability`,
`hold_option`, `create_booking`), two static resources, a booking template with
per-booking enumeration, and one prompt. `npm run verify:supply-server` is its
Inspector proof, the twin of `verify:mcp-server`.

Two of its claims are only checkable there, and both would fail quietly
elsewhere. **`search_stays` must *return* rather than suspend** over stdio — a
regression would hang the client rather than fail it, because nothing on that
transport can answer a paused run. And **`create_booking` goes through ungated
with `requireApproval: true` declared**, which is not a defect but the evidence:
an MCP `tools/call` handler never reads that field, so the approval gate is a
property of the agent runtime and not of the tool. Declaring it anyway is what
makes the asymmetry visible in the code.

The same tool definitions serve the agent in-process, where `search_stays`
*does* suspend and `create_booking` *is* gated, and where `create_booking`
additionally accepts a `tripId` — a field that **does not exist in the schema
the MCP server advertises**, because over stdio there is no caller whose trip
ownership could be checked. One tool, two input schemas, chosen by what the
transport can honour. That is the ADR-0003 pattern applied a third time, and
[`docs/adr/0006`](../docs/adr/0006-two-levels-of-human-control.md) is the
argument for the pause it cannot carry.

Behind all of it is a **seeded simulation**, not a mock: ten curated
destinations, prices that move with season, weekend, lead time and length of
stay, and reproducible sold-out and minimum-stay cases. `SEED` fixes it, so the
same query on the same day gives the same answer on any machine.
`SUPPLY_PROVIDER=off` removes the tools entirely — not a null object, an absence
— and the agent then says it cannot search stays because the tool is not there,
rather than because it was told to say so.

```bash
npm run build
npx @modelcontextprotocol/inspector@1.0.1 node dist/scripts/travel-supply-stdio.js
```

## Measurement scripts

`eval:scope` calls a **real** language model. It runs 36 labelled queries through
`AGENT_MODEL_LITE` and reports accuracy, the two error kinds separately, and
whether the detected language was right. It is deliberately not part of
`npm test`: thirty-six live calls per suite run would be non-deterministic and
would exhaust the free tier. It paces itself at one request every 4.5 seconds for
that reason and takes about three minutes.

Six of those cases are about **travel supply**, and they are there because the
classifier refused a real booking. The set was written when the agent could only
plan a trip; when the booking tools shipped, a live request carrying an option id
was classified out of scope and never reached the chat model, while the eval went
on reporting a clean figure for a question nobody was asking. When a capability
ships, the set that measures the guardrail in front of it is part of the
capability.

`eval:mcp` is the phase-3 measurement: the **same** upstream service —
Frankfurter v2 — reached as a native REST call and over MCP, so that transport is
the only variable. It has three layers, and only the middle one needs a model:

```bash
npm run eval:mcp -- --probe        # what the live server advertises, what its
                                   # successes and failures look like on the wire
npm run eval:mcp -- --skip-agent   # latency and parity — no model, no API key
npm run eval:mcp                   # all three layers; needs db:migrate first
```

It writes `docs/eval/native-vs-mcp.md` and `.csv`, which are generated and must
not be hand-edited; `docs/eval/README.md` is the written companion that says what
the numbers mean. The full run is the one that will refuse to report: the chat
model's free tier allows 5 requests a minute and 20 a day, and the harness
withholds the token comparison rather than publishing one computed from a
rate-limited run.

`demo:injection` is the phase-3 security demonstration. It stands up a **hostile**
MCP server carrying three payloads — one in a tool description, one in a tool
result, one in the server's own `instructions` — and runs each against the real
chat model twice, in the shipped configuration and without whichever control
covers it:

```bash
npm run demo:injection                 # all three cases, six turns
npm run demo:injection -- --case=result   # one case, two turns
```

The `--case` flag is there because six turns is about 30% of the daily quota, so
a case that comes back `UNUSABLE` has to be retriable without spending the rest.
It refuses to report a verdict unless the payload is proven to have reached the
model — a clean-looking run where nothing was ever delivered is the failure this
script has already had twice. The server it talks to is registered by the
harness and never by `buildMcpServers`, so no deployment can reach it. What the
results mean, and what they do **not**, is
[`docs/05-security-model.md`](../docs/05-security-model.md).

Regenerating `openapi.json` is part of the definition of done for any endpoint
change — it is committed, so a contract change shows up as a diff in review. The
Postman collection is generated from it, so it cannot describe an endpoint the
document does not have.

**Both test suites need the containers running**, unit tests included. Rotation
and single-use token enforcement are properties of the SQL, so nothing is mocked
— the reasoning is in [`docs/03-backend-conventions.md`](../docs/03-backend-conventions.md) §10.
Expect the first run after `docker compose up -d` to be far slower than the ones
after it; that is what the 30-second `testTimeout` in both Jest configurations is
for.

**Run `db:migrate:test` before the e2e suite on a fresh database.** It is not
only Drizzle's migrations: it also creates the ~36 tables Mastra owns. Left to
the application, that happens lazily inside the first test that boots an app,
which is slow enough to blow the timeout and fail unrelated specs. Measured on
an empty `itinera_test`: 152.9 s with 7 failures, against 14.7 s and a green
suite when the migration step created them first.

**Run the suites through the npm scripts, not `npx jest`.** They invoke
`node --experimental-vm-modules …/jest.js`, and without that flag Jest can
neither import Mastra nor execute an agent — the second failure surfaces as
"Exhausted all fallback models", which points at the model rather than the
runner. Both configurations share
[`jest.esm-interop.js`](jest.esm-interop.js), which explains the rest.

## Configuration

Every variable is declared in [`src/config/env.schema.ts`](src/config/env.schema.ts)
and validated at startup; a missing or malformed value crashes the process with
the variable named. `.env.example` mirrors that schema exactly — when one
changes, both change.

| Group | Variables |
|---|---|
| Application | `NODE_ENV`, `PORT`, `API_URL`, `FRONTEND_URL`, `CORS_ORIGINS`, `TRUST_PROXY`, `APP_VERSION` (baked into release images — never set on the host; `docs/08-deployment.md` §13) |
| Database | `DATABASE_URL`, `DATABASE_URL_TEST` |
| Authentication | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`, `ARGON2_MEMORY_COST`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM` |
| Tokens | `EMAIL_VERIFICATION_TTL_HOURS`, `PASSWORD_RESET_TTL_MINUTES` |
| Email | `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM_NAME`, `MAIL_FROM_ADDRESS` |
| Agent | `AGENT_MODEL`, `AGENT_MODEL_LITE`, `AGENT_MODEL_FALLBACK`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY` |
| MCP | `MAPBOX_ACCESS_TOKEN` (optional) |
| Travel supply | `SUPPLY_PROVIDER` (`simulated` \| `off`), `SEED` |

The schema enforces security floors, not just types: JWT secrets of at least 32
characters that must differ from each other, argon2 parameters at or above the
OWASP baseline, and no wildcard CORS origin in production. Lowering a value in
`.env` cannot quietly weaken authentication.

**Rate limits are not environment variables.** They are typed constants in
[`src/config/throttle.constants.ts`](src/config/throttle.constants.ts), because
`docs/04-api-contract.md` §3.1 publishes them as part of the contract and there
is no deployment that should differ. The reasoning is in
[`docs/03-backend-conventions.md`](../docs/03-backend-conventions.md) §7.1.

## The flows

All routes are under `/api/v1`. The canonical catalogue is
[`docs/04-api-contract.md`](../docs/04-api-contract.md); this is the shape of it.

**Sessions.** `POST /auth/register` and `POST /auth/login` return a short-lived
access token in the body and set the refresh token as an `httpOnly` cookie scoped
to `/api/v1/auth`. The refresh token is never in a response body — a client is
not meant to be able to read it.

**Rotation.** `POST /auth/refresh` invalidates the cookie it was given and issues
a replacement pair, unconditionally. Presenting an already-rotated token is read
as theft: the entire token family is revoked, ending every session descended from
that login.

**Revocation.** `POST /auth/logout` revokes one refresh token and is idempotent;
`POST /auth/logout-all` revokes every one. Access tokens are deliberately *not*
revocable — verifying one reads no database, which is what keeps every
authenticated request free of a round trip. The window is bounded by
`JWT_ACCESS_TTL`. See
[ADR-0001](../docs/adr/0001-no-database-lookup-when-verifying-an-access-token.md).

**Verification.** Registration emails a link to `{FRONTEND_URL}/verify-email?token=…`;
`POST /auth/verify-email` redeems it. Verification is optional and gates nothing
— it drives a soft banner and nothing else.

**Recovery.** `POST /auth/forgot-password` answers 204 whether or not the address
has an account, and takes comparable time either way; it is the one route rate
limited per submitted address rather than per client.
`POST /auth/reset-password` redeems the token, writes the new password, confirms
the address, and revokes every session — in one transaction, and without
returning a token, so a reset link cannot become a session.
`POST /auth/change-password` does the same from inside a session and spares the
one it was called with.

Every emailed link is single use, and issuing a new one retires the outstanding
one. Unknown, expired, wrong-type and already-spent tokens are one
indistinguishable `INVALID_TOKEN`.

**A chat turn can pause, in two different ways, and each is answered on its own
route.** `POST /agent/chat` streams a turn; if the agent proposes a write
(`update_preferences`, `save_trip`, `create_booking`) the run suspends and the
answer is `POST /agent/chat/approval` with a boolean. If instead it offers a
*choice* — `search_stays` returning four options — the run suspends differently
and the answer is `POST /agent/chat/resume` carrying the chosen id. Both stream
the continuation back exactly as the opening turn did, and both merge into the
assistant message already on screen.

**The client never sends a run id on either.** It names a conversation; the
server finds the pending run from storage, filtered by the id the JWT produced.
Answering somebody else's pause has no field to travel through. A page reloaded
mid-pause recovers through `GET /agent/threads/{id}/pending-approval` or
`…/pending-selection`, each answering 200 with `{ pending: null }` when it is not
the one waiting. [ADR-0006](../docs/adr/0006-two-levels-of-human-control.md) is
why there are two primitives rather than one.

**Bookings are the durable record, and the gate is the only door.**
`create_booking` is approval-gated, so `GET /bookings` is empty while an approval
is pending and holds a row the moment it is answered — there is no
`POST /bookings`. A booking stores a **snapshot** of the option, so the catalogue
can be re-seeded or replaced and a booking still says what was booked.
`DELETE /bookings/{id}` cancels: the row survives, marked `cancelled`, because
the record of what happened is the point.

**A hold expires lazily.** Nothing sweeps the table and there is no scheduler in
this project. A hold lapses at the moment somebody reads it, evaluated as one
conditional `UPDATE` that decides and writes at once — so two readers at
different clocks cannot disagree about whether it was live, and a lapsed hold is
never quietly confirmed at a price that has since moved.

## Postman

[`postman/`](postman/) holds a collection and an environment, both generated by
`npm run postman:export`. Import both, select **Itinera — local**, and the folders
run top to bottom: **Register** mints a fresh address and captures the access
token, and the refresh cookie is carried by Postman's own cookie jar.

Two requests need a token pasted from <http://localhost:8025> first — the email
verification and password reset redemptions — because that token exists in
readable form only inside the message. Each request says so in its description.

## Docker

[`Dockerfile`](Dockerfile) builds a multi-stage production image. It is **not**
used for development; it exists so the claim that this deploys is checked rather
than asserted. Build and run instructions, including the `--env-file` trap, are
in the file's own header comment.

## Endpoints

| URL | |
|---|---|
| <http://localhost:3000/api/v1> | API — `auth`, `users`, `health`, `agent`, `trips`, `bookings` |
| <http://localhost:3000/api/docs> | Swagger UI |
| <http://localhost:3000/api/docs-json> | OpenAPI document |
| <http://localhost:8025> | Mailpit, captured email |
