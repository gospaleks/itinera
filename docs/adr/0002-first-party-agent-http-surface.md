# ADR-0002 — Build the agent HTTP surface as first-party controllers, not `@mastra/nestjs`

- **Status:** Accepted
- **Date:** 2026-08-06
- **Affects:** `CLAUDE.md` hard rules 2 and 3; `docs/01-architecture.md` §9;
  `docs/02-tech-stack.md` §1, §2.2, §5; `docs/03-backend-conventions.md` §8;
  `docs/04-api-contract.md` §6; `docs/plans/02-agent-core.md` stage 1;
  `backend/src/agent/`, `backend/src/app.module.ts`

## Context

Phase 2 mounts the Mastra agent runtime on the existing NestJS API. Mastra
publishes a first-party NestJS adapter, `@mastra/nestjs`, and the plan for
stage 1 was written around it: register `MastraModule` last, under the prefix
`/api/agent`, with our JWT guard in front and `resourceId = userId` injected
into the Mastra request context. `docs/02-tech-stack.md` §1 named that adapter
as one deciding reason for choosing Mastra over a bare AI SDK.

Reading the installed `@mastra/nestjs@0.2.14` — the current release, published
2026-08-06 — rather than the documentation showed the plan could not deliver
what it promised.

**1. `prefix` does not mount anything.** `MastraController` is `@Controller()`
with no path and `@All('*')`. The `prefix` option is consumed by
`getMastraRoutePath()`, which *strips* it before matching Mastra's internal
route table. The controller registers wherever NestJS puts it — for this
application, with `setGlobalPrefix('api')` and URI versioning, at `/api/v1/*`.
Mastra's own documentation states the consequence plainly: *"`MastraModule`
registers a catch-all controller (`@All('*')`). If it's imported before your app
modules, it can intercept unrelated routes and return 404s."*

**2. The adapter silently drops the identity mechanism.** Mastra's guidance for
multi-tenant deployments is explicit: *"Without authorization middleware, an
authenticated user could access other users' threads by guessing IDs or
manipulating the resourceId parameter,"* and *"Always wire
`mapUserToResourceId` (or otherwise set resourceId on the request context)."*
That mechanism exists and works — in `@mastra/server`, inside
`coreAuthMiddleware`:

```js
// node_modules/@mastra/server/dist/helpers-TmTGZi8e.cjs:243-245
if (typeof authConfig.mapUserToResourceId === "function") try {
  const resourceId = authConfig.mapUserToResourceId(user);
  if (resourceId) requestContext.set(require_constants.MASTRA_RESOURCE_ID_KEY, resourceId);
```

`@mastra/nestjs` does not call it. Its `AuthService.authenticate` reimplements a
subset of the flow — `isProtectedPath` → `extractToken` →
`authConfig.authenticateToken` → `authorize` → `setUser(user)`, which writes the
context key `"user"`. Counted across its whole published bundle
(`dist/index.cjs` and `dist/index.js`), `mapUserToResourceId`,
`coreAuthMiddleware` and `MASTRA_RESOURCE_ID_KEY` each occur **zero** times.

So configuring `server: { auth: { mapUserToResourceId } }` exactly as documented
is *silently ineffective* under this adapter: no error, no warning, and the raw
agent and memory routes keep reading `resourceId` from the request body. Any
authenticated user could then read another user's threads — a breach of
`CLAUDE.md` hard rule 4 reached by following the vendor's own instructions.

**3. The exposed surface is much larger than "the agent".** `SERVER_ROUTES`
aggregates roughly thirty route groups. Among them are
`POST /workspaces/:workspaceId/fs/write`, `/fs/delete`, and
`/skills-sh/install` — filesystem and package-installation endpoints intended
for local development with Mastra Studio.

**4. A metadata-key collision, found incidentally.** Mastra's `@Public()` sets
the metadata key `"isPublic"`, the same string as this project's own
`IS_PUBLIC_KEY`. Its `SystemController` routes would therefore have been treated
as public by our global `JwtAuthGuard` — correct by accident, which is not the
same as correct.

## Decision

The agent HTTP surface is first-party NestJS controllers under `/api/v1/agent`.
`@mastra/nestjs` is removed from the dependencies; the Mastra instance is
constructed by `backend/src/agent/mastra.provider.ts` and exposed through the
project's own `MASTRA_INSTANCE` token, and the identity a request runs under is
built by `createAgentRequestContext(user)` from the JWT-verified `RequestUser`
and from nothing else.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| Mount `MastraModule` as the plan specified | Cannot set `MASTRA_RESOURCE_ID_KEY` from the authenticated user at all, so hard rule 4 is unenforceable. Exposes the full route surface, including filesystem writes, to any authenticated user. |
| Mount it and restrict with `customRouteAuthConfig` | That map marks routes as protected or public; it does not remove them, and it is consulted only when Mastra's own auth is enabled. The `resourceId`-from-body problem is untouched. |
| Mount it only when `NODE_ENV=development`, for Studio | Keeps the adapter in the dependency tree and the catch-all in one environment, in exchange for a Studio this deployment never runs. It also splits the request path between environments, so the code exercised in development is not the code exercised in the demo. |
| Keep the package for its DI helpers only | Not possible. `MastraModule.register()` unconditionally returns `controllers: [SystemController, MastraController]`; there is no providers-only mode. The project's own ten-line provider already supplies the instance. |

What the adapter would have been better at, stated for the defence: it ships a
complete HTTP surface — agents, workflows, memory, A2A, MCP transport — for one
`imports` entry, and it would have made the Mastra Studio playground usable
against this backend. Writing the routes by hand costs a controller, a DTO and a
spec per endpoint. That cost is accepted because the routes this project needs
are few and specific, and because each one is now visible to `@nestjs/swagger`
and therefore to `openapi.json` and the generated Postman collection.

## Consequences

- **Easier.** The agent routes are ordinary NestJS routes: the global
  `JwtAuthGuard`, `ThrottlerGuard`, `ZodSerializerInterceptor` and
  `AllExceptionsFilter` apply without special cases; they appear in Swagger; and
  `docs/04-api-contract.md` documents them the same way as every other route.
  Import order in `AppModule` stops being load-bearing.
- **Harder.** Every agent capability now needs an endpoint written for it. Stage
  2's streaming chat must wire `agent.stream()` to the Express response by hand
  rather than inheriting `chatRoute`.
- **Committed to.** `createAgentRequestContext` is the single place identity
  enters the agent runtime. Phase 3's MCP tools read `MASTRA_RESOURCE_ID_KEY`
  out of the context they are handed, so the trust boundary stays one function.
- **Reversing it** costs little while the surface is small: re-adding the
  package and mounting it is one module import. The cost grows with every
  hand-written route, so the decision is cheapest to revisit now.
- `@mastra/core` and its transitive packages stay. Removing the adapter removed
  no capability the application uses.

**Revisit when** a `@mastra/nestjs` release routes its authentication through
`coreAuthMiddleware`, or otherwise sets `MASTRA_RESOURCE_ID_KEY` from the
authenticated user. This is a gap in one adapter, not a judgement about Mastra:
the mechanism is present and correct one package over. The adapter is actively
maintained — 0.2.14 was published the same day as `@mastra/core@1.57.0` — so
this may close. Supersede this ADR rather than editing it.

## Thesis relevance

Chapter on security boundaries. This is a concrete, reproducible finding about
an agent framework's default HTTP surface: the documented multi-tenancy control
is a no-op on one of its own first-party adapters, and following the
documentation faithfully yields a cross-tenant read. It supports the thesis
distinction between *product* boundaries (the scope guardrail, stage 6) and
*security* boundaries (identity, approval), and it is evidence for the argument
that an agent framework's convenience surface and its trust surface should be
evaluated separately.

Sources: [NestJS adapter reference](https://mastra.ai/reference/server/nestjs-adapter),
[NestJS guide](https://mastra.ai/guides/getting-started/nestjs),
[request context](https://mastra.ai/docs/server/request-context), and the
line-level references to the installed packages quoted above.
