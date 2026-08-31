# 03 — Backend Conventions

> Rules for writing backend code in this repository. Read before touching
> anything under `backend/`.
>
> These are prescriptive on purpose: consistency matters more than any individual
> preference, because multiple sessions and multiple agents contribute to the same
> codebase.

---

## 1. Naming and files

| Thing | Convention | Example |
|---|---|---|
| Files | `kebab-case` with a type suffix | `auth.service.ts`, `jwt-refresh.strategy.ts` |
| Classes | `PascalCase`, suffix matches the file | `AuthService`, `JwtRefreshStrategy` |
| Variables, functions | `camelCase` | `hashedToken` |
| Constants | `SCREAMING_SNAKE_CASE` | `REFRESH_COOKIE_NAME` |
| Database tables and columns | `snake_case`, plural tables | `refresh_tokens.expires_at` |
| TypeScript fields mapping to columns | `camelCase` | `expiresAt` |
| Zod schemas | `PascalCase` with a `Schema` suffix | `RegisterRequestSchema` |
| DTO classes | `PascalCase`, `Dto` suffix | `RegisterRequestDto` |
| Environment variables | `SCREAMING_SNAKE_CASE` | `JWT_ACCESS_SECRET` |

**Directory shape for a feature module:**

```
modules/<feature>/
├─ <feature>.module.ts
├─ <feature>.controller.ts
├─ <feature>.service.ts
├─ <feature>.repository.ts
├─ dto/
│  ├─ index.ts
│  └─ <action>.dto.ts        # Zod schema + createZodDto class in one file
├─ strategies/               # auth only
├─ guards/                   # with the module whose strategies they use, never in common/
├─ exceptions/               # one file per exception, written by the stage that throws it
└─ __tests__/
```

Every directory that exports more than two things gets an `index.ts` barrel.

**A feature module stays flat, and that is not merely taste.** There is no
`controllers/`, `services/` or `repositories/` folder under `modules/`, for two
reasons. The first is arithmetic: seven of the eight modules have exactly one
controller, so the folder would hold a single file. The second is a trap worth
knowing before anybody proposes the move again —
`src/mcp/__tests__/stdio-entrypoints.spec.ts` guards the stdio import closure
(ADR-0003, hard rule 4) with a regex anchored to **exactly three path
segments**:

```
^modules\/[^/]+\/[^/]+\.(service|repository|module|controller)\.ts$
```

A fourth segment makes it miss, `violations` comes back empty, and the spec
**passes while enforcing nothing**. A security guard would be disabled with no
red test to say so — the same decay its own comment already warns about.

**`src/agent/` is the one exception, and it is a sibling rather than a feature
module.** It carries three controllers and seven services against a module's
one apiece, so it groups them into `controllers/` and `services/`; it sits
outside `modules/`, so the regex above is untouched. Its `services/` has a
barrel and its `controllers/` deliberately does not: a controller is reached
only by `AgentModule`'s DI wiring and is never exported anywhere in this
repository, so a barrel there would be dead code.

---

## 2. Layering

Enforced dependency direction:

```
Controller  →  Service  →  Repository  →  Drizzle
```

**Controller**
- Route definition, HTTP status, Swagger decorators, cookie read/write.
- Delegates immediately. A controller method should read like a sentence.
- Never contains `if` statements about business rules.

**Service**
- All business logic, orchestration, transactions.
- Throws domain exceptions, never `HttpException`.
- **Must not** import from `@nestjs/common` for HTTP concerns, and must not know
  about `Request`, `Response`, cookies, or headers.
- Reason: phase 2 calls these services from agent tools, where there is no HTTP
  request. A service coupled to HTTP would need to be rewritten.

**Repository**
- One aggregate per repository. Only place that imports the Drizzle client.
- Returns plain domain objects, never Drizzle row types leaked upward.
- No business rules, no exceptions beyond "not found" as a `null` return.
- Every method takes an optional trailing `executor: DrizzleExecutor = this.db`,
  so a caller already inside a transaction can enlist the write in it.

**Agent tool** (`src/agent/tools/`, from phase 2 stage 5)
- Sits beside a controller in the diagram, not below it: it is an *entry point*
  into the application, driven by the model rather than by HTTP.
- **Never throws.** It returns a result carrying `ok: false` and a `reason`
  written for the agent to say aloud. This is the one deliberate exception to
  the Service rule above, and it is not stylistic: a tool executes inside a
  response that has already begun streaming, and `AllExceptionsFilter` returns
  early once `response.headersSent`, so an escaping exception truncates the
  user's reply and never reaches the error envelope. Mastra's own built-in tools
  behave identically.
- Outbound HTTP goes through `tools/http.ts`, which throws a typed
  `UpstreamError`. Catching it and converting is the tool's job, and the tool
  boundary is the only place that conversion happens.
- Takes its `fetch` (and, where it needs one, its clock) as a **parameter**
  defaulting to the real thing — see §10.
- Reads application data through the owning module's service, exactly as a
  controller would. It owns no table and holds no state.

**Guards** run **before** pipes. A guard therefore sees the *raw* request body,
not the validated and normalised one, so **no guard in this codebase reads a
body**. This is not a style preference: `users.email` is lower-case by CHECK
constraint, so a guard authenticating from a raw email could never match a stored
one, and a missing field would surface as 401 instead of `VALIDATION_FAILED`.
That is why `POST /auth/login` takes `@Body() LoginRequestDto` and calls
`AuthService.validateCredentials` rather than using a Passport `local` strategy.

```ts
// correct
async findByEmail(email: string): Promise<User | null>

// wrong — repository deciding policy
async findByEmailOrThrow(email: string): Promise<User>
```

---

## 3. Validation and DTOs

Every request body, query, and parameter is validated by a Zod schema at the
controller boundary. `ZodValidationPipe` is registered globally.

```ts
// modules/auth/dto/register.dto.ts
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const RegisterRequestSchema = z.object({
  email: EmailSchema,                          // see the Zod 4 note below
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(2).max(64),
});

export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}
```

Rules:

- **Normalise in the schema**, not in the service: lower-case emails, trim
  strings. Then the service can assume clean input.
- **Every endpoint declares a response schema, and is decorated with it.**
  `@ZodSerializerDto(SomeDto)` on the route plus the global
  `ZodSerializerInterceptor` in `AppModule` is what makes the schema a boundary:
  `z.object(...).parse()` strips undeclared keys, so `password_hash` cannot leak
  structurally rather than by vigilance. **`createZodDto` alone does not do
  this** — it drives `ZodValidationPipe`, which validates *requests* only. A route
  with a response schema but no `@ZodSerializerDto` serialises whatever the
  handler returned, verbatim.
  A response that does not match its own schema throws
  `ZodSerializationException`, which the filter renders as a 500 `INTERNAL_ERROR`.
  That is correct — a contract violation is a server bug — and it makes mistakes
  like returning a `Date` where the schema says `z.iso.datetime()` fail loudly.
- **Never return a database row directly.** Map to a response object explicitly,
  with a `toXResponse(domain)` function next to the schema. Explicit rather than
  a spread, because `z.iso.datetime()` rejects a `Date` instance and the mapper is
  where `.toISOString()` belongs. The one route family without a mapper is
  `/users/me/preferences`: `travel_profiles.preferences` is a `jsonb` document
  parsed by `TravelPreferencesSchema` on the way out of the repository, so what
  the service returns is already the response shape and carries no `Date`. A
  mapper there would be the identity function, and would obscure that the stored
  shape and the served shape are deliberately one shape.
- Request schemas end in `RequestSchema`, response schemas in `ResponseSchema` or
  a domain noun (`AuthTokensSchema`).
- **A stored `jsonb` document that fails to parse is either advisory or it is
  the product, and the two get opposite treatment.** `parseStoredPreferences`
  falls back to the empty document, because preferences are advisory: planning a
  trip without knowing somebody likes museums is a better answer than failing the
  turn. `parseStoredItinerary` returns `null` and the service raises a 500,
  because an itinerary *is* the thing the user asked for and serving half of one
  as though it were the plan is worse than saying it could not be read. Decide
  which kind a document is when you add it, and write the reason down — the two
  functions look like an inconsistency otherwise, and the wrong one is a silent
  data-loss bug.
- **Zod 4 note — check ordering.** Prefer the top-level format validators
  (`z.email()`, `z.uuid()`, `z.url()`); `z.string().email()` is deprecated.
  Verified against zod 4.4.3: a format check runs **before** transforms appended
  after it, so `z.email().trim()` *rejects* `"  a@b.com  "` rather than trimming
  it. Normalise first and pipe into the format check. The `.meta()` restores the
  `format: email` that the pipe would otherwise drop from the OpenAPI document:

  ```ts
  // modules/auth/dto/email.schema.ts — defined once, reused by every route
  export const EmailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email())
    .meta({ type: 'string', format: 'email' });
  ```

### 3.1 The three auth response schemas

These are shared, defined once, and reused. Getting this wrong produces two
divergent `User` types in the generated frontend client, which is exactly the
failure the single-source-of-truth contract exists to prevent.

```ts
// modules/users/dto/user.dto.ts — one user shape for the whole API
export const UserResponseSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  emailVerified: z.boolean(),
  createdAt: z.iso.datetime(),
  lastLoginAt: z.iso.datetime().nullable(),
});

// modules/auth/dto/auth-session.dto.ts
// returned by register and login — tokens plus who you now are
export const AuthSessionSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: UserResponseSchema,
});

// returned by refresh — tokens only; the client already knows the user
export const AuthTokensSchema = AuthSessionSchema.omit({ user: true });
```

| Endpoint | Response schema |
|---|---|
| `POST /auth/register`, `POST /auth/login` | `AuthSessionSchema` |
| `POST /auth/refresh` | `AuthTokensSchema` |
| `GET /users/me`, `PATCH /users/me` | `UserResponseSchema` |
| `GET /users/me/preferences`, `PATCH /users/me/preferences` | `PreferencesResponseSchema` |
| `POST /auth/verify-email` | `VerifyEmailResponseSchema` |

The refresh token never appears in any response schema. It exists only as a
`Set-Cookie` header, which is what makes it unreachable from JavaScript.

`VerifyEmailResponseSchema` is `{ emailVerified: boolean }` and deliberately
**not** `UserResponseSchema`, even though the handler holds the whole user. That
route is public and is reached from a link in an inbox; answering with the shared
user object would turn a forwarded or leaked email into a disclosure of the
address and display name behind it. "One user shape for the whole API" is about
the routes that return a user — it is not a reason to return one where the
caller has not authenticated.

### 3.1 A schema an agent tool uses is also a wire format

Any Zod schema that becomes a tool's `inputSchema` is serialised into a JSON
Schema and sent to the model provider as a function declaration. **That
provider's accepted subset is narrower than JSON Schema**, and it rejects the
whole request — not the one tool — when something falls outside it.

The rule this project paid to learn: **no non-string `enum` or `const` value in
a tool's input schema.** A `z.literal(1)` becomes `{ type: 'number', const: 1 }`,
which reaches Gemini as `enum: [1]`, and Gemini answers 400. Since tool
declarations accompany *every* request, one such field means the agent cannot
complete a single turn — which is exactly what happened between plan 03 stages 5
and 6, undetected, because every spec drives a mock model that validates nothing.

Two consequences for how to write one:

- **A server-owned field does not belong in an input schema at all.**
  `schemaVersion` is written by the server on both the preferences and itinerary
  documents, so neither `PATCH /users/me/preferences` nor `save_trip` accepts
  one — see `ItineraryInputSchema`, the input twin of `ItinerarySchema`.
- **The guard is `src/agent/__tests__/tool-schema-portability.spec.ts`**, which
  walks every tool the agent offers and fails on the class rather than on the
  known instance. Extend it when a provider teaches this repository another
  limit; do not add a spec asserting one field's absence.

---

## 4. Errors

Services throw domain exceptions; a global filter maps them to HTTP.

```ts
// common/exceptions/domain.exception.ts
export abstract class DomainException extends Error {
  abstract readonly code: string;          // stable, machine-readable
  abstract readonly httpStatus: number;
}

export class InvalidCredentialsException extends DomainException {
  readonly code = 'INVALID_CREDENTIALS';
  readonly httpStatus = 401;
  constructor() { super('Invalid email or password'); }
}
```

The base class and the `ERROR_CODES` vocabulary live in `common/exceptions/`.
**Concrete subclasses do not** — they live with the module that throws them
(`modules/auth/exceptions/invalid-refresh-token.exception.ts`) and are written by
the stage that first needs one. A shared file of every exception in the system
would be a list nobody reads, and it would make `common/` depend on knowing what
each feature can fail at. One file per exception, `<reason>.exception.ts`, with
an `index.ts` barrel per module.

Error response envelope, identical for every failure:

```jsonc
{
  "statusCode": 401,
  "code": "INVALID_CREDENTIALS",
  "message": "Invalid email or password",
  "timestamp": "2026-08-01T10:00:00.000Z",
  "path": "/api/v1/auth/login",
  "requestId": "0f8c…"
}
```

Rules:

- `code` is stable and machine-readable; the frontend branches on `code`, never
  on `message`.
- `message` is safe to show a user. It never contains a stack trace, a SQL
  fragment, or an internal identifier.
- Unexpected exceptions are logged in full and returned as a generic
  `INTERNAL_ERROR` with status 500. Never leak internals to a client.
- **Authentication errors are deliberately vague.** Wrong email and wrong
  password both return `INVALID_CREDENTIALS`. Do not "improve" this — the
  vagueness is the feature.

---

## 5. Security rules

These are not stylistic. Treat a violation as a bug.

1. **Deny by default.** `JwtAuthGuard` is global; routes opt out with `@Public()`.
   Never protect routes by adding guards individually.
2. **No user enumeration.** `forgot-password` and `resend-verification` always
   return the same response regardless of whether the account exists.
3. **Secrets never appear in logs.** Passwords, tokens, and hashes are redacted
   by the logger configuration, not by remembering to omit them.
4. **Tokens never travel in query strings.** Headers or cookies only.
5. **Timing.** Compare secrets with constant-time comparison. On login for a
   non-existent email, still perform a dummy hash verification so response time
   does not reveal whether the account exists.
6. **`password_hash` never leaves the repository layer** in an object that could
   be serialised. Response schemas make this structural.

   There is exactly one sanctioned path for it, and it is a straight line with no
   branches: `UsersRepository.findCredentialsByEmail` →
   `UsersService.findCredentials` → `AuthService.validateCredentials`, which
   compares it and discards it. It travels as `UserCredentials`, a type that
   appears in no DTO and is exported from no barrel outside `modules/users`; the
   `User` domain type has no field for it at all. Repository queries name their
   columns through a shared `USER_COLUMNS` object and never use a bare
   `select()`, so the hash cannot ride along on an unrelated query.
7. **Rate limit every unauthenticated endpoint.** Login, register, forgot
   password, resend verification, reset password. Limits live in
   `src/config/throttle.constants.ts` (see §7.1) and every per-route override
   targets the throttler named `default` — a named one emits `Retry-After-<name>`
   instead of the `Retry-After` that `docs/04-api-contract.md` §2 promises.
8. **Every state-changing token is single use** and marked used in the same
   transaction as the action it authorises.
9. **A password reset revokes every refresh token** for that user.

---

## 6. Database and migrations

- Schema lives in `src/database/schema/`, one file per table, all re-exported
  from `index.ts`.
- **Migrations are generated, then reviewed.** Run `npm run db:generate`, read
  the generated SQL, and commit it. Never edit an already-applied migration —
  add a new one.
- **Never use `drizzle-kit push` outside local experimentation.** Development and
  demo both run migrations, so the path being tested is the real one.
- PostGIS and pgvector columns are added by hand-written SQL migration; Drizzle
  does not generate them.
- Every foreign key declares `onDelete` explicitly. Deleting a user cascades to
  the profile, the tokens and the trips.
- **A column must not shadow a field of a `jsonb` document beside it.** If the
  document already carries the value, derive it in the query (`->>`,
  `jsonb_array_length`) rather than storing a second copy. Migration
  `0002_drop_home_city` exists because a column duplicating `preferences.homeCity`
  was added and never written, and `trips` follows the rule prospectively: it has
  no `destination`, `start_date` or `end_date` columns even though `GET /trips`
  serves all three. The point is not disk space — it is that two copies of one
  answer eventually disagree, and nothing says which is right.
- Timestamps are `timestamptz`, always. Never a naive timestamp.
- An `updated_at` column needs something to actually update it. `defaultNow()`
  only sets it on insert, so it silently stays equal to `created_at` forever.
  Declare `.$onUpdate(() => new Date())` on the column, or add a database
  trigger — pick one approach and use it on every table that has the column.
- Multi-step writes run in a transaction. Redeeming a token and performing the
  action it authorises is one transaction, not two statements.
- **Expired token rows are not swept.** `refresh_tokens` and
  `verification_tokens` grow without bound, and rows are checked for expiry on
  read rather than deleted on a schedule. This is a deliberate choice for a demo:
  a cron job or `pg_cron` is operational complexity that buys nothing at this
  scale, and the retained rows make rotation and reuse detection inspectable
  during the defence. Revisit only if the dataset stops being trivial.

---

## 7. Configuration

- All environment variables are declared in `src/config/env.schema.ts` as a Zod
  schema and validated at bootstrap. **A missing or malformed variable must crash
  the process at startup**, never at first use.
- Access configuration through the typed config service. **`process.env` is
  forbidden outside `src/config/`.**
- `.env.example` is committed and mirrors the schema exactly, including comments
  explaining what each variable is for. When one changes, both change.

### 7.1 Non-environment configuration

Not every tunable belongs in `.env`. A value that is part of the **security
contract** rather than a deployment setting lives as a typed constant in
`src/config/`, in a file whose doc comment explains why it is not a variable.

`src/config/throttle.constants.ts` is the first of these. The reasoning:

- CLAUDE.md hard rule 8 makes rate limits part of the thesis contribution, and
  `docs/04-api-contract.md` §3.1 publishes them as a contract. A number lowered in
  a `.env` looks like a settings change rather than a code change, which is
  exactly the failure mode `env.schema.ts`'s argon2 and JWT floors exist to catch.
- There is no environment in which the documented values should differ.
  Development, demo and test all want the published behaviour — the e2e suite
  disables the guard wholesale in `test/support/test-app.ts` rather than tuning
  numbers.
- Fewer variables is fewer things that must stay in sync between `.env.example`
  and the schema.

The test is whether an operator could be *right* to change the value for their
deployment. A database URL, yes. A rate limit the API contract publishes, no.

The file holds one function as well as the numbers: `trackByEmail`, which keys
`forgot-password` on the submitted address instead of the caller's IP. It lives
beside the constant that carries it (`THROTTLE_FORGOT_PASSWORD` has a
`getTracker` field alongside `limit` and `ttl`) so the controller declares that
route exactly like every other — `@Throttle({ default: THROTTLE_X })` — and so
the one limit whose *key* differs cannot be read without the note explaining why.
Reasoning in `docs/04-api-contract.md` §3.1.

---

## 8. API documentation

Every endpoint carries Swagger decorators. Undocumented endpoints are incomplete
endpoints — the OpenAPI document is a deliverable, not a by-product.

```ts
@Post('login')
@Public()
@Throttle({ default: THROTTLE_LOGIN })
@HttpCode(HttpStatus.OK)
@ZodSerializerDto(AuthSessionDto)          // the response boundary — see §3
@ApiOperation({
  summary: 'Authenticate with email and password',
  description:
    'Returns a short-lived access token in the body and sets a rotating refresh ' +
    'token as an httpOnly cookie scoped to /api/v1/auth.',
})
@ApiOkResponse({ type: AuthSessionDto })   // tokens + user; refresh uses AuthTokensDto
@ApiUnauthorizedResponse({ description: 'INVALID_CREDENTIALS' })
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
login(@Body() dto: LoginRequestDto): Promise<AuthSession> { … }
```

Rules:

- `@ApiOperation` on every route, with a `description` when behaviour is not
  obvious from the summary — cookies, side effects, rate limits.
- Document error responses by their `code`, so the frontend can branch on them.
- Controllers are grouped with `@ApiTags` matching the module name.
- Endpoints requiring authentication use `@ApiBearerAuth()`; the two that read the
  refresh cookie use `@ApiCookieAuth()`.
- **Pair `@ZodSerializerDto(Dto)` with `@ApiOkResponse({ type: Dto })` and an
  explicit `@HttpCode`** — not `@ZodResponse`, which bundles the three but
  documents the route with `Dto.Output` and therefore emits `AuthSessionDto_Output`
  into `openapi.json`. No response schema here has an input/output divergence, so
  that would churn the component names the frontend generates from for no gain.
  Annotating the handler's return type recovers the compile-time check that
  `@ZodResponse` would have given.
- After changing any endpoint, run `npm run openapi:export` and commit the
  updated `openapi.json`. **This is part of the definition of done.**
- **There is no hand-documented route.** The agent endpoints are ordinary
  NestJS controllers (`docs/adr/0002`), so `@nestjs/swagger` sees them and the
  rules above apply to them unchanged. The former exemption — routes mounted by
  `MastraModule` being invisible to Swagger — no longer exists, and with it goes
  the standing excuse for an endpoint that is in `docs/04-api-contract.md` but
  not in `openapi.json`.

---

## 9. Logging

- Structured JSON logs through `nestjs-pino`; pretty-printed in development.
- Every request carries a request id, propagated into the error envelope.
- Log **events**, not narration: `user.registered`, `auth.login.failed`,
  `mail.send.failed` — with structured fields rather than interpolated prose.
- Log levels: `error` for things needing attention, `warn` for handled anomalies
  such as a failed login, `info` for business events, `debug` for development
  detail.
- **Never log** passwords, tokens, hashes, or full request bodies of auth
  endpoints.

---

## 10. Testing

Not exhaustive coverage. Test what would be embarrassing to get wrong.

- **Unit tests** for anything with real logic: password hashing and verification,
  token generation and rotation, reuse detection, expiry checks, the future
  simulation generator.
- **End-to-end tests** for the complete authentication flows: register → login →
  refresh → logout; forgot → reset → old refresh tokens rejected; reuse of a
  rotated refresh token revokes the family.
- Tests run against a real PostgreSQL — the same container, a separate database.
  Do not mock the database; the queries are part of what is being tested.
- Fixed clock and fixed seeds in tests. No `Date.now()` assertions.

That last rule about not mocking applies to unit tests too, which is why
`npm run test` — not only `npm run test:e2e` — needs `docker compose up -d` and
a migrated `itinera_test`. Rotation and single-use enforcement are properties of
the SQL: a conditional `UPDATE … RETURNING` is what makes them hold under two
simultaneous requests, and a fake repository would only prove that the fake
behaves as it was written to. Unit specs live in `modules/<feature>/__tests__/`
and reach the test database because `jest` sets `NODE_ENV=test`, which is what
`drizzle.provider.ts` keys on. A spec deletes the rows it created and never
truncates a table.

It also means both suites need a `testTimeout` well above Jest's 5s default, and
that both configurations are `.js` files rather than JSON — `backend/jest.config.js`
for the unit suite, `backend/test/jest-e2e.js` for e2e. Jest rejects unknown keys,
so a `_comment` in the `jest` block of `package.json` prints a validation warning
on every run, and settings chosen for a non-obvious reason are worth less than the
reason. The reason here is cold start: on the first run after
`docker compose up -d`, the first database connection, the first SMTP connection
and the first ~57 ms argon2 call land inside one test window and lose the race,
and every warm run afterwards passes. Observed on both suites; neither is slow
once warm, and a genuinely hanging dependency still fails, just not flakily.

Four facts about the e2e suite specifically:

- **It runs serially** (`maxWorkers: 1` in `test/jest-e2e.js`). The spec files
  share one database and one SMTP server, so parallelism is contention, not
  speed: registration dispatches a verification email per account, and enough of
  those in flight starve the readiness probe's SMTP check until it times out.
  Measured at 5.8s serial against a 63s parallel run that failed.
- **Rate limiting is off by default**, disabled by a DI override of the throttler
  options token in `test/support/test-app.ts`. The documented limits are per IP,
  and every supertest request comes from the same one, so a flow spec needing six
  accounts would 429 itself. The switch lives entirely in `test/` — the
  production guard has no test-only branch. `test/rate-limit.e2e-spec.ts` opts
  back in and is the one spec that exercises the real limits.
- **`test/support/test-app.ts` is the only place an e2e app is built.** It must
  keep matching `main.ts` for anything a spec can observe — `cookieParser()` in
  particular, without which `req.cookies` is undefined and every refresh-cookie
  route silently behaves as though no cookie arrived.
- **Email is read back out of Mailpit**, through `test/support/mailpit.ts`. Mail
  is not mocked for the same reason the database is not: a token only exists in
  readable form inside the message, so a spec that asks a service to mint one
  proves that redemption works while leaving *the emailed link* — the thing the
  user actually clicks — untested. The helper polls Mailpit's REST API on 8025,
  because `register` dispatches without awaiting and the 201 arrives first. It
  searches by recipient and deletes only its own messages, matching the targeted
  row deletes elsewhere in the suite.

  It is also the one file in `test/` that reads `process.env` (`MAILPIT_URL`,
  defaulting to `http://localhost:8025`). That does not break §7's rule, which
  confines `process.env` to `src/config/`: the Mailpit *UI* port is not an
  application setting — nothing in `src/` knows the UI exists — so it belongs in
  neither `env.schema.ts` nor `.env.example`.
- **Third-party HTTP *is* faked, and the seam is an injected `fetch`.** The
  database and the mail server are real because the SQL and the emailed link are
  part of what is under test. Neither reason carries over to Open-Meteo and
  Frankfurter: they are rate-limited, non-deterministic day to day, and
  unreachable offline — the same grounds on which the e2e suite substitutes the
  language model.

  The fake is a **parameter**, never a module mock. Tool factories take
  `ToolHttpDeps { fetch?, timeoutMs?, now? }` defaulting to the real thing, and
  `src/agent/__tests__/stub-fetch.ts` supplies a queue-backed `fetch` returning
  genuine `Response` objects, a recording progress writer, and a frozen clock.
  There are **no `jest.mock` calls anywhere in this repository** and none should
  be added: `nock` and `msw` both risk re-opening the ESM interop problem
  `jest.esm-interop.js` documents, and `jest.spyOn(globalThis, 'fetch')` mutates
  a global. A parameter is the same shape as `createTravelAgent`'s
  `loadPreferences`.

  A stubbed request past the end of the queue **throws** rather than returning
  something plausible, so "made an unexpected extra call" is a failure rather
  than a silent pass — several specs assert exactly that by queueing fewer
  responses than a naive implementation would consume.

  What a stub cannot prove is that the upstream contract still matches the
  schema. That is checked by running the tools against the live services when the
  stage is done, not by a scheduled test.

### 10.1 An agent turn's stop rules travel in pairs

`stopWhen` is a **per-call** option on `agent.stream()`, `approveToolCall()` and
`declineToolCall()` — not a field on the `Agent` config — so it cannot be
declared once for the agent and must be passed at every site that starts a turn.
`src/agent/stop-conditions.ts` therefore exports the condition as a constant, and
both `ChatService` and `ApprovalsService` import it rather than writing a lambda.

**`maxSteps` must go with it, always.** Mastra composes the two like this
(`@mastra/core/dist/agent-Dj30gJa3.js:26031-26034`):

```js
if (maxSteps && typeof maxSteps === "number") {
  stopWhenToUse = [stepCountIs(maxSteps), ...userConditions];
} else stopWhenToUse = stopWhen ?? stepCountIs(5);
```

So passing `stopWhen` on its own **replaces** the default `stepCountIs(5)`
instead of adding to it, and the agent silently loses its step cap. Nothing
fails; a looping turn simply stops being bounded. Same family as ADR-0002's and
ADR-0003's traps: a safety-relevant setting whose cost is invisible in the types.

### 10.2 A diagnostic predicate must be false on the happy path

A log line that fires on the common case is not a diagnostic — it is noise, and
noise is what stops anyone reading the log on the day it matters.

The concrete instance: `isCutShort` in `src/agent/stop-conditions.ts` first
excluded only the *continuation* reasons (`tool-calls`), which made every healthy
final step qualify — `stop` is not `tool-calls` either. It shipped past a green
suite and a code review, and the first live turn logged
`agent.turn.cut_short` on a perfectly normal answer. It now excludes Mastra's
terminal reasons as well, and a unit spec asserts `false` for each of them,
proven to fail without the check.

The general rule: when a predicate decides whether to *record* something rare,
write the test for the common case first.

### 10.3 A resumed stream is not self-contained

A run that resumes — after a tool approval, and from phase 5 after a tool
*suspension* — continues into a stream that carries `tool-output-available` with
**no preceding `tool-input-available`** for the call being resumed. Mastra issue
#11531 is closed upstream but the fix reached only the background-task replay
path (`@mastra/core/dist/agent-Dj30gJa3.js:25105-25117`); core repairs the
*message list* (`:25203-25214`), not the live stream, and `@mastra/ai-sdk` is a
stateless per-chunk transformer with nothing to re-emit from. Asserted on the
bytes in `test/agent-suspend.e2e-spec.ts`, not inferred.

**This is survivable only because of where the client stands.** `useChat` keeps
the assistant message across both HTTP requests, so the tool part is already in
its state from the opening turn and the output resolves against it. The rule that
follows is therefore about the *client*, and it belongs here because it is the
server's stream shape that imposes it:

- **Never resume from an empty transcript.** A client that begins a resume
  request without the opening turn's messages has no tool part for the output to
  attach to, and the AI SDK throws rather than inventing one.
- If that ever becomes necessary, the answer is a `TransformStream` in the resume
  route re-emitting the input part ahead of the output — the same shape as
  `withFixedRefusal` in `src/agent/guardrails/tripwire-stream.ts`. It was
  deliberately **not** built, because a transform that exists for a case nobody
  has is a transform nobody maintains.

The same read settled two neighbouring facts worth having here. `resumeStream`
suppresses the `start` chunk (`:25752`), which is what makes a continuation merge
into the message already on screen. And it validates its target *before*
streaming — an unknown `runId` or a `toolCallId` that is not suspended throws
ahead of `prepareAgentStream`, therefore ahead of `writeHead`, so unlike a
mid-stream tool failure those **can** become a proper error envelope.

---

## 11. Comments and documentation

- Comment **why**, not what. Code says what.
- Any non-obvious security decision gets a comment naming the reason
  (`// dummy verify to equalise response time — prevents user enumeration`).
- Public service methods get a short doc comment when the contract is not
  obvious from the signature.
- When behaviour diverges from what a document in `docs/` describes, update the
  document in the same commit.

### 11.1 References to stages and phases in code

A comment may reference a stage or phase **only when it points forward** — it
marks work that is deliberately not here yet, so the next reader knows the gap
is intentional rather than an oversight:

```ts
// The database indicator is added in stage 2 and the SMTP indicator in stage 3.
return this.health.check([]);
```

**Removing that comment is part of doing the work it describes.** When stage 2
adds the database indicator, the sentence goes with it. A marker that outlives
its stage is worse than no marker: it describes a past that no longer explains
the present, and a reader has to reconstruct the project's history to find out
the note is stale.

Never write a comment that labels code by the stage that produced it
(`// added in stage 1`). Git records that, the comment does not stay true, and
it explains nothing about why the code is the way it is.

---

## 12. Checklist before considering a task done

- [ ] Code follows the layering rules in section 2
- [ ] Request and response Zod schemas exist and are used
- [ ] Swagger decorators complete, including error responses
- [ ] `npm run openapi:export` run and `openapi.json` committed
- [ ] Migration generated, reviewed, committed
- [ ] `.env.example` updated if configuration changed
- [ ] Tests added for logic and for the flow
- [ ] `npm run lint` and `npm run build` pass
- [ ] Relevant document in `docs/` updated if behaviour or structure changed —
      `CLAUDE.md` §5.1 says which one
- [ ] `CLAUDE.md` section 4 progress updated when a stage or phase completes
- [ ] A Conventional Commit message **proposed**, nothing committed (`CLAUDE.md` §6)
