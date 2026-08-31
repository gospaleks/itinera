# ADR-0007 — Deploy the frontend and the API under one registrable domain

- **Status:** Accepted
- **Date:** 2026-08-31
- **Affects:** `docs/08-deployment.md`, `docs/01-architecture.md` §7,
  `docs/04-api-contract.md` §1, `backend/src/modules/auth/refresh-cookie.ts`,
  `backend/src/main.ts`, `frontend/.env.example`,
  `.github/workflows/deploy-backend.yml`

## Context

Phase 4 built the frontend against a Vite dev proxy, so every request the
browser makes in development is same-**origin**. Plan 04 stage 0 recorded that
the proxy exists for `X-Thread-Id` rather than for the refresh cookie
(CLAUDE.md §4.8.5), and that deployment was out of scope for that phase but
constrained by it.

The deployment now being built puts the two halves on different services:
the SPA on Vercel, the API on Azure App Service, the database on Neon. That
makes the browser's request to the API cross-origin, and the obvious hosting
choice — the free `*.vercel.app` and `*.azurewebsites.net` hostnames — makes it
**cross-site** as well.

Cross-site is the word that matters. The refresh token is an httpOnly cookie
with `sameSite: 'strict'`
(`backend/src/modules/auth/refresh-cookie.ts:34`), and a *site* is the
registrable domain: `vercel.app` and `azurewebsites.net` are both on the Public
Suffix List, so `itinera.vercel.app` and `itinera-api.azurewebsites.net` are two
distinct sites. A `Strict` cookie is not sent on a cross-site request at all.

The consequence is not a degraded feature. `POST /auth/refresh` would find no
cookie, so:

- the boot-time session restore in `AuthProvider` (§4.8.29) fails on every
  reload, bouncing every signed-in user to `/login`;
- the single-flight reactive refresh (§4.8.14) can never succeed, so every
  session ends silently after `JWT_ACCESS_TTL`, which is 15 minutes;
- `logout` cannot clear a cookie the browser will not send.

Authentication would be broken, and broken in a way that looks like an
application bug rather than a hosting choice.

Three options were available, and the choice between them is not a matter of
taste — each has a different cost, and two of them change code that the thesis
argues about.

## Decision

**Serve both halves from subdomains of one registrable domain the project
already owns: `itinera.gospaleks.rs` for the SPA and `itinera-api.gospaleks.rs` for the
API.**

This makes the browser's request to the API **cross-origin but same-site**. A
`SameSite=Strict` cookie travels on a same-site request whatever the subdomain,
so the cookie attributes are correct exactly as phase 1 wrote them and **no auth
code changes**. CORS still applies, because the *origins* differ — and that half
was already solved: `main.ts` lists `exposedHeaders` (§4.8.21), so
`X-Thread-Id`, `Retry-After` and the rate-limit headers stay readable.

Two consequences are part of the decision rather than of the deployment:

1. **Both DNS records stay unproxied ("DNS only" in Cloudflare).** A proxied
   CNAME resolves to the CDN's addresses, which stops Azure and Vercel from
   validating domain ownership and issuing their own managed certificates. It
   also puts a third party's buffering and its response timeout in front of
   `POST /agent/chat`, which is a long-lived streaming response — the one route
   in this API where a proxy that waits for a complete body is fatal rather than
   slow.
2. **`TRUST_PROXY` becomes real configuration.** App Service terminates TLS and
   forwards, so `req.ip` is the platform's address unless Express is told how
   many hops to trust. That is a new variable rather than a constant precisely
   because the correct value is a property of the topology this ADR fixes.

## Alternatives considered

**Proxy the API through Vercel** (`vercel.json` rewrites `/api/v1/*` to the
Azure host). This restores a single origin, needs no domain and no backend
change, and is the standard answer for an SPA with a separate API. Rejected
because it puts Vercel's edge proxy on the streaming path: `POST /agent/chat` is
an AI SDK UI message stream held open for the length of a model turn, and a
proxy is the component most likely to buffer it, cap it, or both. It would also
route every byte of every conversation through a third service for no
architectural gain, and hide the CORS behaviour the API contract documents —
`exposedHeaders` would stop being exercised, so the first cross-origin client
after that would rediscover §4.8.5 the hard way.

**`SameSite=None; Secure` plus a CSRF defence.** This is what the split-site
hosting would have required. Rejected because it is the one option that makes
the system weaker, and the weakening is not the cookie attribute itself but what
that attribute was silently doing: with `Strict`, no third-party page can cause
a request that carries the refresh token. With `None`, `POST /auth/logout`,
`/auth/logout-all` and `/auth/refresh` all become reachable from any site the
user visits. The response is unreadable cross-origin, so nothing leaks — but two
concurrent forced refreshes trip the reuse detection in
`token.service.ts:275-291`, which revokes the whole family. Any page on the
internet could then sign the user out. Restoring the guarantee means an `Origin`
check on the auth routes, which is a new security control to write, test and
defend, and CLAUDE.md hard rule 8 is explicit that auth is not weakened for
convenience. Buying a subdomain costs nothing and changes no code.

## Consequences

- **The domain is now load-bearing.** Moving either half to a different
  registrable domain breaks authentication, and it breaks it silently — nothing
  errors, sessions simply stop surviving. `frontend/.env.example` and
  `docs/08-deployment.md` §2 both say so at the line where the URL is set.
- **The thesis gains a sentence it can defend**: the deployment topology is
  chosen so that the security posture written in phase 1 survives it, rather
  than the posture being adjusted to fit the hosting that was free.
- **A local `.env` and a deployed one now differ in a way that matters.**
  `TRUST_PROXY=0` locally, `1` on App Service; wrong in either direction it
  breaks rate limiting rather than failing — see the note on the variable in
  `env.schema.ts`.
- **The free hostnames still work for a smoke test.** `*.azurewebsites.net`
  answers, and everything except the refresh cookie behaves normally on it,
  which is worth knowing because it makes the failure look intermittent: sign-in
  succeeds, and the session dies fifteen minutes later.
