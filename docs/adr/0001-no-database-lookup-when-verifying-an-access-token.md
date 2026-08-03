# ADR-0001 — Verify an access token from its signature alone, without a database lookup

- **Status:** Accepted
- **Date:** 2026-08-03
- **Affects:** `docs/01-architecture.md` §4.1–4.2, `docs/03-backend-conventions.md` §5,
  `backend/src/modules/auth/strategies/jwt.strategy.ts`, and every authenticated
  route through the global `JwtAuthGuard`

## Context

Stage 5 of plan 01 introduced `JwtStrategy`, which runs on every request to a
route that is not `@Public()`. It receives a JWT whose signature and expiry
`passport-jwt` has already checked, and must decide what `req.user` becomes.

The forces at play when the decision was made:

- The access token lives 15 minutes (`JWT_ACCESS_TTL`). The refresh token, which
  is stateful, lives 7 days and is checked against a row on every rotation.
- Phase 1 has **no** account deletion, no roles, no ban flag, and no disable
  switch — all four are out of scope in the plan. There is no user state that a
  lookup could observe changing inside a 15-minute window, except a row deleted
  by hand.
- `req.user.id` is the single source of the `userId` that phase 2 copies into the
  Mastra request context. CLAUDE.md hard rule 4 makes that a trust boundary: the
  identity must come from a verified token and never from model output.
- Phase 2 fans one streamed chat turn out into many agent tool calls. Whatever
  the authentication path costs is paid repeatedly, not once per page view.
- `docs/01-architecture.md` §4.2 had already chosen stateless access tokens, but
  recorded the choice as a property of the token rather than as a rule about what
  `validate` may do — which is exactly the gap that lets a later session add "just
  one small lookup" without noticing it reverses the decision.

## Decision

`JwtStrategy.validate` parses the payload with a Zod schema and returns
`{ id: sub, email }`. It performs no query. A signature over a non-expired token
with well-formed claims *is* the authentication.

Revocation of a **session** remains fully stateful and immediate: it operates on
the refresh token, whose hash is a row that `logout`, `logout-all`, reuse
detection, and (from stage 7) a password reset all revoke.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| **Read the user row on every request** and reject a missing one | Honest about deleted accounts and the obvious thing to reach for. It converts a stateless token into a per-request query, which is the property §4.2 chose against, and phase 2 multiplies the cost by the number of tool calls in a turn. In phase 1 it would catch exactly one condition — a row deleted by hand — because deletion is not a feature |
| **A `jti` denylist checked on every request** | Genuinely better: it makes an individual access token revocable within its lifetime, which this decision does not. It also needs a store, an eviction policy, and a write on every revocation, and it re-introduces the shared state that stateless tokens exist to avoid. This is the right answer for a system with account bans or forced sign-out; it is infrastructure with nothing to serve here |
| **Shorten the access TTL to ~2 minutes** | Narrows the window rather than closing it, and pays for it with a refresh round trip roughly every other interaction — including in the middle of a streamed agent response, where the failure is most visible |
| **Cache the user row with a short TTL** | The worst of both: still a lookup on a cache miss, still stale inside the TTL, plus a cache to reason about. It buys back a guarantee this design never claimed |

## Consequences

**What this commits to.** An access token is valid until it expires. Nothing —
not `logout-all`, not a password reset — can shorten that. The revocation
guarantee the API offers is therefore *"no new access token can be minted"*,
bounded by `JWT_ACCESS_TTL`, and not *"no existing access token works"*. That
distinction is now stated in `docs/01-architecture.md` §4.1 and in the Swagger
description of `POST /auth/logout-all`, so it is a documented property rather
than a surprise.

**What bounds the exposure.**

1. 15 minutes, and the session cannot be extended: deleting a user cascades to
   `refresh_tokens`, so the next rotation fails.
2. Referential integrity is the backstop. Every write naming a vanished `userId`
   fails on its foreign key, so a stale identity cannot corrupt data.
3. `GET /users/me` answers 404 `NOT_FOUND` for a deleted subject — the credential
   is valid, the resource is gone — rather than pretending the account exists.

**What becomes easier.** Authentication costs no I/O, so it stays cheap under
the phase-2 fan-out, and `AuthService`/`UsersService` remain callable from an
agent tool with no request in scope.

**Cost of reversing.** Low, and deliberately so. Adding a lookup is a few lines
in one `validate` method; adding a `jti` denylist is a new store plus a write on
each revocation. Nothing in this decision has to be undone first — which is why
it is safe to make now and revisit when phase 2+ introduces a state worth
checking.

**When to revisit.** The first feature that makes a user's authorisation change
mid-session — account deletion, a ban, roles, or a forced sign-out that must take
effect immediately — invalidates the premise of this ADR and earns a successor.

## Thesis relevance

Belongs in the chapter on the authentication architecture, as the concrete
statement of the stateless/stateful split: the access token is stateless and
short, the refresh token is stateful and revocable, and the security property is
carried by the second. The `jti` denylist is the natural *Further Work* item, and
it is where the argument connects to the phase-2 threat model — an agent that can
be steered by untrusted text makes the ability to cut a session short more
valuable than it is in phase 1.
