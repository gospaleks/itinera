# 04 — API Contract

> Canonical catalogue of HTTP endpoints. The generated `backend/openapi.json` is
> the machine-readable form; this document is the human- and agent-readable form
> and additionally covers routes Swagger cannot see.
>
> Update this file in the same change as any endpoint change.
>
> Status: Phase 1 (authentication) and phase 2 (agent) complete; phase 3 (MCP)
> in progress. §6 is the agent surface; §7 arrived with plan 03 stage 5 and is
> the durable form of what the agent produces.

---

## 1. Conventions

- **Base path:** `/api/v1`
- **Content type:** `application/json` in both directions
- **Authentication:** `Authorization: Bearer <accessToken>` unless marked
  **Public**
- **Refresh cookie:** `refresh_token`, `HttpOnly`, `Secure` (production),
  `SameSite=Strict`, `Path=/api/v1/auth`. `SameSite=Strict` is a constraint on
  **deployment**, not only on the browser: the SPA and the API must share one
  registrable domain or the cookie is never sent and every session ends when the
  access token does. See
  [`adr/0007`](adr/0007-one-registrable-domain-for-the-deployed-system.md)
- **Rate limits** are per IP address unless stated otherwise — which behind a
  reverse proxy is true only if `TRUST_PROXY` names the right number of hops.
  Set too low, every caller shares one bucket; see `docs/08-deployment.md` §4
- **Errors** always use the envelope from `docs/03-backend-conventions.md` §4;
  the `code` field is the stable contract, not `message`

Interactive documentation: `/api/docs` · raw document: `/api/docs-json`

**Headers a cross-origin browser client may read.** CORS hides every response
header from scripts except six safelisted ones, unless the server names the rest
in `Access-Control-Expose-Headers`. `main.ts` names six, and each is load-bearing
for a browser client rather than merely useful:

| Header | Why a client needs it |
|---|---|
| `X-Thread-Id` | names the conversation a chat turn created (§6.1); without it a client cannot continue the thread it just started |
| `Retry-After` | integer seconds, on a 429 only — the wait a client should honour |
| `X-Request-Id` | matches the envelope's `requestId`, so a bug report can name the server-side log line |
| `X-RateLimit-Limit` / `-Remaining` / `-Reset` | set on **non**-429 responses; lets a client see a limit approaching rather than discovering it |

Omitting them does not fail loudly: `res.headers.get('X-Thread-Id')` simply
returns `null`, and the resulting break reads as an application bug. Nothing in
the test suite covers this — `createTestApp` builds its own application and never
runs `main.ts` — so it is recorded here instead. Development runs same-origin
behind the frontend's dev proxy and therefore never exercises the CORS path at
all (`docs/06-frontend-conventions.md` §6).

**What "per IP address" means here.** The address is the socket's, because
`trust proxy` is deliberately **not** set in `main.ts`. With it set, any client
could dictate its own `X-Forwarded-For` — resetting its rate-limit bucket at will
and poisoning the `refresh_tokens.ip` column that exists to explain a family
revocation after the fact. If a reverse proxy is ever put in front of the API,
the change is `app.set('trust proxy', <exact hop count>)`, never `true`.

---

## 2. Standard error codes

| `code` | HTTP | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Request failed schema validation; `details` lists field errors |
| `INVALID_CREDENTIALS` | 401 | Wrong email or wrong password — deliberately indistinguishable |
| `UNAUTHENTICATED` | 401 | Missing, malformed, or expired access token |
| `INVALID_REFRESH_TOKEN` | 401 | Refresh token missing, expired, revoked, or already used |
| `FORBIDDEN` | 403 | Authenticated but not permitted |
| `NOT_FOUND` | 404 | Resource does not exist |
| `EMAIL_ALREADY_REGISTERED` | 409 | Registration with an existing email |
| `INVALID_TOKEN` | 400 | Verification or reset token invalid, expired, or already used |
| `RATE_LIMITED` | 429 | Throttle exceeded; `Retry-After` header present |
| `MODEL_UNAVAILABLE` | 503 | The language-model provider refused or failed the turn, usually its own quota |
| `INTERNAL_ERROR` | 500 | Unexpected failure; details logged, not returned |

**`MODEL_UNAVAILABLE` is deliberately not `RATE_LIMITED`.** They are the same
shape of problem seen from opposite sides: one is this server declining to send
another request upstream, the other is upstream declining to serve it. A client
should back off differently — `RATE_LIMITED` comes with a `Retry-After` it can
obey and is entirely within the caller's control, while `MODEL_UNAVAILABLE` is
not influenced by anything the caller does. Reporting both as 429 would tell a
client it exceeded a limit it never approached, which is exactly the confusion
the `code` field exists to prevent.

---

## 3. Authentication — `/api/v1/auth`

### 3.1 Route summary

| Method | Path | Auth | Rate limit | Purpose |
|---|---|---|---|---|
| `POST` | `/auth/register` | Public | 5 / hour | Create an account and sign in |
| `POST` | `/auth/login` | Public | 5 / minute | Authenticate |
| `POST` | `/auth/refresh` | Cookie | 30 / minute | Rotate tokens |
| `POST` | `/auth/logout` | Cookie | 30 / minute | Revoke the current refresh token |
| `POST` | `/auth/logout-all` | Bearer | 10 / hour | Revoke every session |
| `POST` | `/auth/verify-email` | Public | 10 / hour | Redeem a verification token |
| `POST` | `/auth/resend-verification` | Bearer | 3 / hour | Send a new verification email |
| `POST` | `/auth/forgot-password` | Public | 3 / hour per email | Start password recovery |
| `POST` | `/auth/reset-password` | Public | 5 / hour | Complete password recovery |
| `POST` | `/auth/change-password` | Bearer | 5 / hour | Change password while signed in |

**Where these limits live.** `backend/src/config/throttle.constants.ts`, as typed
constants rather than environment variables — see
`docs/03-backend-conventions.md` §7.1. The values there mirror this table one for
one; changing one without the other is a defect.

**Every per-route override targets the throttler named `default`.** This is not
cosmetic: `ThrottlerGuard` emits a bare `Retry-After` only for that name and
`Retry-After-<name>` for any other, and the `RATE_LIMITED` row of §2 promises the
bare header. A named throttler would silently break the contract while still
returning 429.

**Not rate limited:** `/health/live` and `/health/ready` carry `@SkipThrottle()`.
An orchestrator polls them on a fixed schedule and reads a 429 as a failing
dependency, so a limited probe would report the application unhealthy for being
watched.

**Implementation note on `forgot-password`.** Its limit is *per email*, not per
IP, so `@nestjs/throttler`'s default tracker is wrong for it — that one keys on
the client address. `THROTTLE_FORGOT_PASSWORD` therefore carries a `getTracker`
alongside its `limit` and `ttl`, and the route declares it exactly like every
other override: `@Throttle({ default: THROTTLE_FORGOT_PASSWORD })`. The tracker
itself is `trackByEmail` in `src/config/throttle.constants.ts`.

Three properties it has to hold, and one earlier plan that had to be abandoned to
hold them:

- The key comes from the **submitted** address alone, never from a lookup, so the
  counter advances identically whether or not an account exists — an attacker
  must see the same three-then-429 pattern for every address they try. A limiter
  that consulted the database first would be exactly the enumeration oracle this
  endpoint's unconditional 204 was designed to close.
- It normalises the address itself. Guards run before pipes, so the tracker sees
  the raw body and `EmailSchema` has not lower-cased anything yet; without
  `trim().toLowerCase()` in the tracker, "3 per hour" would be 3 per spelling.
- A body with no usable `email` falls back to the caller's address, matching what
  the library's own tracker would return. Such a request is rejected by the
  validation pipe moments later, but it must still cost the sender something.

**This is deliberately *not* a route-scoped guard**, which is what an earlier
draft of this note prescribed. A `@UseGuards(...)` throttler does not replace the
global one — both run, both read the same `@Throttle` metadata, and the route
would quietly end up with two counters: 3/hour per address *and* an unpublished
3/hour per IP that blocks everyone behind one NAT. `@nestjs/throttler` 6.5.0
resolves a per-route `getTracker` from the same metadata the limit comes from, so
one guard and one counter is both simpler and the only version that matches this
table.

### 3.2 `POST /auth/register` — Public

Creates a user, creates the empty travel profile, issues tokens, and sends a
verification email. Verification is **optional**: the account is usable
immediately.

```jsonc
// request
{
  "email": "user@example.com",     // valid email, lower-cased and trimmed
  "password": "correct horse battery staple",  // 12–128 characters
  "displayName": "Aleksandar"      // 2–64 characters
}

// 201 Created — AuthSessionSchema
{
  "accessToken": "eyJhbGci…",
  "expiresIn": 900,
  "user": {
    "id": "0193…",
    "email": "user@example.com",
    "displayName": "Aleksandar",
    "avatarUrl": null,
    "emailVerified": false,
    "createdAt": "2026-08-01T10:00:00.000Z",
    "lastLoginAt": null
  }
}
```

The nested `user` object is the **same** `UserResponseSchema` that `GET
/users/me` returns — one user shape across the whole API, so the generated
frontend client has one `User` type. See `docs/03-backend-conventions.md` §3.1.

Sets the `refresh_token` cookie. Errors: `VALIDATION_FAILED`,
`EMAIL_ALREADY_REGISTERED`, `RATE_LIMITED`.

Notes: a failure to send the verification email must not fail registration — it
is logged and the user can request a resend. Registration necessarily reveals
whether an email is taken; this is the accepted trade-off against a confusing
sign-up experience, and it is documented rather than hidden.

### 3.3 `POST /auth/login` — Public

```jsonc
// request
{ "email": "user@example.com", "password": "…" }

// 200 OK — AuthSessionSchema, identical body shape to register
```

Sets the `refresh_token` cookie. Errors: `VALIDATION_FAILED`,
`INVALID_CREDENTIALS`, `RATE_LIMITED`.

Notes: performs a dummy hash verification when the email does not exist, so
response time does not disclose account existence. Updates `last_login_at`, and
the `lastLoginAt` in the response is that newly written value — it comes back from
the same `UPDATE … RETURNING`.

The email is normalised (trimmed and lower-cased) before it is looked up, so
`"  USER@Example.COM  "` signs in. That normalisation happens in the Zod schema at
the boundary, which is why this route reads `@Body()` and calls the service
directly rather than going through a Passport `local` strategy — a guard runs
*before* the validation pipe and would have seen the raw body. See
`docs/01-architecture.md` §4.

### 3.4 `POST /auth/refresh` — Refresh cookie

Empty body. Reads `refresh_token` from the cookie, verifies it, **rotates** it,
and returns a new access token.

```jsonc
// 200 OK — AuthTokensSchema, no user object
{ "accessToken": "eyJhbGci…", "expiresIn": 900 }
```

Errors: `INVALID_REFRESH_TOKEN`, `RATE_LIMITED`.

Notes: rotation is mandatory — the presented token is invalidated whether or not
the response reaches the client. Presenting an **already rotated** token is
treated as theft: the entire token family is revoked and every session for that
user ends.

### 3.5 `POST /auth/logout` — Refresh cookie

Empty body. Revokes the presented refresh token and clears the cookie.
Returns `204 No Content`. **Idempotent** — a missing or invalid cookie still
returns 204.

Idempotence is why this route carries **no guard**. `JwtRefreshGuard` answers 401
for an absent or forged cookie, which is right for `refresh` and wrong here, so
logout is `@Public()` and reads the cookie through `@RefreshToken()` instead.
`TokenService.revokeToken` is silent on an unknown hash, so the service needs no
special case either. The cookie is cleared unconditionally.

### 3.6 `POST /auth/logout-all` — Bearer

Revokes every refresh token for the current user and clears the cookie.
Returns `204 No Content`.

Note what this does **not** do: access tokens already issued keep working until
they expire, because verifying one reads no database
(see [ADR-0001](adr/0001-no-database-lookup-when-verifying-an-access-token.md)).
The guarantee is "no new access token can be minted", bounded by
`JWT_ACCESS_TTL`, not "no existing access token works".

### 3.7 `POST /auth/verify-email` — Public

```jsonc
// request
{ "token": "base64url…" }   // from the emailed link

// 200 OK
{ "emailVerified": true }
```

Errors: `VALIDATION_FAILED`, `INVALID_TOKEN`, `RATE_LIMITED`. The token is single
use and expires after 24 hours. Redeeming an already-redeemed token returns
`INVALID_TOKEN`; the client may treat this as benign if the account is already
verified. Unknown, expired, wrong-type and already-spent are one indistinguishable
code — a redemption endpoint that told them apart would confirm which links had
once been valid. Only a structurally absent token is `VALIDATION_FAILED`; a
malformed one is `INVALID_TOKEN` like the rest.

Notes: redeeming the token and setting `email_verified` happen in **one
transaction**, so a link can never be spent without the confirmation landing.
The response body is read back off the updated row rather than asserted. This
route returns **no tokens and sets no cookie** — like `reset-password`, a link
arriving by email cannot be converted directly into a session — and it is
deliberately the narrow `{ emailVerified }` shape rather than the shared user
object, because it is public and a leaked link must not disclose the address or
display name of the account it belongs to.

### 3.8 `POST /auth/resend-verification` — Bearer

Empty body. Sends a fresh verification email to the signed-in user and
invalidates previously issued verification tokens. Returns `204 No Content`,
including when the address is already verified.

In that case **nothing is issued and nothing is sent**. There is no enumeration
concern to trade against — the caller is authenticated and already learns its own
status from `GET /users/me` — so the 204 is simply the honest answer to "make
sure I have a working link", and skipping the send keeps a verified account from
being used as a mail generator and avoids minting a token that could never
usefully be spent.

Errors: `UNAUTHENTICATED`, `NOT_FOUND`, `RATE_LIMITED`. The 404 is the same
stateless-token case as `GET /users/me`.

### 3.9 `POST /auth/forgot-password` — Public

```jsonc
// request
{ "email": "user@example.com" }

// 204 No Content — always, regardless of whether the account exists
```

Errors: `VALIDATION_FAILED`, `RATE_LIMITED`.

Notes: **must not** disclose account existence. Response time must be comparable
in both cases, so email sending is dispatched without awaiting delivery — both
branches do exactly one indexed lookup and nothing else before answering. The
token expires after 30 minutes and is single use; issuing a new one invalidates
any outstanding token for that user. The rate limit is keyed on the submitted
address rather than the caller — see the implementation note under §3.1.

### 3.10 `POST /auth/reset-password` — Public

```jsonc
// request
{ "token": "base64url…", "newPassword": "…" }   // 12–128 characters

// 204 No Content
```

Errors: `VALIDATION_FAILED`, `INVALID_TOKEN`, `RATE_LIMITED`.

Notes: redeeming the token, updating the hash, marking the address verified, and
revoking **all** refresh tokens for the user happen in one transaction. A
confirmation email is sent afterwards. The client must sign in again — no tokens
are returned here, so a reset link cannot be turned directly into a session.

Two consequences worth stating outright, because neither is visible in the
request or the response:

- **The address becomes verified.** Redeeming a link delivered to the mailbox
  proves control of it exactly as an `email_verification` token does, so
  requiring the user to then also open a verification link would be asking them
  to prove something they have just proved. `GET /users/me` reports
  `emailVerified: true` afterwards even if the verification link was never
  opened.
- **The refresh cookie is cleared**, though none is set. Every refresh token for
  the user was just revoked, so a cookie left on the calling device is known
  dead — the same situation `logout-all` leaves behind, handled the same way.
  Access tokens already issued survive until they expire ([ADR-0001](adr/0001-no-database-lookup-when-verifying-an-access-token.md));
  "revokes all sessions" means refresh tokens, and the window is bounded by
  `JWT_ACCESS_TTL`.

### 3.11 `POST /auth/change-password` — Bearer

```jsonc
// request
{ "currentPassword": "…", "newPassword": "…" }

// 204 No Content
```

Errors: `UNAUTHENTICATED`, `VALIDATION_FAILED`, `INVALID_CREDENTIALS`,
`RATE_LIMITED`.

Notes: revokes all refresh tokens **except** the current session, so other
devices are signed out while the active one continues. The spared session is the
one identified by the refresh cookie on this request, and that cookie is left
untouched — no `Set-Cookie` is emitted at all. Without a cookie there is nothing
to spare and every token is revoked. Sends a confirmation email.

`currentPassword` is length-bounded but **not** held to the 12–128 rule that
`newPassword` is. It was accepted at some point in the past and the rule may have
tightened since; rejecting it at the boundary would lock the one account that
most needs to change its password out of doing so, and answering
`VALIDATION_FAILED` rather than `INVALID_CREDENTIALS` would disclose that the
stored password no longer satisfies current policy.

---

## 4. Users — `/api/v1/users`

| Method | Path | Auth | Rate limit | Purpose |
|---|---|---|---|---|
| `GET` | `/users/me` | Bearer | default | Current user |
| `PATCH` | `/users/me` | Bearer | default | Update `displayName`, `avatarUrl` |
| `GET` | `/users/me/preferences` | Bearer | default | The travel profile the agent plans against |
| `PATCH` | `/users/me/preferences` | Bearer | default | Update the travel profile |

"default" means no per-route override: the catch-all throttler in §3.1 applies,
100 per minute per client. That is a limit, not the absence of one — every route
here can answer `RATE_LIMITED`, and every one declares it.

```jsonc
// GET /users/me — 200 OK
{
  "id": "0193…",
  "email": "user@example.com",
  "displayName": "Aleksandar",
  "avatarUrl": null,
  "emailVerified": false,
  "createdAt": "2026-08-01T10:00:00.000Z",
  "lastLoginAt": "2026-08-01T12:30:00.000Z"
}
```

Errors: `UNAUTHENTICATED`, `NOT_FOUND`, `RATE_LIMITED`. The 404 is reachable on an
authenticated route: an access token is stateless and outlives the row it names,
so a subject deleted mid-window still presents a valid signature
(see [ADR-0001](adr/0001-no-database-lookup-when-verifying-an-access-token.md)).
404 is the honest answer — the credential is fine, the resource is gone.

```jsonc
// PATCH /users/me — request; both fields optional, at least one required
{
  "displayName": "Aleksandar",   // 2–64 characters, trimmed
  "avatarUrl": "https://…"       // valid URL, max 2048, or null to clear
}

// 200 OK — UserResponseSchema, the same shape GET returns
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `NOT_FOUND`, `RATE_LIMITED`.

An empty body `{}` is `VALIDATION_FAILED`, not a 200 no-op: an `UPDATE` with no
columns is a database error, and answering 500 for it would make the API's
problem look like the caller's. Omitting `avatarUrl` leaves it untouched; sending
`null` clears it.

Changing an email address is out of scope for phase 1 — it requires a
verify-then-swap flow and is not needed for the demo. `emailVerified` and
`lastLoginAt` are the system's to write and are not accepted here.

### 4.1 Travel preferences

The travel profile is what the agent plans against: it is read on every chat turn
and rendered into the system prompt (§6.2). It lives on its own routes rather than
inside `/users/me` because the account shape and the agent's context are different
contracts, and `/users/me` is called far more often than the profile changes.

```jsonc
// GET /users/me/preferences — 200 OK — PreferencesResponseSchema
{
  "schemaVersion": 1,          // written by the server; a client may not send it
  "homeCity": "Niš",           // 1–80 characters, trimmed
  "homeAirport": "INI",        // IATA, three letters, upper-cased on the way in
  "budgetTier": "mid",         // budget | mid | comfort
  "currency": "EUR",           // ISO 4217, three letters, upper-cased
  "interests": ["food", "history"],   // food culture history nature nightlife art shopping sport
  "pace": "relaxed",           // relaxed | moderate | packed
  "mornings": "late",          // early | late
  "dietary": ["vegetarian"],   // vegetarian vegan halal kosher gluten_free lactose_free nut_allergy
  "accommodationType": "apartment",   // hotel | apartment | hostel
  "mobility": "moderate",      // low | moderate | high — walking tolerance
  "avoid": ["gužve"]           // free text, at most 10 entries of 40 characters
}
```

Errors: `UNAUTHENTICATED`, `NOT_FOUND`, `RATE_LIMITED`.

**Every field is always present.** A preference that has not been set reads as
`null`, and an unset list as `[]`; nothing is merely absent. A freshly registered
account therefore answers the document above with every value emptied — not a 404,
and not `{}` — so a client can render the whole form from one response. The
profile row is created in the same transaction as the account, so the only way to
reach the 404 is the one §4 already describes: a token that outlived its subject.

```jsonc
// PATCH /users/me/preferences — request; every field optional, at least one required
{
  "pace": "relaxed",
  "homeAirport": null,    // clears a single-value field
  "interests": []         // clears a list
}

// 200 OK — PreferencesResponseSchema, the same shape GET returns
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `NOT_FOUND`, `RATE_LIMITED`.

The patch is **merged**, not substituted: a field the request does not mention
keeps its stored answer. A single-value field is cleared by sending `null`; a list
is cleared by sending `[]`. Lists are replaced wholesale rather than appended to,
which is how a multi-select sends its state anyway. An empty body `{}` is
`VALIDATION_FAILED` for the reason `PATCH /users/me` is.

**The schema is closed.** An unknown field is rejected rather than stripped, so a
caller can never believe it saved something it did not — this is the contract
phase 3's approval-gated `update_preferences` tool is written against.
`schemaVersion` is the server's to write: sending it is `VALIDATION_FAILED`. It is
stamped into every stored document so that a later version of this schema can read
an older row and know what it is looking at.

Values are normalised at the boundary, so `"ini"` is stored and returned as
`"INI"`. A code that is not three letters, or a value outside one of the closed
vocabularies above, is `VALIDATION_FAILED` with the offending field named in
`details`.

---

## 5. Health — `/api/v1/health`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health/live` | Public | Process is alive |
| `GET` | `/health/ready` | Public | Dependencies reachable |

Both return the `@nestjs/terminus` result shape, `{ status, info, error, details }`
— **not** the standard error envelope, even on failure. A readiness probe whose
job is to say *which* dependency is down would be useless flattened into
`INTERNAL_ERROR`, so this is one of the two documented exceptions to §2; the
other is a failure part-way through the agent stream, in §6.2.

```jsonc
// GET /health/ready — 200 OK
{ "status": "ok",
  "info":    { "database": { "status": "up" }, "smtp": { "status": "up" } },
  "error":   {},
  "details": { "database": { "status": "up" }, "smtp": { "status": "up" } } }

// GET /health/ready — 503 Service Unavailable (SMTP down, database fine)
{ "status": "error",
  "info":    { "database": { "status": "up" } },
  "error":   { "smtp": { "status": "down", "message": "unreachable" } },
  "details": { "database": { "status": "up" },
               "smtp": { "status": "down", "message": "unreachable" } } }
```

`/health/live` checks nothing on purpose: a liveness probe that fails because the
database is down invites a restart that cannot fix anything. It stays 200 through
a database outage.

`/health/live` also names the release that is running — the one field outside
Terminus' shape, added 2026-11-19 (ADR-0008):

```jsonc
// GET /health/live — 200 OK, Cache-Control: no-cache, no-store, must-revalidate
{ "status": "ok", "info": {}, "error": {}, "details": {}, "version": "v1.0.0" }
```

`version` is the release tag the image was built as, and `dev` from any build
that is not a release. The deploy workflow waits for it to equal the version it
just deployed, which is how it tells the new container from the old one still
answering — so the response must never be cached, and an e2e spec asserts the
header. It is public, like the route: it names a tag and nothing else.
`/health/ready` does not carry it.

`/health/ready` checks the database and SMTP, reported under the keys `database`
and `smtp` so the failing dependency is identifiable. Indicator messages are
deliberately generic — a driver or SMTP error carries the host, port, database
name and sometimes the username, and this route is public. The real cause is
logged.

---

## 6. Agent — `/api/v1/agent`

First-party NestJS controllers, not a mounted framework router
([`docs/adr/0002`](adr/0002-first-party-agent-http-surface.md)). They are
therefore ordinary routes: versioned like the rest of the API, visible to
`@nestjs/swagger`, present in `openapi.json` and in the Postman collection, and
covered by the global guards, the error envelope and the response serialiser.

| Method | Path | Auth | Rate limit | Purpose |
|---|---|---|---|---|
| `GET` | `/agent/status` | Bearer | default | Identity the agent acts under, and the registered agents |
| `POST` | `/agent/chat` | Bearer | 10 / minute | Send a message, stream the reply |
| `POST` | `/agent/chat/approval` | Bearer | 10 / minute | Approve or decline a pending tool call, stream the rest |
| `POST` | `/agent/chat/resume` | Bearer | 10 / minute | Answer a tool waiting for the traveller to choose, stream the rest |
| `GET` | `/agent/threads` | Bearer | default | List the caller's conversations |
| `POST` | `/agent/threads` | Bearer | default | Start a conversation |
| `PATCH` | `/agent/threads/{id}` | Bearer | default | Rename a conversation |
| `DELETE` | `/agent/threads/{id}` | Bearer | default | Delete a conversation and its messages |
| `GET` | `/agent/threads/{id}/messages` | Bearer | default | Read one page of a conversation |
| `GET` | `/agent/threads/{id}/pending-approval` | Bearer | default | Read the tool call this conversation is waiting on |
| `GET` | `/agent/threads/{id}/pending-selection` | Bearer | default | Read the options this conversation is waiting for a choice on |

The chat limit is stricter than the catch-all and is sized against the **model
provider**, not this server: one turn is up to three upstream calls — the scope
classification, the reply, and on a conversation's first message the generated
title — against a free tier reported as low as 10 requests per minute. A looser
limit would only convert our 429 into the provider's, later and less clearly.
Thread management carries no override because it costs a query, not a token.
Note that the classifier is the *cheap* one of the three and it is what stops an
out-of-scope turn from spending the other two.

`/agent/chat/approval` carries the **same** limit for the same reason — resuming
a suspended run calls the model — but it is a **separate counter**, because
`ThrottlerGuard` keys per route. So a client can spend 10 turns and 10 approvals
in a minute rather than 10 of both. That is deliberate: an approval is a reply to
something the agent asked for, and making a user wait out the chat budget to
answer a question the agent posed would be a worse failure than the extra calls.
It costs no classifier call, because input processors do not run on a resume.

`/agent/chat/resume` is the third member of that family and carries the same
limit on its own counter, for the identical reason: it resumes a run, so it calls
the model, and a traveller answering a question the agent asked should not be
made to wait out the chat budget. **It is a different route from
`/agent/chat/approval` rather than a mode of it, and that is plan 05's central
design claim** — the two express different human decisions. An approval answers
*may I commit this?* with a boolean and is raised by `requireApproval` before a
tool runs; a selection answers *which of these?* with an option id and is raised
by a tool calling `suspend()` from inside its own body. Mastra keeps them apart
on the run itself — an approval entry carries the model's `args`, a selection
carries the tool's `suspendPayload`, and the two are mutually exclusive — so
folding them into one route with a discriminated body would mean re-deriving that
distinction from the request instead of reading it from storage. Sending one to
the other's route is refused: a selection body against a pending approval is a
404, because from the selection route's point of view nothing in that
conversation is waiting for a choice.

**There is no `chats` table.** Conversations are Mastra memory threads in
`mastra_threads` / `mastra_messages`, and these routes are thin
authenticated wrappers over the Memory API
([`docs/plans/02-agent-core.md`](plans/02-agent-core.md) §4.1). The transcript is
a conversation log, not the source of truth for structured trip data — that is
the `trips` table in phase 3 — so nothing durable depends on it.

**The identity rule, which every route in this section obeys.** The resource id
the agent acts under is derived from the verified access token by
`createAgentRequestContext(user)` and from nothing else. A `resourceId` or
`userId` in a query string or a request body is not overridden — it is never
read, because the function that builds the context takes only the authenticated
user. Streaming, when it arrives, uses `fetch` rather than `EventSource` so the
bearer token stays in the `Authorization` header and out of URLs and logs
(`docs/01-architecture.md` §5, §3.3).

### 6.1 `GET /agent/status` — Bearer

Reports the identity the agent runtime resolved for the caller, which agents are
registered on it, and what this deployment can do.

```jsonc
// 200 OK — AgentStatusResponseSchema
{
  "resourceId": "0199c0de-0000-7000-8000-000000000001",  // the caller's own user id
  "agents": ["travel"],                                  // ids of the registered agents
  "capabilities": {
    "maps": true,      // MAPBOX_ACCESS_TOKEN is configured
    "supply": true     // SUPPLY_PROVIDER is not "off"
  }
}
```

Errors: `UNAUTHENTICATED`, `RATE_LIMITED`.

Notes: `resourceId` is schema-validated as a UUID, so a value that did not come
from the users table fails serialisation and answers 500 rather than reaching
the client — the same mechanism that keeps `password_hash` out of a response
(`docs/03-backend-conventions.md` §3). The route exists to make the identity
boundary observable: an e2e spec calls it with one user's token and another
user's id planted in both the query and the body, and asserts the response is
unchanged.

**`capabilities` says what is switched on, not what has connected**, and that is
a deliberate limitation rather than an approximation. Both booleans are read
from configuration, so the route stays synchronous and cheap: deriving `maps`
from the *resolved* MCP tool set would be more accurate and would, on a cold
process, spawn `npx -y @mapbox/mcp-server` and wait for a registry download
(`CLAUDE.md` §4.6.15) — so a client polling status at boot would pay minutes for
a boolean. The cost is that a configured token whose server later fails to start
still reports `maps: true`, which is the better error to make: the alternative
reports `false` for a deployment that is merely slow.

Both fields are **required**. A client that could not tell "the feature is off"
from "an older server that does not say" would have to guess, and both guesses
are wrong somewhere — assuming present shows a screen that 404s, assuming absent
hides a feature that works. Read it once per session: it comes from
configuration, so it cannot change while the process is running.

*Added in phase 5 stage 0. Path and operation counts did not change; only this
response schema did.*

### 6.2 `POST /agent/chat` — Bearer

Sends one message to the travel agent and streams the reply.

```jsonc
// request
{
  "message": "Predloži mi tri dana u Rimu",  // 1–4000 characters, trimmed
  "threadId": "0199c0de-…"                   // optional; omit to start a conversation
}
```

The response is **not** JSON. It is an
[AI SDK UI message stream](https://ai-sdk.dev) — `Content-Type:
text/event-stream`, with `x-vercel-ai-ui-message-stream: v1` — so an
`@ai-sdk/react` `useChat` client consumes it without a translation layer. The
headers are set by the AI SDK itself, from its own `UI_MESSAGE_STREAM_HEADERS`.

`X-Thread-Id` on the response names the conversation. When the request omitted
`threadId` the server created one; the client must keep that value and send it
back on the next turn. It travels as a header rather than in the body because
the body belongs to the AI SDK's protocol and must not carry application fields.

**The one case where the header is absent** is a turn that both started a
conversation and was refused by the scope guardrail. The server withdraws the
thread it had just created, so there is no id to report — see the last bullet of
this section. A client must therefore treat `X-Thread-Id` as *present when the
turn produced a conversation*, and start the next message with no `threadId`
when it is missing, rather than assuming a value it can reuse.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN` (the thread belongs
to another user), `NOT_FOUND` (no such thread), `RATE_LIMITED`,
`MODEL_UNAVAILABLE`.

Notes: the conversation is scoped to the caller's id, taken from the verified
access token. A `threadId` naming someone else's thread is refused with 403
rather than silently answered from a different conversation, and there is no
request field through which a `resourceId` could be supplied at all
(`docs/01-architecture.md` §3.3). Streaming is `fetch`-based, so the token stays
in the `Authorization` header and out of URLs (§5 of that document).

**The caller's travel profile is part of every turn.** The agent's instructions
are resolved per request: the profile stored at §4.1 is read by user id — the same
one that scopes the conversation — and rendered into the system prompt before the
model sees the message. There is nothing to send and nothing to switch on; setting
a preference changes the next reply. Only fields the user actually filled in are
rendered, so an untouched profile adds nothing to the prompt, and the agent is
told that anything said in the conversation overrides the profile for that trip.
Disconnecting aborts generation — an abandoned browser tab stops costing model
quota.

**Exception to §2, the second and last one.** A failure *after* the first byte
of the stream cannot be an error envelope: the status line and headers are
already sent. Such a request ends with a truncated stream and no envelope, and
the reason is logged as `request.failed.mid_stream`. Every failure reachable
*before* generation starts — validation, auth, ownership, rate limit — is a
normal envelope with the codes above.

**When the model provider is out of quota, the answer is `MODEL_UNAVAILABLE`
(503), not a 500.** The server reads the stream up to its first decisive chunk
before writing any headers, which is what keeps a provider rejection on the near
side of the line just described — and a rejection is always on that side, because
the request never reached a model at all. A failure genuinely *mid-generation*
cannot be an envelope, so it arrives as an `error` part inside the stream; a
client should treat that the same way it treats a truncated one. The cost of the
peek on a healthy turn is nil: it waits for the first chunk the client was
waiting for anyway.

**A message that is not about travel is answered with a fixed redirect, and
that is still a 200.** Before the main model runs, a cheap classifier decides
whether the turn belongs to a travel planner; an out-of-scope one is aborted and
the server streams one of a few pre-written redirects, in the language the user
wrote in. It is *not* an error: the request was well-formed and the product
declined to answer it, and it could not be an envelope anyway for the reason
just above. Borderline messages are deliberately let through — a false refusal
costs a real traveller more than an off-topic answer costs anyone
(`docs/plans/02-agent-core.md` §4.3).

Two consequences a client has to know about:

- The redirect arrives as ordinary `text-*` parts, so `useChat` renders it as a
  normal assistant message with no special handling. Alongside it the stream
  carries a **`data-tripwire`** part (`{ reason, metadata: { category,
  language, refusal }, processorId }`) and finishes with `finishReason: "other"`.
  A client that wants to render a decline differently can key on that part; one
  that does not can ignore it.
- **A refused turn is not persisted.** Neither the question nor the redirect
  reaches the transcript, so it is absent from `GET /agent/threads/{id}/messages`
  and disappears on reload. That is deliberate — off-topic text would otherwise
  sit in the window the model replays on every later turn.
- **A refusal that would have started a conversation starts none.** The server
  creates the thread before the agent runs, because the agent needs one; when
  the guardrail then refuses, that thread is withdrawn and no `X-Thread-Id` is
  reported. Otherwise the user's sidebar would fill with empty untitled
  conversations that hold nothing — nothing was persisted — and cannot be told
  apart from real ones. Refusals *inside* an existing conversation change
  nothing: the thread is the user's, it keeps its title and its history, it
  reports its id as usual, and the next message carries on normally.

**A turn can end in a question rather than a reply.** The agent may change the
caller's saved travel profile, and that write is gated: when the model decides to
call `update_preferences`, the run suspends *before* the tool executes and the
stream ends with an approval request instead of an answer. Nothing has been
written at that point, and nothing will be until the client answers with
`POST /agent/chat/approval` (§6.9). Two parts carry it, and a client needs both:

- **`tool-approval-request`** — the protocol-level part, with `approvalId` and
  `toolCallId`. `approvalId` is `<runId>::<toolCallId>`; it exists for clients
  rendering the AI SDK's own approval UI. **This API never reads it back.**
- **`data-tool-call-approval`** — `{ runId, toolCallId, toolName, args }`, which
  is what a confirmation dialog is built from: `args` is the exact change the
  model proposed.

A client that ignores both renders an assistant message with no text, so handling
the approval flow is not optional once the agent has a gated tool.

**A turn can also end before the model was finished, and the stream says so.**
The provider sometimes stops generating for a reason that is neither an error
nor a completion — a content-side halt, which the AI SDK maps to the finish
reason `other`. The request succeeded, the text already streamed is real, and
the answer simply stops mid-sentence. On the wire that is otherwise
**indistinguishable from a normal ending**: same `finish-step`, same `finish`.

So the server injects one part immediately before `finish`:

- **`data-turn-cut-short`** — `{ reason }`, the mapped finish reason. Render it
  as a note under the reply, not as an error: nothing failed, and the answer
  above is worth reading. The provider's *raw* reason is not on the wire; it is
  in the server log (`agent.turn.cut_short`).

Two things follow. It applies to `POST /agent/chat/approval` as well — a resumed
turn runs the model the same way. And **it does not survive a reload**: the part
is written at the HTTP edge, downstream of everything persisted, so a history
read returns the truncated text with no marker beside it. The same limit as the
guardrail's injected refusal, for the same structural reason.

### 6.3 `GET /agent/threads` — Bearer

Lists the caller's conversations, most recently active first.

```jsonc
// 200 OK — ThreadListResponseSchema
{
  "threads": [
    {
      "id": "61e58090-d21b-4eab-aa89-1b0df09c04b8",
      "title": "Trodnevni itinerar za Rim",  // null until the agent names it
      "createdAt": "2026-08-07T22:49:10.104Z",
      "updatedAt": "2026-08-07T22:49:10.104Z"
    }
  ]
}
```

Errors: `UNAUTHENTICATED`, `RATE_LIMITED`.

Notes: unpaginated, deliberately. A user's conversations do not grow the way one
conversation's messages do, and a sidebar wants the whole list; the response is
an object rather than a bare array so that judgement can be revised without
breaking every client. There is no filter parameter, because there is nothing to
filter by — the list is scoped to the access token and a caller cannot ask for
anyone else's.

**`title: null` means "not named yet"**, and the distinction is real. Mastra
stores an untitled thread as an empty string; the mapper converts it, so a
client can render a placeholder instead of a blank row.

### 6.4 `POST /agent/threads` — Bearer

Starts a conversation. Only needed to open an empty one up front — sending a
message with no `threadId` to §6.2 also creates one.

```jsonc
// request — the whole body is optional
{
  "title": "Zimovanje"   // 1–120 characters, trimmed; omit to let the agent name it
}

// 201 Created — ThreadResponseSchema
{ "id": "…", "title": "Zimovanje", "createdAt": "…", "updatedAt": "…" }
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `RATE_LIMITED`.

Notes: supplying a `title` here **opts out of automatic naming**, because
generation only runs while a thread's title is empty. That is a consequence
worth stating rather than a rule this API invented.

### 6.5 `PATCH /agent/threads/{id}` — Bearer

Renames a conversation.

```jsonc
// request
{ "title": "Rim, moj plan" }   // required, 1–120 characters, trimmed

// 200 OK — ThreadResponseSchema
{ "id": "…", "title": "Rim, moj plan", "createdAt": "…", "updatedAt": "…" }
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

Notes: `title` is required rather than optional, so an empty body is a validation
error instead of a silent no-op. A renamed thread is never auto-titled
afterwards — the name the user chose stands.

### 6.6 `DELETE /agent/threads/{id}` — Bearer

Deletes a conversation and every message in it. Answers **204** with an empty
body.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

Notes: irreversible, and the transcript is not archived anywhere else. The
messages go in the same transaction as the thread row — by an explicit delete
inside `@mastra/pg`, not by a foreign-key cascade, which matters only if someone
later inspects the schema and finds no `ON DELETE CASCADE` to explain it.

**Deleting a brand-new conversation is safe, and did not used to be.** A thread
is named a second or two after its first message, in the background. While the
framework owned that write it performed it as an upsert, so a title landing
after a delete *re-created* the thread — titled, empty, and back at the top of
the list. Since stage 7 the title is written with an update instead, which fails
harmlessly on a row that is gone, so a delete is final from the moment it
returns 204.

### 6.7 `GET /agent/threads/{id}/messages` — Bearer

Returns one page of a conversation, in the same AI SDK UI message format §6.2
streams — so a client renders history and live replies through one type.

```jsonc
// GET /agent/threads/{id}/messages?page=0&perPage=50
// 200 OK — ThreadMessagesResponseSchema
{
  "messages": [
    {
      "id": "…",
      "role": "user",                                  // system | user | assistant
      "parts": [{ "type": "text", "text": "Idem u Rim" }]
    }
  ],
  "total": 2,
  "page": 0,
  "perPage": 1,
  "hasMore": true
}
```

Query: `page` (integer ≥ 0, default 0) and `perPage` (1–100, default 50). Both
are coerced from strings, so `?perPage=10` is valid; `?perPage=1000` is
`VALIDATION_FAILED` rather than a silently clamped value.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

**Page 0 is the newest page**, and higher pages go further back, while messages
*within* a page read oldest-first. This is not an accident of the wrapper: given
no explicit ordering, Mastra's `recall` takes the most recent `perPage` messages
and reverses them. It is also the order a chat client wants — open a conversation
on page 0, fetch page 1 when the user scrolls up — so it is passed through rather
than corrected.

Notes: `parts` is the one deliberately open shape in this document. The part
union belongs to the AI SDK and grows with every tool the agent gains, so the
response schema pins only that each part declares a `type` and lets the rest
travel. A closed schema would not reject an unknown part, it would silently strip
it, and the client would render a message with pieces missing and no error
anywhere.

Ownership is checked in this application's own code before any read, and that is
load-bearing rather than defensive: Mastra's memory API does not enforce access
control, and `listThreads`, `recall`, `updateThread` and `deleteThread` would all
act on another user's thread if handed its id. §6.2's reserved-context-key
guarantee constrains the *agent* path only.

### 6.8 `GET /agent/threads/{id}/pending-approval` — Bearer

Reports the tool call this conversation is waiting on, if any.

```jsonc
// 200 OK — PendingApprovalResponseSchema
{
  "pending": {
    "toolCallId": "call_iQ8…",
    "toolName": "update_preferences",
    "args": { "budgetTier": "mid" },        // exactly what will run if approved
    "suspendedAt": "2026-08-14T09:12:44.318Z"
  }
}

// 200 OK — nothing is waiting
{ "pending": null }
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

**200 either way, rather than a 200/204 split.** "Is anything waiting?" is one
question and gets one response shape; a client parses the same body and branches
on `pending` instead of on a status code. It is the same dense-document
convention as §4.1: absence is `null`, never an absent field.

**`args` comes from the run's stored snapshot, not from the client.** That is the
point of the route. A browser that was reloaded, or that reconnected to a
different instance after a redeploy, can re-render the confirmation dialog
showing the change actually at stake — so the user approves what will run rather
than what they were once told. It is also why this API needs no approval-signing
secret and no argument fingerprint: the arguments never round-trip through the
client, so there is nothing for a modified client to alter between the question
and the answer.

A conversation has at most one pending approval in practice, and when several
runs are somehow suspended the most recently suspended one is reported.

### 6.9 `POST /agent/chat/approval` — Bearer

Answers the approval a chat turn suspended on, and streams the rest of that turn.

```jsonc
// request
{
  "threadId": "0199c0de-…",     // required
  "approved": true,             // required; false declines
  "toolCallId": "call_iQ8…"     // optional, verified when sent
}
```

The response is the same AI SDK UI message stream `POST /agent/chat` produces —
byte-for-byte the same format, because it is the *continuation* of the assistant
message the client is already rendering, not a new one. `X-Thread-Id` is always
present here: the thread existed before the request and is never withdrawn.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN` (the thread belongs
to another user), `NOT_FOUND` (no such thread, **or** nothing in it is waiting for
an approval), `RATE_LIMITED`, `MODEL_UNAVAILABLE`.

**There is no `runId` field, and that is the security design rather than an
omission.** The client names a conversation; the server finds the suspended run
itself, filtered by the resource id derived from the verified access token. So
answering another user's approval is not *rejected*, it is unexpressible — there
is no field through which another user's run could be named. This is the same
move `get_traveler_profile` makes with its empty input schema (`CLAUDE.md` hard
rule 4): make the hole unreachable rather than filtered. The `runId` does travel
*outward* in the stream (§6.2); it is an identifier for a run the caller already
owns, and what makes forgery impossible is that nothing ever reads it back.

Because the lookup reads stored run snapshots rather than process memory, **an
approval survives a restart** and can be answered by a different instance. There
is no in-memory fast path to fall back on, so every approval exercises the same
lookup and the recovery behaviour cannot rot.

**Declining is not an error and does not end the conversation.** The model is
told the call was not approved and carries on — usually by acknowledging it and
offering something else. A caller-supplied decline *reason* is not accepted,
because the installed runtime has nowhere to put one: `declineToolCall` takes
only the run and the tool call.

`toolCallId` is optional. Omitted, the most recently suspended call is answered,
which is right when one thing is pending. Sending it closes the window in which a
client shows one call to the user and a different one executes; a value that is
not the pending call answers 404 rather than approving something else.

A `NOT_FOUND` here is not necessarily a mistake: it is also what an already-
answered approval looks like, because a finished run's snapshot is deleted. A
client that is unsure should read §6.8 rather than retrying.

### 6.10 `GET /agent/threads/{id}/pending-selection` — Bearer

Reports the options this conversation is waiting for the traveller to choose
between, if any. The twin of §6.8, and deliberately the same shape.

```jsonc
// 200 OK — PendingSelectionResponseSchema
{
  "pending": {
    "toolCallId": "call_7Rk…",
    "toolName": "search_stays",
    "suspendPayload": {
      "kind": "stay",                      // discriminates; activities may follow
      "options": [                         // the card projection, at most four
        {
          "id": "stay_lisbon_02",
          "name": "Casa do Castelo",
          "kind": "apartment",
          "neighbourhood": "Alfama",
          "pricePerNight": 88,
          "total": 264,
          "currency": "EUR",
          "rating": 4.6,
          "highlights": ["Castle view"],
          "lat": 38.7139,
          "lon": -9.1334,
          "availability": "available",     // or sold_out | minimum_stay | over_budget
          "note": null                     // one sentence when the option is flagged
        }
      ],
      "query": { "destination": "Lisbon", "checkIn": "2026-10-10",
                 "nights": 3, "guests": 2 },
      "prompt": "Choose where to stay in Lisbon."
    },
    "suspendedAt": "2026-08-25T09:12:44.318Z"
  }
}

// 200 OK — nothing is waiting
{ "pending": null }
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

**This route is not a convenience — for a reloaded page it is the only source.**
A suspend puts the options on the wire once, as a `data-tool-call-suspended`
part, and no `data-*` part survives a history read: verified against the live
backend on 2026-08-25, where that part appears in **zero** `mastra_messages`
rows for a conversation that had just streamed it. A suspend also never mutates
the tool part, so **while the run is still waiting** the transcript holds a tool
call at `input-available`, indistinguishable from one still running. A client
that skips this route therefore does not merely lose the cards after a refresh;
it shows a call that never finishes. (Once the selection *is* answered the part
reaches `result` normally, so this is a property of the pending state alone.)

`suspendPayload` is the paused tool's own document and is typed as opaque here on
purpose: its shape belongs to whichever tool suspended, and a client
discriminates on the payload's `kind`. Today `search_stays` is the only tool that
suspends. Everything in it is the **card** projection rather than the full
option — `distanceToCentreKm`, `minimumNights` and the resolved destination are
source-only — because this payload is persisted in the run snapshot and replayed,
so every field in it is paid for more than once.

**`availability` and `note` are not decoration.** The catalogue deliberately
returns an imperfect option when the budget is tight, so a client should render
the flag rather than hide it — and the agent is instructed to say so out loud.
See §6.11 for what happens if the traveller picks one that has since gone.

A conversation has at most one pending selection in practice; when several runs
are somehow suspended, the most recently suspended one is reported. A run waiting
on an *approval* is reported by §6.8 and is `null` here, and the other way round.

### 6.11 `POST /agent/chat/resume` — Bearer

Answers a tool that paused to offer the traveller a choice, and streams the rest
of that turn.

```jsonc
// request
{
  "threadId": "0199c0de-…",                        // required
  "toolCallId": "call_7Rk…",                       // optional, verified when sent
  "resumeData": { "selectedOptionId": "stay_lisbon_02" }   // required
}
```

The response is the same AI SDK UI message stream `POST /agent/chat` produces,
and for the same reason as §6.9: it is the *continuation* of the assistant
message the client is already rendering. It carries no `start` chunk, so a client
appends to that message rather than opening a second bubble. `X-Thread-Id` is
always present — the thread existed before the request, a resumed turn runs no
input processors, so it can neither be refused nor withdrawn.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN` (the thread belongs
to another user), `NOT_FOUND` (no such thread, **or** nothing in it is waiting for
a selection), `RATE_LIMITED`, `MODEL_UNAVAILABLE`.

**There is no `runId` field**, exactly as in §6.9 and for the identical reason:
the client names a conversation and the server finds the run, filtered by the
resource id from the verified access token, so answering another traveller's
selection is unexpressible rather than rejected.

**`resumeData` is validated twice, against two different things**, and the second
check is the one with no framework equivalent:

1. against the paused tool's own `resumeSchema`, looked up by the tool name **from
   the run's snapshot** and never from the request — so a client cannot choose
   which schema its body is judged by;
2. against the option ids the run actually offered, read from that same snapshot.
   An id that is well-formed but was never on the cards is a `VALIDATION_FAILED`,
   not a search the agent has to apologise for.

Both happen *before* the run is resumed, which is what makes them error envelopes
at all: once the stream has begun the status line is already sent, and a failure
after that point can only truncate the response (§6.2's note on mid-stream
failures).

`toolCallId` is optional, with the same trade-off as §6.9: omitted, the most
recently suspended call is answered; sent, it closes the window in which a client
shows one set of options while a different call consumes the answer.

**A chosen option can have gone stale, and that is a designed outcome rather than
an error.** The tool re-checks availability on resume instead of trusting the
payload — a traveller may have taken a while to decide, and the simulated
catalogue has real price and availability dynamics. If the option is no longer
available the turn still succeeds: the tool answers with the reason and the
remaining options, and the agent explains and offers those. The HTTP status is
200 either way, because the request was valid and the turn ran.

A `NOT_FOUND` here is also what an *already answered* selection looks like, since
a finished run's snapshot is deleted — and what a pending **approval** looks like,
since that is not a selection. A client that is unsure should read §6.10 and §6.8
rather than retrying.

---

## 7. Trips — `/api/v1/trips`

| Method | Path | Auth | Rate limit | Purpose |
|---|---|---|---|---|
| `POST` | `/trips` | Bearer | default | Save an itinerary |
| `GET` | `/trips` | Bearer | default | The caller's trips, without their plans |
| `GET` | `/trips/{id}` | Bearer | default | One trip, plan included |
| `PATCH` | `/trips/{id}` | Bearer | default | Rename, or move the status |
| `DELETE` | `/trips/{id}` | Bearer | default | Delete permanently |

"default" means no per-route override: the catch-all throttler in §3.1 applies.

A trip is the durable form of what the agent produces, and it is what makes "the
database, not the transcript, is the source of truth for itineraries" true. The
plan itself is one `jsonb` document governed by a closed, versioned Zod schema —
the same arrangement `travel_profiles.preferences` uses, and for the same reason:
a new field in a plan costs no migration.

**There are two writers, and only one of them can write a plan.** `POST /trips`
is the client-side one. The other is the agent's `save_trip` tool, which is
approval-gated: the model proposes a plan, the stream carries it to the user, and
nothing is stored until they answer §6.9. `PATCH` deliberately cannot touch
`itinerary` — a patch that could rewrite it would be a second door into the same
document that skips that gate.

### 7.1 `POST /trips` — Bearer

```jsonc
// request
{
  "title": "Rim, produženi vikend",   // 1–120 characters, trimmed
  "itinerary": {
    "destination": "Rome",            // required
    "startDate": "2026-09-12",        // ISO date, or null
    "endDate": "2026-09-14",
    "currency": "EUR",                // ISO 4217; lower case is accepted and upper-cased
    "days": [
      {
        "day": 1,                     // 1-based
        "date": "2026-09-12",
        "summary": "Centro storico",
        "items": [
          {
            "title": "Pantheon",      // required
            "startTime": "10:30",     // 24-hour HH:MM, local to the destination
            "place": "Piazza della Rotonda",
            "lat": 41.8986,
            "lon": 12.4769,
            "notes": null,
            "cost": 5                 // in the itinerary's currency, per person
          }
        ]
      }
    ]
  }
}

// 201 Created — the stored trip in full
{
  "id": "0198f2c1-…",
  "title": "Rim, produženi vikend",
  "status": "draft",
  "itinerary": { "schemaVersion": 1, "destination": "Rome", … },
  "createdAt": "2026-08-15T10:00:00.000Z",
  "updatedAt": "2026-08-15T10:00:00.000Z"
}
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `RATE_LIMITED`.

Every field except `destination` and each item's `title` is optional and defaults,
so the smallest legal plan is `{ "destination": "Rome" }`. What comes back is
always the *complete* document: an unset scalar reads as `null` and an unset list
as `[]`, never absent, exactly as the preferences document behaves.

The itinerary schema is **closed**, so an invented field is `VALIDATION_FAILED`
rather than silently dropped — including nested inside a day or an item. It is
also bounded: at most 30 days, at most 12 items in a day.

`status` is **not** accepted here. A new trip is a `draft` and moves through
`PATCH`; letting the creator pick would let the agent mark a plan `completed` on
the way in.

`schemaVersion` is **not** accepted here either, and it comes back in every
response. It is the server's field, exactly as it is on the preferences document
(§5.4), so sending one is `VALIDATION_FAILED` rather than an ignored key — the
schema is closed.

> **This stopped being a matter of consistency on 2026-08-16.** While
> `schemaVersion` was in the request schema it was a `z.literal(1)`, which
> reaches a function-calling API as `enum: [1]` — and Gemini rejects a non-string
> enum member with a 400 on the request itself. Since `save_trip` validates
> against this same schema and tool declarations are sent on *every* turn, the
> agent could not complete any turn at all against the real model from the moment
> that tool shipped. The suite missed it because every spec drives a mock model.
> A schema here is not only a validator; it is a wire format for a third party's
> function-calling API, and that API's accepted subset is narrower than JSON
> Schema. `backend/src/agent/__tests__/tool-schema-portability.spec.ts` is the
> guard, and it fails on the class rather than on this instance.

### 7.2 `GET /trips` — Bearer

```jsonc
// 200 OK
{
  "trips": [
    {
      "id": "0198f2c1-…",
      "title": "Rim, produženi vikend",
      "status": "draft",
      "destination": "Rome",
      "startDate": "2026-09-12",
      "endDate": "2026-09-14",
      "dayCount": 2,
      "createdAt": "2026-08-15T10:00:00.000Z",
      "updatedAt": "2026-08-15T10:00:00.000Z"
    }
  ]
}
```

Errors: `UNAUTHENTICATED`, `RATE_LIMITED`.

Newest first, and **without the itinerary bodies** — a list of twenty trips must
not ship twenty full plans to draw twenty lines of text. `destination`,
`startDate`, `endDate` and `dayCount` are *derived* from each stored document by
the database; there are deliberately no columns holding them, for the reason
migration `0002_drop_home_city` records. All four are nullable except `dayCount`,
because a plan may legitimately not carry them; a plan with no days has `0` days,
not an unknown number.

Unpaginated, bounded at 100. Like `GET /agent/threads`, and unlike
`GET /agent/threads/{id}/messages`, which is the only paginated endpoint in the
API.

### 7.3 `GET /trips/{id}` — Bearer

Answers the same object `POST` returns, itinerary included.

Errors: `VALIDATION_FAILED` (the id is not a UUID), `UNAUTHENTICATED`,
`FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`.

**403 for another user's trip, 404 for one that does not exist** — the same
distinction §6.5 makes for threads, and made the same way on purpose. Trip ids are
UUIDv7, so collapsing the two would buy no secrecy an attacker could not already
assume and would cost every honest client a legible error. The existence of
*someone's* row at a random UUID is not worth protecting; its contents are, and
those never leave.

### 7.4 `PATCH /trips/{id}` — Bearer

```jsonc
// request; both fields optional, at least one required
{
  "title": "Rim, novi naziv",
  "status": "planned"          // draft | planned | completed | archived
}

// 200 OK — the trip in full, itinerary unchanged
```

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

`itinerary` is **not** an accepted field, and sending it is `VALIDATION_FAILED`
rather than an ignored key. The plan inside a trip changes exactly one way: the
agent proposes a new one and the user approves it through §6.9. An empty body is
`VALIDATION_FAILED` for the same reason `PATCH /users/me` rejects one.

### 7.5 `DELETE /trips/{id}` — Bearer

204 with an empty body.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
`RATE_LIMITED`.

Deleting a trip that does not exist answers 404 rather than succeeding silently.
Unlike logout, which is idempotent by design, the caller here named a specific
plan — and a silent 204 would let a client believe it removed one that was never
there.

---

## 8. Bookings — `/api/v1/bookings`

The traveller's record of what the agent reserved. Simulated throughout: a
booking is a row in their own account and reserves nothing with any supplier.

| Method | Path | Auth | Rate limit | Purpose |
|---|---|---|---|---|
| `GET` | `/bookings` | Bearer | default | List the caller's bookings, newest first |
| `GET` | `/bookings/{id}` | Bearer | default | One booking, with the option as it was when reserved |
| `DELETE` | `/bookings/{id}` | Bearer | default | Cancel it — a status change, not a removal |

**There is no `POST`, and the absence is the design.** A booking takes exactly
one path into existence: the agent proposes `create_booking`, the traveller
approves it through `POST /agent/chat/approval`, and only then is a row written.
That is the same decision `POST /trips` exists without a UI for (§7), and it is
what makes the approval gate mean something — a second, ungated door would make
the first one decoration.

### 8.1 The status vocabulary

`held | confirmed | expired | cancelled`, enforced by a PostgreSQL enum rather
than only by a schema at the boundary.

**A hold lapses when somebody reads it, never on a timer.** Nothing sweeps the
table. Every read path first issues one conditional `UPDATE` that expires the
caller's due holds, so the status a response reports is the status the row now
has — the transition is *written back*, not computed on the way out, and two
readers at different moments cannot disagree about whether a hold was live. A
lapsed hold is therefore **reported as `expired`, never omitted**: a booking that
silently vanished would be worse than one that says what became of it.

Consequences a client can rely on: `expiresAt` is non-null only while `held`; a
`confirmed` booking never lapses; and cancelling something already `cancelled` or
`expired` is a 204 that changes nothing, because the outcome asked for already
holds.

### 8.2 `GET /bookings` — Bearer

```jsonc
// 200 OK
{
  "bookings": [
    {
      "id": "01a03a77-…",
      "tripId": null,                 // the trip it is filed against, or null
      "optionId": "stay_lisbon_01",
      "status": "confirmed",
      "checkIn": "2026-10-10",        // a calendar day, never an instant
      "nights": 3,
      "guests": 2,
      "total": 81,                    // integer, major units
      "currency": "EUR",
      "expiresAt": null,
      "createdAt": "2026-08-25T18:24:50.918Z",
      "updatedAt": "2026-08-25T18:24:50.918Z",
      "optionName": "Backpackers Hostel",
      "optionKind": "hostel",
      "optionNeighbourhood": "Baixa",
      "optionDestination": "Lisbon"
    }
  ]
}
```

**`optionDestination` is on the summary and deliberately not on `option` in
§8.3.** It is not a card field: a card is rendered inside a conversation that has
just named the destination, so repeating it there would be noise, and everything
on that projection is paid for twice over (the run snapshot and the transcript).
A booking *list* has no such context — a row reading "Backpackers Hostel, Baixa"
never says Lisbon — so the summary reads it back out of the stored `StayOption`,
which kept it.

A **summary**, not the whole booking: the three `option*` fields are derived from
the stored snapshot in SQL, exactly as a trip summary's destination and dates
are. Twenty bookings should not ship twenty full option documents to draw twenty
rows — and because nothing on this path parses a snapshot, one unreadable
document cannot take the list down with it. They are nullable for the same
reason `TripSummary`'s derived fields are.

Scoped to the token: there is no filter parameter and no way to ask for anyone
else's.

### 8.3 `GET /bookings/{id}` — Bearer

The same fields plus `option`, the place **exactly as it was when reserved** —
read from the snapshot on the row rather than looked up in the catalogue.

That is the point rather than an optimisation. The catalogue is seeded and
reproducible, so it can be re-rolled under a different `SEED` or replaced by a
real provider outright; a booking that stored only an id would become unreadable
the moment it moved. `option` is the **card** projection: the ranking fields the
row keeps — distance to centre, minimum nights, the resolved destination — are of
no further use to a confirmed booking.

Errors: `VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN` (another traveller's),
`NOT_FOUND`, `RATE_LIMITED`, and `INTERNAL_ERROR` if the stored snapshot cannot
be read — the twin of a trip's unreadable itinerary, and a 500 for the same
reason: serving half a record of what somebody reserved is worse than saying it
could not be read.

### 8.4 `DELETE /bookings/{id}` — Bearer

204, and **a status change rather than a removal**. The row stays and reads
`cancelled`, so the traveller keeps a record of what happened instead of having
it quietly rewritten — and that status has no other writer, which is why it was
deliberately absent from the vocabulary until this route existed.

Idempotent, unlike `DELETE /trips/{id}`: cancelling an already-cancelled or
already-expired booking answers 204 and changes nothing. The difference is
deliberate — deleting a trip that is not there means the caller named the wrong
plan, while cancelling a booking that is already cancelled is a request whose
outcome already holds.

---

## 9. Postman workflow

1. `npm run openapi:export` writes `backend/openapi.json`.
2. In Postman: **Import → File → `openapi.json`** to generate a collection.
3. Create an environment with `baseUrl` and `accessToken`.
4. Add a collection-level post-response script on login and refresh that stores
   `accessToken` into the environment, so subsequent requests authenticate
   without manual copying.
5. Re-import after contract changes. Postman creates a new collection version
   rather than merging, so keep manual scripts at the environment or folder level
   where they survive re-import.

Gotchas: server URLs and security schemes must be declared in `DocumentBuilder`
or Postman will not inherit them; cookie-based routes (`refresh`, `logout`) rely
on Postman's cookie jar, which must have cookies enabled for `localhost`.
