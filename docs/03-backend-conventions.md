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

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  expiresIn: z.number().int(),
});

export class AuthTokensDto extends createZodDto(AuthTokensSchema) {}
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
- Multi-step writes run in a transaction. Redeeming a token and performing the
  action it authorises is one transaction, not two statements.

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
@ApiOkResponse({ type: AuthTokensDto })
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

---

## 11. Comments and documentation

- Comment **why**, not what. Code says what.
- Any non-obvious security decision gets a comment naming the reason
  (`// dummy verify to equalise response time — prevents user enumeration`).
- Public service methods get a short doc comment when the contract is not
  obvious from the signature.
- When behaviour diverges from what a document in `docs/` describes, update the
  document in the same commit.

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
- [ ] Relevant document in `docs/` updated if behaviour or structure changed
- [ ] `CLAUDE.md` section 4 updated if a phase completed
