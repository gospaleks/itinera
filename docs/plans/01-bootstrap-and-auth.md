# Plan 01 — Repository Bootstrap and Authentication

> **Status:** complete — all nine stages met their Definition of Done.
> The next plan is `docs/plans/02-agent-core.md`, written when phase 2 begins.
> **Phase of the project:** 1 of 6 (see `docs/00-project-overview.md` §6)
> **Goal:** a running, documented, secured NestJS API with a complete
> email-and-password account lifecycle and working email delivery.
>
> Work through the stages in order. Each stage has a **Definition of Done** —
> do not begin the next stage until the current one is met.

---

## Scope

**In scope**

- Repository skeleton, Docker Compose infrastructure, documentation wiring
- NestJS 11 backend on Express, TypeScript strict, validated configuration
- PostgreSQL with Drizzle ORM, migrations, PostGIS and pgvector extensions
- Email delivery via Nodemailer, captured by Mailpit in development
- Authentication: register, login, refresh with rotation and reuse detection,
  logout, logout-all, optional email verification, forgot and reset password,
  change password
- Swagger documentation and `openapi.json` export for Postman
- Rate limiting, security headers, structured logging, health checks
- Tests for authentication logic and flows

**Out of scope — do not implement**

- GitHub or any social login *(deferred; schema leaves room for it)*
- Any frontend code *(the directory stays empty)*
- Mastra, the agent, MCP servers, LLM integration *(phase 2 and later)*
- Roles, permissions, admin functionality
- Changing an email address after registration
- Two-factor authentication, account deletion, session listing UI

---

## Stage 0 — Repository skeleton

### Tasks

1. Initialise the repository with `main` as the default branch.
2. Create the directory structure:
   ```
   itinera/
   ├─ docs/plans/
   ├─ backend/
   └─ frontend/          # empty, with .gitkeep
   ```
3. Place the documentation files (`CLAUDE.md` at the root; `00`–`04` in `docs/`;
   this plan in `docs/plans/`).
4. Write `README.md`: what Itinera is, prerequisites (Node 24, Docker), how to
   start infrastructure and the backend, links into `docs/`.
5. Write `.gitignore`: `node_modules`, `dist`, `.env`, `.env.local`, `coverage`,
   `*.log`, `.DS_Store`. **`.env.example` must not be ignored.**
6. Write `docker-compose.yml` (see Appendix A).
7. Verify: `docker compose up -d`, then confirm both extensions are available:
   ```bash
   docker compose exec db psql -U itinera -d itinera \
     -c "select name from pg_available_extensions where name in ('postgis','vector');"
   ```
   Confirm Mailpit responds at http://localhost:8025.

### Definition of Done

- [x] `docker compose up -d --build` brings up both services cleanly, both healthy
- [x] `postgis` (3.6.4) and `vector` (0.8.5) are available **and create successfully**
- [x] `itinera_test` exists alongside `itinera`
- [x] Mailpit UI loads (HTTP 200 on :8025)
- [x] `docs/` contains all five documents; `CLAUDE.md` links resolve
- [x] Committed as `chore: bootstrap repository structure and local infrastructure`

`backend/` is deliberately not created here — `nest new` creates it in stage 1,
and git cannot track an empty directory anyway.

Coarse progress is mirrored in `CLAUDE.md` §4.1; tick both in the same commit.

---

## Stage 1 — NestJS skeleton

### Tasks

0. **Precondition — check the runtime first.** `node -v` must report 24.x.
   Scaffolding on Node 22 produces a lockfile and a native `argon2` build against
   the wrong runtime, and switching afterwards means rebuilding both. Add
   `"engines": { "node": ">=24" }` to `backend/package.json` so the mismatch fails
   loudly for anyone else who clones the repository.
1. Scaffold in `backend/`:
   ```bash
   npx @nestjs/cli new backend --package-manager npm --strict
   ```
   Confirm `@nestjs/platform-express` — **never Fastify**.
2. `tsconfig.json`: `strict: true`, `strictNullChecks: true`,
   `noUncheckedIndexedAccess: true`. **No path alias** — imports are relative.
   `nest build` emits `require("@/…")` verbatim, which Node cannot resolve in
   `dist/` without an extra rewrite step or dependency; `baseUrl` is deprecated
   in TypeScript 7.0 besides. The CLI's `--strict` flag sets only a subset of
   these, so check the generated file rather than assuming.
3. Install phase 1 dependencies from `docs/02-tech-stack.md` §2.1.
4. **Configuration** — `src/config/`:
   - `env.schema.ts`: Zod schema for every variable (Appendix B)
   - `configuration.ts`: typed factory grouping variables by concern
   - `config.module.ts`: global `ConfigModule` with `validate` wired to the Zod
     schema so a bad environment crashes at startup
   - **The schema enforces security floors, not just types.** Configuration is
     the easiest place to silently undo hard rule 8, because weakening a
     parameter there looks like a settings change rather than a code change.
     Minimums, enforced at startup:
     - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`: at least 32 characters, and
       **not equal to each other** — one secret for both defeats the point of
       separate token types
     - `ARGON2_MEMORY_COST` ≥ 19456, `ARGON2_TIME_COST` ≥ 2,
       `ARGON2_PARALLELISM` ≥ 1 (the OWASP baseline is a floor, not a default)
     - in production only: `MAIL_SECURE` true unless the host is explicitly
       local, and `CORS_ORIGINS` non-empty and not `*`
5. **Common layer** — `src/common/`: `DomainException` base plus the
   `ERROR_CODES` vocabulary from `docs/04-api-contract.md` §2,
   `AllExceptionsFilter` producing the standard envelope, `@Public()` and
   `@CurrentUser()` decorators. Concrete exception subclasses arrive with the
   stage that first throws them, so none of it is dead code. No
   `LoggingInterceptor`: `pino-http` already logs every request.
6. **`main.ts`**:
   - global prefix `api`, URI versioning, default version `1`
   - `cookie-parser`
   - `helmet`
   - CORS: explicit origin from configuration, `credentials: true`
   - global `ZodValidationPipe`
   - Swagger at `/api/docs` with `DocumentBuilder`: title, description, version,
     `addBearerAuth()`, `addCookieAuth('refresh_token')`, server URL
   - graceful shutdown hooks
7. **Health module** with `@nestjs/terminus`: `/health/live` and `/health/ready`.
8. **Logging**: `nestjs-pino`, pretty in development, JSON otherwise, silent
   under `NODE_ENV=test`, with redaction for `req.headers.authorization`,
   `req.headers.cookie`, `res.headers["set-cookie"]`, `req.body.password`,
   `req.body.newPassword`, `req.body.currentPassword`, `req.body.token`.
   The two cookie paths matter as much as the Authorization header: the refresh
   token travels in exactly those, and pino-http logs full response headers.
9. **`src/scripts/export-openapi.ts`**: build the document without listening,
   write `openapi.json`. Wire `npm run openapi:export`. It lives inside `src/`
   so it compiles with the rest of the code — NestJS decorators rule out running
   it through Node's type stripping, and a second tsconfig is not worth it.
   Routing conventions come from a shared helper so the exported paths cannot
   drift from the served ones.

### Definition of Done

- [x] `npm run start:dev` boots with no errors
- [x] `GET /api/v1/health/live` and `/health/ready` return 200
- [x] Removing a required environment variable crashes at startup with a clear
      message naming the variable — verified for missing, too-short, identical
      and below-floor values
- [x] Swagger UI renders at `/api/docs`; both security schemes present
- [x] `npm run openapi:export` writes a valid `openapi.json`
- [x] `build`, `lint`, `test`, `test:e2e` all pass
- [x] Authorization and cookie headers appear as `[Redacted]` in real log output
- [x] Commit: `feat(core): nestjs skeleton with config, logging, swagger`

---

## Stage 2 — Database layer

### Tasks

1. `src/database/drizzle.provider.ts`: a `pg.Pool` plus
   `drizzle(pool, { schema })`, exported as an injection token from a global
   `DatabaseModule`.
2. `drizzle.config.ts` at `backend/`: schema path, output `src/database/migrations`,
   dialect `postgresql`, credentials from the environment.
3. Schema files (Appendix C): `users.ts`, `refresh-tokens.ts`,
   `verification-tokens.ts`, `travel-profiles.ts`, plus `index.ts` re-exporting
   all of them.
4. **First migration is hand-written SQL** enabling the extensions:
   ```sql
   CREATE EXTENSION IF NOT EXISTS postgis;
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
   Create it with `drizzle-kit generate --custom --name=enable_extensions`, which
   writes the empty `.sql` file **and** its `meta/_journal.json` entry. A `.sql`
   file dropped into the folder by hand has no journal entry and is silently
   never applied. Generate it before the schema migration so it sorts as `0000`.
5. Generate and review the schema migration: `npm run db:generate`, read the SQL,
   commit it, then `npm run db:migrate`.
6. Add scripts: `db:generate`, `db:migrate`, `db:migrate:test`, `db:studio`.
   `drizzle-kit` **generates** migrations; a project-owned
   `src/scripts/migrate.ts` **applies** them, taking `--test` to target
   `DATABASE_URL_TEST`. That split avoids `cross-env` on Windows and lets the
   production image migrate without devDependencies. `db:seed` belongs to
   stage 8 — it seeds users, which do not exist until stage 5.
7. Extend `/health/ready` with a real `SELECT 1` database check, and **attach a
   `pool.on('error')` handler**. node-postgres emits `error` on idle clients when
   the connection drops; with no listener Node treats it as unhandled and kills
   the process, so the API would die on a database restart instead of reporting
   it. Health indicators must also scrub their own messages — a driver error
   carries host, port and database name, and the readiness route is public.

### Definition of Done

- [x] Migrations apply to an empty database from scratch
- [x] The test database is migrated too, and the e2e suite connects to it
- [x] All four tables exist with the intended indexes and constraints
- [x] `docker compose down -v` followed by up and migrate reproduces the schema
- [x] `/health/ready` reports the database honestly (503 naming `database: down`
      when it is stopped, back to 200 on its own once it returns)
- [x] The process **survives** a database outage rather than exiting
- [x] `CHECK` rejects a mixed-case email; `UNIQUE` rejects a duplicate; deleting
      a user cascades to the profile and both token tables
- [x] Commit: `feat(db): drizzle schema and migrations`

---

## Stage 3 — Mail module

Build this **before** authentication: verification and reset flows depend on it,
and a working mail path removes a whole class of debugging later.

### Tasks

1. `src/modules/mail/mail.service.ts`:
   - one Nodemailer transport created at module initialisation from configuration
   - `sendMail(to, content: EmailContent)` where
     `EmailContent = { subject: string; html: string; text: string }`
   - `verifyConnection()` used by the readiness check
   - failures are logged with structured context and **never propagated to the
     caller's HTTP response**
2. `src/modules/mail/templates/` — typed functions, one file each:
   - `verify-email.template.ts` → `verifyEmailTemplate({ displayName, verifyUrl, expiresInHours })`
   - `password-reset.template.ts` → `passwordResetTemplate({ displayName, resetUrl, expiresInMinutes })`
   - `password-changed.template.ts` → `passwordChangedTemplate({ displayName, changedAt })`
   - `layout.ts` — a single `wrapLayout(bodyHtml, previewText)` helper providing
     the shared shell
3. Template rules:
   - inline styles only, single-column table layout, maximum width 600 px
   - every email has both an HTML and a plain-text part
   - the action URL appears as a button **and** as visible copyable text
   - no images, no web fonts, no external CSS
   - the footer states that the message is automated and names the application
4. Extend `/health/ready` with an SMTP check.
5. Add a temporary development-only route or a script that sends one of each
   template, so rendering can be inspected in Mailpit. Remove or gate it behind a
   non-production guard before the demo.
   **Built as a script** (`npm run mail:preview -- you@example.com`), not a
   route: a route would be a live endpoint that mails an address of the caller's
   choosing, and it would have to be remembered and removed before the demo. The
   script refuses to run under `NODE_ENV=production`.

### Definition of Done

- [x] All three templates arrive in Mailpit and render correctly in its preview
- [x] Plain-text parts are present and readable
- [x] An unreachable SMTP host does not crash the application; it logs an error,
      `send()` returns `false`, and the process stays up
- [x] `/health/ready` reflects SMTP availability, and names `smtp` separately
      from `database` so the failing dependency is identifiable
- [x] Commit: `feat(mail): nodemailer service and transactional templates`

Two things settled here that later stages depend on:

- **`MailService.send()` never throws.** Stage 5 dispatches the verification
  email without awaiting it, and stage 7 does the same for password recovery; a
  mail outage must not turn into a failed registration or a 500.
- **Email copy was reviewed and approved** (direct register: what happened, what
  to do, what to do if it wasn't you). It is not placeholder text — changing it
  is a product decision, not a refactor.

---

## Stage 4 — Password and token services

Pure logic, no HTTP. Unit-testable in isolation.

### Tasks

1. `PasswordService`
   - `hash(plain)` and `verify(hash, plain)` using argon2id with
     `memoryCost: 19456, timeCost: 2, parallelism: 1`
   - `dummyVerify()` performing a hash comparison against a fixed hash, for
     equalising login response time on unknown emails
   - benchmark once and record the measured time per hash in a code comment
2. `TokenService`
   - `issueAccessToken(user)` — 15 minutes, payload `{ sub, email }`
   - `issueRefreshToken(user, context, familyId?)` — 7 days; returns the raw
     token and persists its SHA-256 hash with `family_id`, `expires_at`,
     `user_agent`, `ip`.
     **As built the signature differs from the sketch above** in two ways. It
     takes `context` — the `user_agent` and `ip` this stage is required to
     persist have to arrive from somewhere, as a plain object rather than a
     `Request`. And it takes the whole subject rather than a `userId`, because
     rotation has to mint the next access token and that carries `{ sub, email }`;
     the email travels in the refresh payload so `TokenService` needs no
     dependency on the users table. Changing an email after registration is out
     of scope for this plan, so the carried value cannot go stale — if that ever
     changes, rotation must re-read the user instead.
   - `rotateRefreshToken(raw, context)` — verify, look up by hash, and:
     - not found or expired → `InvalidRefreshTokenException`
     - **already revoked → reuse detected: revoke the entire family** and throw
     - valid → mark revoked, issue a replacement in the same family, return both
       tokens
   - `revokeToken(raw)`, `revokeAllForUser(userId)`,
     `revokeAllForUserExcept(userId, raw)`
3. `VerificationTokenService`
   - `issue(userId, type)` — 32 random bytes base64url; stores the SHA-256 hash,
     the type, and an expiry (24 h for verification, 30 min for reset);
     invalidates outstanding tokens of the same type for that user
   - `redeem(raw, type)` — inside a transaction: hash, look up, check type,
     expiry, and unused state, mark used, return the `userId`
4. Unit tests: hashing round-trip, rejection of a wrong password, rotation
   invalidating the old token, reuse detection revoking the family, expiry
   rejection, single-use enforcement.

### Definition of Done

- [x] All unit tests pass — 34 specs across the three services
- [x] Reuse detection is covered by an explicit test, including that it spares
      the user's other token families
- [x] No service in this stage imports anything HTTP-related — the only
      `@nestjs/common` imports are `Module`, `Injectable`, `Inject` and
      `OnModuleInit`
- [x] Commit: `feat(auth): password and token services`

Four things settled here that later stages depend on:

- **`PasswordService.verify` returns a boolean and never throws.** A malformed
  hash and a null `password_hash` are both `false`. `InvalidCredentialsException`
  belongs to stage 5, which is the layer that knows whether it is answering a
  login or a change-password.
- **`TokenService.revokeToken` is silent on an unknown token**, so stage 5's
  logout can be idempotent as the contract requires.
- **Repository methods take an optional trailing `DrizzleExecutor`**, and so does
  `VerificationTokenService.redeem`. Stage 7 needs redeem, the password write and
  the session revocation in one transaction; that parameter is how it gets one.
- **`npm run test` now needs the container**, exactly as `npm run test:e2e` does.

---

## Stage 5 — Core authentication flows

### Tasks

1. **Strategies** — `src/modules/auth/strategies/`
   - ~~`LocalStrategy` (`usernameField: 'email'`)~~ — **not built; see the
     departure note below**
   - `JwtStrategy` — bearer from the header, maps `payload.sub` to
     `req.user = { id, email }`
   - `JwtRefreshStrategy` — extracts the token from `req.cookies.refresh_token`,
     `passReqToCallback: true`
2. **Guards**: `JwtAuthGuard` registered **globally** with `@Public()` opt-out;
   ~~`LocalAuthGuard`~~; `JwtRefreshGuard`.
3. **`UsersModule`**: `UsersRepository` and `UsersService` owning the `users`
   table; `GET /users/me` and `PATCH /users/me`.
4. **`AuthService`**
   - `register(dto)` — inside one transaction: create the user with the hashed
     password and create the empty `travel_profile`. Then issue tokens, and
     dispatch the verification email **without awaiting it**.
   - `login(user, context)` — issue tokens, update `last_login_at`
   - `refresh(raw, context)` — delegate to `TokenService.rotateRefreshToken`
   - `logout(raw)` / `logoutAll(userId)`
5. **`AuthController`** — routes exactly as specified in
   `docs/04-api-contract.md` §3.2–3.6, with full Swagger decorators.
6. **Cookie helper** — one place that sets and clears the refresh cookie, so its
   attributes cannot drift between endpoints:
   ```ts
   { httpOnly: true, secure: isProduction, sameSite: 'strict',
     path: '/api/v1/auth', maxAge: refreshTtlMs }
   ```
7. **Rate limiting**: `@nestjs/throttler` globally, with per-route overrides
   matching the table in `docs/04-api-contract.md` §3.1. One of those limits is
   **per email rather than per IP** (`forgot-password`) and needs a custom
   tracker — see the implementation note under that table before writing it.
8. End-to-end tests: register → `/users/me` → refresh → logout → refresh fails;
   reuse of a rotated token revokes the family; login with a wrong password
   returns `INVALID_CREDENTIALS`.

### Definition of Done

- [x] Full register → login → refresh → logout cycle works over HTTP
- [x] A route without `@Public()` returns 401 without a token
- [x] Refresh rotation is observable — the old cookie stops working
- [x] Reuse of a rotated refresh token ends all sessions for that user
- [x] `password_hash` appears in no response, verified by test — asserted on the
      raw response text, so a nested field cannot hide
- [x] Rate limits return 429 with `Retry-After`
- [x] `openapi.json` regenerated and committed — eight paths, two tags
- [x] Commit: `feat(auth): register, login, refresh rotation, logout`

87 specs pass (59 unit, 28 e2e).

### Departure from the sketch: no `LocalStrategy`

Task 1 called for a Passport `local` strategy. It was not built, and the login
route takes `@Body() LoginRequestDto` and calls `AuthService.validateCredentials`
directly.

**Guards run before pipes.** `passport-local` would have read the *raw* body, so
a mixed-case email could never match `CHECK (email = lower(email))` and a missing
field would surface as 401 instead of `VALIDATION_FAILED`. Keeping the strategy
meant a `LocalAuthGuard` that parses the body with `LoginRequestSchema` itself
before delegating — roughly fifteen lines of compensation whose only purpose is
to undo the ordering. Dropping it removes a strategy, a guard, and the ordering
hazard, and is equally secure: the dummy-verify timing equalisation lives in
`AuthService`, not in the strategy, so it holds for any caller.
`docs/01-architecture.md` §4 and `docs/03-backend-conventions.md` §2 record the
rule this follows from. `passport-local` stays in `package.json` — removing it is
a tech-stack edit for no gain.

### Things settled here that later stages depend on

- **`AuthService.validateCredentials(email, password)` is reusable.** Stage 7's
  `change-password` verifies the current password with it rather than reaching
  for `PasswordService` directly, and gets the same exception and the same timing
  behaviour for free.
- **`UsersService.createWithProfile` owns the registration transaction.**
  `UsersModule` owns `users` **and** `travel_profiles`; `AuthModule` never
  queries either. `EmailAlreadyRegisteredException` therefore lives in
  `modules/users/exceptions/`, not in auth as `CLAUDE.md` §4.2.5 originally said.
- **`refresh-cookie.ts` is the only place the cookie exists.** `setRefreshCookie`,
  `clearRefreshCookie` and `readRefreshCookie` are the three touchpoints; the
  path is derived from `app.setup.ts` rather than written out. Stage 7's
  `reset-password` must **not** set a cookie — it returns 204 so a reset link
  cannot be converted directly into a session.
- **Every `@Throttle` override targets the throttler named `default`.** A named
  one emits `Retry-After-<name>`, which silently breaks the header the contract
  promises. Stages 6 and 7 add their routes' limits to
  `src/config/throttle.constants.ts`, which is not environment-driven.
- **The e2e suite runs serially and with throttling disabled by default.**
  `test/support/test-app.ts` is the only place an e2e app is built; new specs go
  through `createTestApp()`. Both facts are explained in
  `docs/03-backend-conventions.md` §10.
- **Response serialisation is now a mechanism, not a habit.** A route needs
  `@ZodSerializerDto(Dto)` for its schema to strip anything; the global
  interceptor does nothing without it.
- **Access tokens are not revocable**, by decision — see
  [ADR-0001](../adr/0001-no-database-lookup-when-verifying-an-access-token.md).
  Stage 7's "reset revokes all sessions" therefore means refresh tokens, and the
  window is bounded by `JWT_ACCESS_TTL`.

---

## Stage 6 — Email verification (optional, non-blocking)

### Tasks

1. `POST /auth/verify-email` — redeem the token, set `email_verified = true`.
2. `POST /auth/resend-verification` — issue a new token, invalidate previous
   ones, send the email, always return 204.
3. The verification link points at a **frontend** route
   (`{FRONTEND_URL}/verify-email?token=…`) which then calls the API. The frontend
   does not exist yet; the link is still built this way so nothing changes later.
4. `emailVerified` is exposed on `GET /users/me` so the frontend can show the
   soft banner. **No endpoint is blocked by verification status** — this is a
   deliberate product decision, recorded here so it is not "fixed" later.

### Definition of Done

- [x] Registration produces a verification email in Mailpit with a working link —
      asserted by parsing the link out of the real message, not by minting a token
- [x] Redeeming the token flips `emailVerified`, and `GET /users/me` agrees
- [x] A second redemption returns `INVALID_TOKEN`
- [x] An expired token is rejected, and the account stays unverified
- [x] Resend invalidates the previous token
- [x] Commit: `feat(auth): optional email verification`

102 specs pass (66 unit, 36 e2e). `openapi.json` regenerated — ten paths.

### Things settled here that stage 7 depends on

- **`AuthService` injects `DRIZZLE`** and opens the transaction for
  redeem-plus-action, passing the executor to `VerificationTokenService.redeem`
  and to the owning module's service. Stage 7's reset is the same shape with
  three participants instead of two. `docs/01-architecture.md` §4.3 records why
  this does not breach the module boundary.
- **`UsersService.markEmailVerified(id, executor?)`** is the template for the
  password write stage 7 needs: a service method, not just a repository method,
  carrying the optional trailing executor.
- **Resend on a verified account issues nothing and sends nothing**, and still
  answers 204. Recorded in `docs/04-api-contract.md` §3.8 — it is a product
  decision, not an optimisation to be "fixed".
- **`dispatchVerificationEmail` has two callers with different awaiting
  behaviour**: `register` runs it unawaited, `resendVerification` awaits it. Safe
  either way because it resolves whether or not the mail went out. Stage 7's
  `forgot-password` must use the *unawaited* form — there, timing is the
  enumeration channel.
- **`test/support/mailpit.ts` reads the mail that was really sent.** Stage 7's
  recovery flow gets its reset link the same way, and the password-changed
  confirmation is assertable with the same helper.

---

## Stage 7 — Password recovery and change

### Tasks

1. `POST /auth/forgot-password`
   - **always 204**, whether or not the account exists
   - when it exists: issue a reset token (30 minutes), send the email
   - dispatch without awaiting, so timing does not disclose existence
2. `POST /auth/reset-password`
   - one transaction: redeem the token, write the new hash, **mark the address
     verified**, and **revoke every refresh token** for that user
   - send the password-changed confirmation email
   - returns 204 — **never returns tokens**, so a reset link cannot be converted
     directly into a session — and clears the now-dead refresh cookie
3. `POST /auth/change-password`
   - verify the current password, write the new hash, revoke all refresh tokens
     **except** the current session, send the confirmation email
4. End-to-end tests: forgot → reset → old password rejected → new password works
   → previously issued refresh tokens rejected; forgot for an unknown email still
   returns 204 with comparable timing.

### Definition of Done

- [x] Full recovery flow works end to end through Mailpit — asserted by parsing
      the reset link out of the real message, never by minting a token
- [x] Reset revokes all sessions, and confirms the address on the way
- [x] Change-password keeps the current session alive and drops the others
- [x] Unknown email returns 204 and sends nothing, in comparable time
      (measured: 67 ms known, 65 ms unknown)
- [x] Reset tokens are single use and expire
- [x] The per-email limit is real: three spellings of one address share a
      counter, and a different address from the same client is unaffected
- [x] `openapi.json` regenerated and committed — thirteen paths
- [x] Commit: `feat(auth): password recovery and change`

131 specs pass (78 unit, 53 e2e).

### Two departures from the sketch

**The address becomes verified.** Task 2 above did not originally say so.
Redeeming a link delivered to the mailbox proves control of it exactly as an
`email_verification` token does, so requiring the user to then also open a
verification link asks them to prove something they have just proved. Recorded in
`docs/04-api-contract.md` §3.10 — it is a product decision, not an optimisation.

**The per-email limit is not a route-scoped guard.** `docs/04-api-contract.md`
§3.1 originally prescribed a `getTracker()` override on a guard applied with
`@UseGuards`. That does not work: a route-scoped `ThrottlerGuard` runs *in
addition to* the global one and reads the same `@Throttle` metadata, so the route
would silently carry two counters — 3/hour per address and an unpublished 3/hour
per IP. `@nestjs/throttler` 6.5.0 resolves a per-route `getTracker` from that same
metadata, so `THROTTLE_FORGOT_PASSWORD` carries the tracker and the controller
looks like every other route. The note in §3.1 was rewritten in the same change.

### Things settled here that stage 8 depends on

- **`UsersService.setPassword(id, hash, executor?)` is the only password write**,
  and it takes a hash, never a plaintext. `UsersService.findByEmail` is the one
  read on that service that answers `null` instead of throwing, because
  `forgot-password` treats "no such account" as an ordinary outcome.
- **`PasswordSchema` and `SingleUseTokenSchema`** now live in
  `modules/auth/dto/password.schema.ts` and `token.schema.ts`, shared by
  register, reset, change and both token routes. A rule that held at registration
  but not at reset would not be a rule.
- **`dispatchPasswordChangedEmail` has no `try/catch`**, unlike the two token
  dispatchers, because it issues nothing and both callers await it. The `try/catch`
  in the other two is what makes *unawaited* dispatch safe, not decoration.
- **Both Jest configurations are `.js` files** — `backend/jest.config.js` joined
  `backend/test/jest-e2e.js`, and the `jest` key is gone from `package.json`.
  Both carry `testTimeout: 30000` against the cold-start race described in
  `docs/03-backend-conventions.md` §10. Stage 8's "a clean clone works from
  nothing" check is exactly a cold start, and would have hit it.
- **`test/support/mailpit.ts` extracts by link target.** `extractVerificationToken`
  and `extractPasswordResetToken` share one private helper keyed on the frontend
  path, because both links carry `?token=` and a spec that grabbed the first one
  it saw would happily verify an email with a reset token and call it a pass.

---

## Stage 8 — Hardening and documentation

### Tasks

1. Review every route for the correct guard, rate limit, and Swagger decorators.
2. Confirm logger redaction by inspecting real log output for an auth request.
3. Add a seed script creating two development users, one verified and one not.
4. Regenerate `openapi.json`; build the Postman collection from it, with an
   environment and a token-capture script. **Generated by
   `npm run postman:export` rather than assembled in Postman** — see the
   departure note below.
5. Write `backend/README.md`: setup, scripts, environment variables, the flows.
6. Reconcile documents: update `docs/04-api-contract.md` to match reality, and
   set `CLAUDE.md` §4 to phase 1 complete, phase 2 next.
7. Write `backend/Dockerfile` (multi-stage) and verify the image runs migrations
   and starts. Do not adopt it for daily development.

### Definition of Done

- [x] `npm run lint`, `npm run build`, `npm run test`, `npm run test:e2e` all pass
- [x] A clean clone plus `docker compose up -d`, `npm ci`, `npm run db:migrate`,
      `npm run start:dev` works from nothing
- [x] Postman collection exercises every endpoint successfully — all fourteen
      operations walked in the collection's own order, including both emailed
      tokens read out of Mailpit
- [x] Documents reconciled with the code
- [x] Commit: `chore: phase 1 hardening and documentation`

### What the review turned up

The point of task 1 was to find the places where the code and the contract had
quietly diverged. Two, both small, both real:

- **`/users/me` could answer 429 and said so nowhere.** Declaring no `@Throttle`
  override is not declaring no limit — the catch-all still applies. The
  controller now carries `@ApiTooManyRequestsResponse` and
  `docs/04-api-contract.md` §4 gained a rate-limit column reading "default",
  because "no entry" was being read as "no limit".
- **`docker run --env-file` is not dotenv.** It keeps everything after `=`,
  trailing `#` comments included, and `.env.example` documents every variable
  with one. Passing `.env` straight to the image fails startup validation with a
  message that looks like a bad `.env` rather than a bad reader. Recorded in the
  `Dockerfile` header with the `sed` that fixes it.

### Departures from the sketch

**The Postman collection is generated, not hand-authored.** Task 4 said to import
`openapi.json` into Postman and build the collection there. A collection built
that way drifts the moment a route changes, and nothing catches it.
`npm run postman:export` derives requests, bodies, auth and folders from the
committed document instead, so an endpoint cannot go missing and a new body field
shows up as `{{fieldName}}` on the next export. What OpenAPI cannot supply — which
variable fills which field, what each request asserts and captures — lives in two
small tables in `src/scripts/export-postman.ts`.

**The collection was verified without Newman.** Adding a runner is a tech-stack
change (hard rule 1) for a one-off check. Instead the collection was verified
structurally — all fourteen operations present, correct method, path, auth mode
and body, every request carrying a test script — and the same fourteen requests
were then walked in the collection's own order with `curl`, reading the
verification and reset tokens out of Mailpit exactly as its two manual steps
describe.

### Things settled here

- **`npm run db:seed` is idempotent.** An account that already exists is left
  alone rather than reset — re-running must not revoke the sessions of whoever is
  mid-demo. Both addresses are under `.test`, a reserved TLD (RFC 2606), so they
  can never reach a real inbox.
- **The image runs as `node`, carries no `.env`, and does not migrate on start.**
  Migrations are a separate one-off invocation: a restarting replica would race
  every other replica through the same migration, and a failed one would become a
  crash loop that hides its cause.
- **Production mode was exercised, not assumed.** The smoke test ran the image
  with `NODE_ENV=production` and observed what only that branch produces — JSON
  logs and a `Secure` refresh cookie.

---

## Risks

| Risk | Mitigation |
|---|---|
| Time spent on auth polish instead of the thesis contribution | Stages 0–8 are a fixed budget of roughly one week. Anything not in scope stays out. |
| PostGIS and pgvector missing from the chosen image | Verified in stage 0, before any code is written |
| argon2 native build failure on the target platform | Detected in stage 4; the fallback is a documented switch to bcrypt with cost ≥ 12, recorded as a deviation |
| Email arriving in spam from the real domain | Irrelevant in development (Mailpit); configure SPF, DKIM, and DMARC before any external demo |
| Refresh cookie path too narrow, breaking logout | Path is `/api/v1/auth`, not `/api/v1/auth/refresh` — covered by an end-to-end test |
| Over-engineering towards production concerns | This is a thesis demo. No Redis, no queue, no session management UI. |

---

## Appendix A — `docker-compose.yml`

**Resolved on 2026-08-01 — see the committed `docker-compose.yml` for the real
file; the sketch below is kept for the record.** No published image carries both
extensions: `postgis/postgis:18-3.6` has no `vector.control`, and
`pgvector/pgvector:pg18` has no PostGIS. `infra/db/Dockerfile` therefore adds
`postgresql-18-pgvector` (PGDG serves 0.8.5, above the CVE-2026-3172 floor) on
top of the PostGIS image. Verified: PostGIS 3.6.4 and pgvector 0.8.5 both create
successfully.

```yaml
services:
  db:
    image: postgis/postgis:18-3.6          # superseded: build ./infra/db instead
    container_name: itinera-db
    environment:
      POSTGRES_USER: itinera
      POSTGRES_PASSWORD: itinera
      POSTGRES_DB: itinera
    ports:
      - "5432:5432"
    volumes:
      # WRONG for PostgreSQL 18 — see the note below
      - itinera-db-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U itinera -d itinera"]
      interval: 5s
      timeout: 5s
      retries: 10

  mailpit:
    image: axllent/mailpit:latest
    container_name: itinera-mailpit
    ports:
      - "1025:1025"   # SMTP
      - "8025:8025"   # web UI
    environment:
      MP_MAX_MESSAGES: 500
      MP_SMTP_AUTH_ACCEPT_ANY: 1
      MP_SMTP_AUTH_ALLOW_INSECURE: 1

volumes:
  itinera-db-data:
```

**Note — the data volume path changed in PostgreSQL 18.** The sketch above mounts
`/var/lib/postgresql/data`, which is correct up to PostgreSQL 17 and wrong for
18. The 18 images set `PGDATA=/var/lib/postgresql/18/docker` and declare the
volume at `/var/lib/postgresql`. Mounting the old path is a silent failure: the
named volume stays empty, the real data goes to an anonymous volume, and nothing
warns you until data is unexpectedly gone. Mount `/var/lib/postgresql`.

**Second note — the test database.** `POSTGRES_DB` creates only `itinera`, so
`itinera_test` (see Appendix B) will not exist and the e2e suite will fail on a
fresh machine with a confusing connection error. Create it from an init script
mounted into the container:

```yaml
    volumes:
      - itinera-db-data:/var/lib/postgresql/data
      - ./infra/db/init:/docker-entrypoint-initdb.d:ro
```

```sql
-- infra/db/init/10-create-test-db.sql
CREATE DATABASE itinera_test OWNER itinera;
```

Scripts in that directory run **only when the data volume is empty**, so after
`docker compose down -v` it is recreated automatically, and on an existing volume
it is skipped. Both databases need the extensions and the migrations, so stage 2
runs the migration command against each.

---

## Appendix B — `.env.example`

```bash
# ─── application ─────────────────────────────────────────────
NODE_ENV=development
PORT=3000
API_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5173          # target of emailed links
CORS_ORIGINS=http://localhost:5173

# ─── database ────────────────────────────────────────────────
DATABASE_URL=postgresql://itinera:itinera@localhost:5432/itinera
# separate database in the SAME container — e2e tests truncate tables, so they
# must never be able to reach the development data
DATABASE_URL_TEST=postgresql://itinera:itinera@localhost:5432/itinera_test

# ─── authentication ──────────────────────────────────────────
# generate with: openssl rand -base64 48
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d
ARGON2_MEMORY_COST=19456                    # 19 MiB (OWASP baseline)
ARGON2_TIME_COST=2
ARGON2_PARALLELISM=1

# ─── tokens ──────────────────────────────────────────────────
EMAIL_VERIFICATION_TTL_HOURS=24
PASSWORD_RESET_TTL_MINUTES=30

# ─── email ───────────────────────────────────────────────────
MAIL_HOST=localhost                         # mailpit in development
MAIL_PORT=1025
MAIL_SECURE=false
MAIL_USER=
MAIL_PASSWORD=
MAIL_FROM_NAME=Itinera
MAIL_FROM_ADDRESS=noreply@gospaleks.rs

# ─── phase 2+ — leave empty for now ──────────────────────────
# GOOGLE_GENERATIVE_AI_API_KEY=
# OPENROUTER_API_KEY=
# MAPBOX_ACCESS_TOKEN=
# AGENT_MODEL=google/gemini-flash
```

---

## Appendix C — Schema, as built

**Implemented in stage 2. The authoritative version is `backend/src/database/schema/`.**
This appendix now records only where the built schema departs from the original
sketch, and why — so the reasoning survives without keeping a second copy of the
code that would drift out of date.

| Departure | Reason |
|---|---|
| `id` defaults to `uuidv7()`, not `defaultRandom()` (v4) | PostgreSQL 18 provides `uuidv7()` natively. Time-ordered keys append to the end of the primary key index instead of scattering through it, and they sort by creation time, which makes seeded and debugged data readable. It also matches the `"0193…"` example already used in `docs/04-api-contract.md` |
| `users` carries `CHECK (email = lower(email))` alongside the unique index | The "stored lower-cased" property was previously guaranteed only by the Zod schema at the controller boundary; seeds, tests and any future non-HTTP caller bypass that. With the check, two accounts differing only in case cannot exist, and lookups stay `where email = $1` on a plain B-tree |
| Every `updated_at` has `.$onUpdate(() => new Date())` | `defaultNow()` fires only on insert, so without this the column stays frozen at the creation time. It is applied by Drizzle's query builder, which means a raw SQL `UPDATE` bypasses it |

Unchanged from the sketch: the four tables, `password_hash` nullable for a
future social login, `travel_profiles.user_id` as both primary and foreign key,
`onDelete: 'cascade'` on every foreign key, `timestamptz` throughout, and the
PostGIS and pgvector columns deferred to phase 3.

---

## Next plan

When this plan is complete, the next is
`docs/plans/02-agent-core.md`: Mastra integration, the streaming chat endpoint,
conversation memory, and the native weather and currency tools.
