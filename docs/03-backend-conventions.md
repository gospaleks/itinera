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
├─ guards/
└─ __tests__/
```

Every directory that exports more than two things gets an `index.ts` barrel.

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
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(12).max(128),
  displayName: z.string().min(2).max(64).trim(),
});

export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}
```

Rules:

- **Normalise in the schema**, not in the service: lower-case emails, trim
  strings. Then the service can assume clean input.
- **Every endpoint declares a response schema.** Responses are serialised
  through it, so a field that is not declared cannot leak. This is how
  `password_hash` stays out of responses structurally rather than by vigilance.
- **Never return a database row directly.** Map to a response object explicitly.
- Request schemas end in `RequestSchema`, response schemas in `ResponseSchema` or
  a domain noun (`AuthTokensSchema`).
- **Zod 4 note:** prefer the top-level format validators (`z.email()`, `z.uuid()`,
  `z.url()`); `z.string().email()` is deprecated in Zod 4. Confirm how transforms
  chain onto them (`.trim()`, `.toLowerCase()`) against the installed version
  when the first schema is written, and follow whatever works there consistently.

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

The refresh token never appears in any response schema. It exists only as a
`Set-Cookie` header, which is what makes it unreachable from JavaScript.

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
7. **Rate limit every unauthenticated endpoint.** Login, register, forgot
   password, resend verification, reset password.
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
  the profile and to tokens.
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

---

## 8. API documentation

Every endpoint carries Swagger decorators. Undocumented endpoints are incomplete
endpoints — the OpenAPI document is a deliverable, not a by-product.

```ts
@Post('login')
@Public()
@HttpCode(HttpStatus.OK)
@ApiOperation({
  summary: 'Authenticate with email and password',
  description:
    'Returns a short-lived access token in the body and sets a rotating refresh ' +
    'token as an httpOnly cookie scoped to /api/v1/auth.',
})
@ApiOkResponse({ type: AuthSessionDto })   // tokens + user; refresh uses AuthTokensDto
@ApiUnauthorizedResponse({ description: 'INVALID_CREDENTIALS' })
@ApiTooManyRequestsResponse({ description: 'RATE_LIMITED' })
login(@Body() dto: LoginRequestDto) { … }
```

Rules:

- `@ApiOperation` on every route, with a `description` when behaviour is not
  obvious from the summary — cookies, side effects, rate limits.
- Document error responses by their `code`, so the frontend can branch on them.
- Controllers are grouped with `@ApiTags` matching the module name.
- Endpoints requiring authentication use `@ApiBearerAuth()`.
- After changing any endpoint, run `npm run openapi:export` and commit the
  updated `openapi.json`. **This is part of the definition of done.**
- Routes mounted by `MastraModule` are invisible to `@nestjs/swagger`. Document
  them by hand in `docs/04-api-contract.md` and, if useful, merge a static
  OpenAPI fragment during export.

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
