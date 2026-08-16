# 06 — Frontend conventions

> The rules the `frontend/` project is written to. Read before writing any
> frontend code, the way `03-backend-conventions.md` is read before backend code.
>
> Status: living document, started at plan 04 stage 0 and finalised at stage 6.
> Sections marked **(stage N)** are placeholders for laws a later stage settles;
> they are listed here so the shape of the document is visible, not to be guessed
> at early. The authority for anything not yet written is
> [`docs/plans/04-frontend.md`](plans/04-frontend.md).

---

## 1. What this project is

A Vite + React 19 + TypeScript single-page application that consumes the
backend's 23 paths / 30 operations. It is a **separate npm project** — there is
no root `package.json`, and `backend/` and `frontend/` share nothing but the
wire contract in [`04-api-contract.md`](04-api-contract.md) and the documents in
`docs/`. Every command in this document runs inside `frontend/`.

It is a SPA in React Router's **data mode**, not framework mode: no SSR, no SSG,
no server routes. Deployment is out of scope for phase 4.

## 2. Tooling baseline

Scaffolded by `npx shadcn@latest init --name frontend --template vite --preset b1Z6BvbGa --pointer`,
which is the pinned command in plan 04 stage 0 and must not be re-run over a
populated tree.

| Concern | Choice | Note |
|---|---|---|
| Build | Vite 8 | `npm run dev` (5173), `npm run build`, `npm run preview` |
| Language | TypeScript 6, `strict` | plus `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly` |
| Styling | Tailwind CSS 4 | via `@tailwindcss/vite`; no `tailwind.config.js` — tokens live in `src/index.css` |
| Components | shadcn/ui, style `base-vega` | primitive base is **Base UI** (`@base-ui/react`), not Radix |
| Icons | HugeIcons | `<HugeiconsIcon icon={SomeIcon} />` from `@hugeicons/react` + `@hugeicons/core-free-icons` |
| Lint | ESLint 10 flat config | `npm run lint` |
| Format | Prettier 3 + `prettier-plugin-tailwindcss` | no semicolons, double quotes, 2-space, 80 columns |

`npm run typecheck`, `npm run lint` and `npm run build` must all pass before a
stage is called done.

### 2.1 The primitive base is Base UI, and it changes component APIs

`components.json` records `"style": "base-vega"`, so every component the shadcn
CLI writes is the **Base UI** generation. Two consequences that produce confusing
errors if forgotten, both from the shadcn skill's `rules/base-vs-radix.md`:

- Custom triggers use the **`render` prop**, not Radix's `asChild`.
- Feedback uses the registry's **`toast`** component (`@shadcn/toast`, which
  wraps `@base-ui/react/toast` and exports `Toaster`, `toast`,
  `useToastManager`). **`sonner` is for Radix and React Aria projects and is not
  installed here** — plan 04's dependency table lists it, and that row is wrong
  for this base. See §7.

Most third-party snippets on the web are Radix-generation. Prefer
`npx shadcn@latest docs <component>` and the installed source over a search result.

### 2.2 `src/components/ui/` is registry-owned

The CLI writes it and rewrites it on update. Do not hand-edit those files;
extend them from outside, or use the skill's `--dry-run` / `--diff` merge
workflow. `eslint.config.js` turns `react-refresh/only-export-components` off
for that directory alone, because every shadcn component exports its `cva`
variants beside the component — the scaffold ships one such lint error out of
the box, and the rule is not ours to satisfy in a generated file.

## 3. Folder law

```
frontend/src/
  app/            # providers.tsx, router.tsx                    (router: stage 2)
  config/         # env.ts, apiRoutes.ts, appRoutes.ts — see §5 and §5.1
  features/
    auth/ chat/ threads/ trips/ profile/
                  # each: components/, hooks/, api/schemas.ts, *Page.tsx
  components/
    ui/           # shadcn/ui — CLI-owned, see §2.2
    forms/        # FormBase.tsx + fields/                        (stage 2)
    common/       # cross-feature shared components
    theme/        # ThemeProvider, ModeToggle
  lib/            # axios.ts, session.ts, authToken.ts, errors.ts,
                  #   apiPath.ts, queryClient.ts, utils.ts
  test/           # smoke tests + setup                           (stage 6)
```

A feature owns its pages, its components, its hooks and its schemas. A component
used by two features moves to `components/common/`; a component used by one
stays in that feature. Nothing in `features/` imports from another feature's
internals.

Two directories in plan 04's tree are deliberately **not** created yet:
`components/ai-elements/` (stage 3 decides whether Vercel AI Elements or the
shadcn chat primitives render the conversation — see §7) and `stores/` (plan 04
D3 rules out a store; the directory arrives only if that decision is reversed).

## 4. Naming law

- **Components are PascalCase files**: `ChatMessage.tsx`, `Brand.tsx`.
- **Routed pages carry the `Page` suffix**: `LoginPage.tsx`, `ChatPage.tsx`
  (plan 04 D1). One rule, no lint carve-out.
- **Hooks are `use`-prefixed camelCase files**: `useCreateTrip.ts`.
- **Plain modules are camelCase**: `authToken.ts`, `queryClient.ts`.
- **Registry-owned files keep the CLI's kebab-case** (`ui/button.tsx`,
  `ui/input-group.tsx`). That is not an exception to the law so much as an
  admission that those filenames are not ours to choose.

## 5. `import.meta.env` has exactly one reader

`src/config/env.ts` is the only module allowed to touch `import.meta.env`,
mirroring the backend's `process.env` boundary (`CLAUDE.md` §4.2.4) for the same
reason: a variable read inline where it is used is a variable nobody can
enumerate.

Every `VITE_`-prefixed value is **public** — Vite inlines it into the shipped
bundle. No secret may ever be added. `.env.example` is committed and must stay in
sync with `src/config/env.ts`; `.env` is git-ignored by the repository root.

`VITE_MAPBOX_TOKEN` is optional and the UI must treat it as such: no token means
the trip screen renders its timeline without a map, not that it fails.

## 5.1 No path literal outside `src/config/`

Neither an API path nor an app route may be written as a literal anywhere else.

- **`src/config/apiRoutes.ts`** holds every API path, grouped by feature.
- **`src/config/appRoutes.ts`** holds every client-side route.

A `"/trips"` or a `<Link to="/login">` written at a call site is a path nobody
can enumerate: when it changes, the compiler is silent and the break surfaces in
whichever screen held the stale copy. One registry gives a rename one edit site,
and it is the same argument the backend makes for not storing a derived value
twice (`03-backend-conventions.md` §6).

**Every `apiRoutes` entry is a function returning a segment array, and that array
is simultaneously the URL and the TanStack Query key.** See §9.1 — the two uses
are not a coincidence, they are what makes prefix invalidation work.

```ts
useQuery({ queryKey: apiRoutes.trips.detail(id) })            // GET /trips/<id>
api.patch(toPath(apiRoutes.trips.detail(id)), body)           // PATCH /trips/<id>
queryClient.invalidateQueries({ queryKey: apiRoutes.trips.all() })
```

## 6. The dev proxy, and why it is not optional

`vite.config.ts` proxies `/api/v1` to `http://localhost:3000`, and `VITE_API_URL`
is the relative `/api/v1` rather than an absolute URL.

**Plan 04 stage 0 gives the wrong reason for this** ("so the refresh cookie is
same-origin"). The refresh cookie is `sameSite: 'strict'`, and a *site* is a
registrable domain — the port is not part of it — so `localhost:5173` and
`localhost:3000` are the same site and the cookie is sent either way. The backend
also already lists `http://localhost:5173` in `CORS_ORIGINS`.

The real reason is **`X-Thread-Id`**. Under CORS a script may read only the seven
safelisted response headers unless the server sends `Access-Control-Expose-Headers`.
Cross-origin, `res.headers.get('X-Thread-Id')` would be `null` — silently, with
no error — and the thread-capture contract (`CLAUDE.md` §4.7.1) breaks in a way
that looks like an application bug. The gap covered `Retry-After`,
`X-Request-Id` and the three `X-RateLimit-*` headers too.

**Stage 1 fixed the backend rather than leaving this to deployment.**
`backend/src/main.ts` now names all six in `exposedHeaders`, verified on the
wire. The proxy stays regardless — same-origin dev traffic is never subject to
CORS at all, so it is one less thing that can differ between development and a
deployed build.

No test covers the CORS configuration: `createTestApp` builds its own
application and never runs `main.ts`, and `rate-limit.e2e-spec.ts` drives
supertest in-process. That is why it is written down here.

## 7. Where plan 04 is already known to be wrong

Recorded here rather than only in the plan, because this is the document a
frontend session reads first. Each row is a place following the plan literally
produces broken or non-idiomatic code.

| Plan 04 says | What is true |
|---|---|
| The error envelope is `{ statusCode, errorCode, message, details? }` | The field is **`code`**, not `errorCode`, and there are three more: `timestamp`, `path`, `requestId?`. A schema written from the plan rejects every error the backend sends. Source of truth is `backend/src/common/exceptions/error-codes.ts:36-45` — **not** `openapi.json`, where every `>= 400` response is description-only with no schema. |
| `queryKey[0]` is the URL and `['/trips/:id']` is a key | Neither works. See §9.1. |
| The refresh interceptor should "redirect to `/login`" | It registers a handler instead; stage 2 redirects. See §9.5. |
| The preferences document has ten fields | Eleven — the plan's list omits **`homeAirport`** (`/^[A-Z]{3}$/`, upper-cased). |
| `sonner` for toasts (dependency table) | The scaffold's base is **Base UI**, and the shadcn rule is that Base UI projects use the registry `toast` component. `sonner` was installed at stage 0 and removed the same day; it is not a dependency. |
| `zod ^4` installs cleanly | `npm install zod` alongside `ai@6` resolves to **3.25.76**, because `@ai-sdk/*` peers accept `^3.25.76 \|\| ^4.1.8` and npm picks the lower satisfying version. `zod@^4` must be requested explicitly; it is now pinned at 4.4.3, matching the backend exactly. |
| `ai` and `@ai-sdk/react` at `latest` | `latest` is `ai@7` / `@ai-sdk/react@4`, which target each other and **not** this backend. The v6 line is behind the `ai-v6` dist-tag. See §8. |
| Vercel AI Elements render the conversation (stages 3–4) | Not yet false, but no longer obviously right: shadcn now ships its own chat primitives (`MessageScroller`, `Message`, `Bubble`, `Marker`, `Attachment`) and the skill's critical rules mandate them for chat UI in a shadcn project. Stage 3 decides and records; stage 0 only notes the conflict. |
| `npx skills add https://github.com/shadcn/ui` | The plan already corrects this to `shadcn-ui/ui`; both the source and the skill name are as installed in [`07-agent-skills.md`](07-agent-skills.md) §3. |

## 8. The AI SDK version pair is a hard rule

The backend runs `ai@6.0.244`. The frontend must stay on the **v6 line**:

| Package | Correct | What `latest` gives you |
|---|---|---|
| `ai` | `^6` (6.0.256) | 7.0.66 |
| `@ai-sdk/react` | `^3` (3.0.259) | 4.0.69 |

`ai` v6 pairs with `@ai-sdk/react` v3; `ai` v7 pairs with `@ai-sdk/react` v4.
Installing either package without an explicit major silently adopts the v7 line,
which type-checks and then disagrees with the server's stream format at runtime.
Both were installed as `ai@6` / `@ai-sdk/react@3` for exactly this reason.

## 9. Data layer

### 9.1 A query key is a path

Keys come from `apiRoutes` as segment arrays and the default query function
turns them back into a URL, so **a query needs no `queryFn`**:

```ts
useQuery({ queryKey: apiRoutes.agent.threadMessages(id, { page: 0 }) })
//  → GET /agent/threads/<id>/messages?page=0
```

`resolveQueryKey` in `src/lib/apiPath.ts` does the conversion: the first segment
is a literal prefix and keeps its slashes; every later string or number is one
path component and is `encodeURIComponent`-ed; a trailing plain object is the
query string; anything else **throws**, pointing at `enabled` — a key holding
`undefined` almost always means "not loaded yet", and failing loudly beats
fetching `/trips/undefined` and caching the result.

**Why segments rather than one joined string.** Plan 04 §145 proposed
`['/trips/:id']`. Two things are wrong with it: `:id` is a literal that matches
nothing, and — the quieter one — React Query matches keys by *array* prefix, so
`['/trips']` is not a prefix of `['/trips/abc']`. Every
`invalidateQueries({ queryKey: ['/trips'] })` would have refreshed the list and
left every detail query stale, silently.

The default query function forwards React Query's `AbortSignal` to axios, and
returns the **raw body, unparsed** — per D5 the client validates only
high-value responses, and that belongs in the feature hook that owns the schema.

### 9.2 The access token lives in memory

`src/lib/authToken.ts` is a module-level holder, per D3, because the axios
interceptor and stage 3's chat transport must read it **synchronously from
non-React code**. Never `localStorage`. Identity survives a reload through
`POST /auth/refresh`, whose own token is an httpOnly cookie the client cannot
read, not through storage.

### 9.3 Single-flight refresh is a correctness requirement

`src/lib/session.ts` owns it, and it is the most dangerous code in the
frontend.

`POST /auth/refresh` **rotates** the refresh cookie, and the backend treats
replaying a spent token as **theft**: it revokes the whole token family
(`backend/src/modules/auth/token.service.ts:275-291`). So if several requests
401 at once and each starts its own refresh, one succeeds and the rest are
replays — and the replays destroy the session the first one just renewed.

Measured, with the guard removed, against the live backend: **4 concurrent 401s
produced 4 refresh calls and 3 of the 4 requests failed with
`INVALID_REFRESH_TOKEN`.** With the guard in place: 1 refresh call, 4 successes.

Two consequences that must not be undone:

- **The in-flight promise lives in `session.ts`, not in the interceptor.** Stage
  3's chat transport must call the *same* `refreshAccessToken` (D7). Two
  single-flight implementations are not single-flight, they are two racers.
- **The refresh call uses its own interceptor-free axios instance.** Plan 04
  suggests flagging the request so the interceptor skips it; a separate client
  makes the recursion structurally impossible instead, and breaks an import
  cycle on the way.

There is **no proactive refresh on a timer**. A second trigger can race the
reactive one, which is the same hazard again; the 30/min refresh limit is
nowhere near binding.

### 9.4 Only one kind of 401 may trigger a refresh

| `code` | Meaning | What happens |
|---|---|---|
| `UNAUTHENTICATED` | access token expired | refresh once, replay the request |
| `INVALID_CREDENTIALS` | wrong password | surfaced to the form; no refresh |
| `INVALID_REFRESH_TOKEN` | session is over | token cleared, expiry handler fires |

Branching on the status alone is a bug, not a simplification:
**`POST /auth/change-password` answers 401 with *either* `UNAUTHENTICATED` or
`INVALID_CREDENTIALS`**, so a status-only interceptor refreshes, retries, gets
the same wrong-password 401, and loops. (`INVALID_TOKEN`, for a bad verify or
reset link, is **400** — not 401.)

### 9.5 The session-expired seam

`setSessionExpiredHandler` in `session.ts`. Plan 04 has the interceptor
"redirect to `/login`"; it cannot — a `window.location` assignment hard-navigates
and discards SPA state. Stage 2's `AuthProvider` registers a handler that clears
the user and lets `ProtectedRoute` do a client-side redirect.

A deliberate logout does **not** go through it: signing out is a navigation, not
an expiry, and firing the handler would show a "your session ended" message for
something the user just asked for.

### 9.6 One error type

`src/lib/errors.ts` exports `ApiError` (a class extending `Error`, so error
boundaries and `instanceof` behave) and `toApiError`, which **never throws** —
it is called from inside `catch`, where throwing would replace the real failure
with a second one. It handles an envelope, the health probe's differently shaped
body, an HTML error page, a network failure, a timeout and an abort.

Client-side conditions get their own codes — `NETWORK`, `TIMEOUT`, `CANCELED`,
`UNKNOWN` — deliberately outside the server's vocabulary, because "the server
failed" and "you are offline" are the two cases a user most needs told apart.

`Register['defaultError']` is augmented to `ApiError`, so `error.code` is typed
in every `useQuery` and `useMutation` with no generic and no cast.

### 9.7 Retry policy

Only a request that got **no response** is retried, at most twice. A 4xx is a
considered answer and will not change; a 429 carries a `Retry-After` the UI
should honour rather than a backoff to guess at; and a 503 `MODEL_UNAVAILABLE`
is a true statement about the model provider's quota — retrying it spends more
of the quota that produced it. `refetchOnWindowFocus` is off for the same
family of reasons.

Never show a 429's `message` to a user: it is the throttler library's internal
string. Branch on `code === "RATE_LIMITED"` and supply our own copy.

## 10. Form law (stage 2)

*To be written by plan 04 stage 2: `FormBase` over react-hook-form's
`Controller` and the shadcn `Field` family, the typed field components, and the
rule that a page never contains an inline `Controller`.*

## 11. Layout law (stage 6)

*The Design blueprint in [`plans/04-frontend.md`](plans/04-frontend.md) is
carried here when the implementation stages have settled it.*

### 11.1 The wordmark has one home

There is no logo asset. `src/components/common/Brand.tsx` renders the text
"Itinera" and is the **only** place allowed to do so — the sidebar header, the
auth screens and anywhere else a mark belongs all render `<Brand />`. Dropping in
a real logo is then an edit to one file. A second inline "Itinera" in the tree is
a convention violation for the same reason a duplicated derived column is
(`03-backend-conventions.md` §6): two copies of one answer eventually disagree.

## 12. Testing

Comprehensive frontend test coverage is **deliberately deferred** — the thesis
contribution is the MCP-based agentic architecture, which the backend's 687 specs
carry. Phase 4 ships a Vitest smoke suite only (stage 6), and this document
records that as a decision rather than an omission.
