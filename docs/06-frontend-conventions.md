# 06 — Frontend conventions

> The rules the `frontend/` project is written to. Read before writing any
> frontend code, the way `03-backend-conventions.md` is read before backend code.
>
> Status: **finalised at plan 04 stage 6 (2026-08-20)**, having been written a
> section at a time from stage 0 onwards. Every law here is now settled by code
> that exists; where a section names the stage that settled it, that is
> provenance, not a caveat.
>
> Subsection numbers are allocation order, not reading order — several were added
> after their neighbours. They are cited from source comments in `frontend/src`
> and from `CLAUDE.md`, so **a number is a stable identifier and must not be
> reassigned**; stage 6 restored the *ordering* by moving two blocks and
> renumbering nothing.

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
stage is called done, and `npm run format:check` must be clean — which a
pre-commit hook in `.githooks/` now enforces over staged files in **both**
projects (`CLAUDE.md` §7).

**`endOfLine` must be `"auto"`, and getting this wrong makes the check useless.**
`core.autocrlf` is `true` here, so git checks files out with CRLF and stores
them with LF. Prettier's default `endOfLine: "lf"` therefore calls **every**
file unformatted and "fixes" each one by converting it back to LF — a change git
normalises straight back to nothing. The symptom is a `format:check` that fails
on 43 untouched files while `git diff` reports no difference at all, and a hook
that refuses every commit for a reason no diff can show. Both `.prettierrc`
files set `"auto"`. The stronger alternative is a `.gitattributes` with
`* text=auto eol=lf`, which would let `"lf"` be correct — it renormalises the
whole tree, which is why it was not taken for a one-developer repository.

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

### 2.2 `src/components/ui/` and `src/hooks/` are registry-owned

The CLI writes them and rewrites them on update. Do not hand-edit those files;
extend them from outside, or use the skill's `--dry-run` / `--diff` merge
workflow.

**`src/hooks/` is easy to miss**, because nothing in the name says shadcn:
`npx shadcn add sidebar` writes `src/hooks/use-mobile.ts` as a transitive
dependency. It counts as registry-owned for the same reason.

`eslint.config.js` carries one narrow, per-directory rule override for each:

| Directory | Rule off | Why it is not ours to fix in the file |
|---|---|---|
| `src/components/ui/**` | `react-refresh/only-export-components` | Every shadcn component exports its `cva` variants beside the component. The scaffold ships one such error out of the box. |
| `src/hooks/**` | `react-hooks/set-state-in-effect` | `use-mobile.ts` sets state synchronously in an effect to take its first measurement. The rule is right in general — `useSyncExternalStore` is the correct shape for a `matchMedia` subscription — but a fix here disappears on the next `add`. |

**One genuine local edit exists, and it is labelled in the file itself.**
A generated component that does not compile cannot simply be left alone, so the
fix goes in with a `LOCAL EDIT` comment naming what would lose it:

- `ui/spinner.tsx` — the registry types it `React.ComponentProps<"svg">`, which
  is right for the lucide variant and wrong for the hugeicons one. SVG's
  `strokeWidth` is `string | number` and `HugeiconsIcon`'s is `number`, so the
  trailing `{...props}` spread widens the explicit `strokeWidth={2}` back and
  **fails `tsc`**. Typed as the component's own props instead.
- `ui/toast.tsx` — the stack is anchored **top**-right; the registry ships it
  bottom-right. This one is not one class, which is why each line is marked
  `LOCAL EDIT (top-anchored)`: the anchor is the viewport's edge, the root's
  `top-0`/`origin-top`, the **sign** of the collapsed and expanded transforms,
  the direction the enter and exit animations travel, and the swipe direction
  (Base UI defaults to `['down', 'right']`, natural only for a bottom stack).
  Flip them together — each class looks correct on its own while the stack grows
  off-screen. The reason is layout: stage 3 pins the composer to the bottom of
  the chat column, and a toast over the input the user is typing into is a toast
  in the wrong place.

Before re-adding a component with `--overwrite`, check for those markers.

## 3. Folder law

```
frontend/src/
  app/            # providers.tsx, router.tsx
  config/         # env.ts, apiRoutes.ts, appRoutes.ts — see §5 and §5.1
  features/
    auth/ chat/ threads/ trips/ profile/
                  # each: components/, hooks/, api/schemas.ts, *Page.tsx
                  # chat/ also has transport/ — the AI SDK seam, which is
                  #   neither a component nor a hook (added in stage 3)
  components/
    ui/           # shadcn/ui — CLI-owned, see §2.2
    forms/        # FormBase.tsx + fields/ + serverErrors.ts — see §10
    common/       # cross-feature shared components (AppShell, Brand, …)
    theme/        # ThemeProvider, ModeToggle
  hooks/          # ALSO CLI-owned — see §2.2
  lib/            # axios.ts, session.ts, authToken.ts, errors.ts,
                  #   apiPath.ts, queryClient.ts, utils.ts
  assets/         # brand artwork — imported, hashed and bundled by Vite,
                  #   unlike public/ which is copied verbatim. See §11.1
  test/           # the smoke suite, its setup and its HTTP stub — see §12
```

`public/` holds only what a browser asks for by a fixed URL: the favicon set,
`apple-touch-icon.png` and `site.webmanifest`. Anything a component imports goes
in `src/assets/`, where a missing file is a build error rather than a 404.

A feature owns its pages, its components, its hooks and its schemas. A component
used by two features moves to `components/common/`; a component used by one
stays in that feature.

**A feature's public surface is its `api/schemas.ts` and its read-only query
hooks. Everything else is internal.** Another feature may import those two and
must import nothing else — not a component, not a mutation, never a page. The
rule earns its keep the first time two features need the same *document* rather
than the same widget: stage 4's `ApprovalCard` shows a proposed preference
change against the one in force, so it reads `usePreferences` from `profile/`,
which owns that document. Moving the query to `common/` instead would leave the
feature that owns the concept unable to say what its own shape is, and copying
the schema would give two features two ideas of one document. **Stage 5 took the
same allowance twice**: `trips/api/schemas.ts` plus `useTrips`/`useTrip` are
that feature's public surface, and `profile/` imports `NewPasswordSchema` and
`DisplayNameSchema` from `auth/api/schemas.ts` rather than restating "12 to 128"
and "2 to 64" — the change-password and display-name rules are auth's, and two
copies of a bound is how they drift apart.

The converse also held: **`useChangePassword` lives in `profile/`, not `auth/`,
even though it posts to `/auth/change-password`.** A mutation belongs to the
feature whose page fires it, because it carries that page's toasts and its
recovery; the route it happens to call is not the ownership question.

Mutations stay private because they carry the owning feature's cache
invalidation and its toasts (§9.8) — a second feature firing them writes another
feature's side effects.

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

## 5. A `VITE_` variable has exactly one reader

`src/config/env.ts` is the only module allowed to read a `VITE_` variable,
mirroring the backend's `process.env` boundary (`CLAUDE.md` §4.2.4) for the same
reason: a variable read inline where it is used is a variable nobody can
enumerate.

**Enforced by `src/test/envBoundary.test.ts`** since stage 6 — a
comment-stripping static scan, the twin of the backend's
`process-env-boundary.spec.ts`, because the risk is a *new* file and no
behavioural test can see one.

**The build-mode constants are exempt, and that is not a loophole.**
`import.meta.env.DEV`, `PROD` and `MODE` are not configuration; they are values
Vite **substitutes as literals at the import site**, and that substitution is the
whole point. `ChatSession.tsx` guards its scripted-transport branch with
`import.meta.env.DEV`, which becomes a literal `false` in a production build, so
Rollup drops the branch and tree-shakes `scriptedTransport.ts` and its fixtures
out of the bundle entirely. Re-exported as a module constant from `env.ts`, that
elimination would stop being a substituted literal and start depending on
cross-module constant propagation — a weaker guarantee, traded for a rule that
was never about build mode. The spec scans for `VITE_` for exactly this reason,
and separately pins the list of files reading `DEV`/`PROD`/`MODE` so the
exemption stays a decision rather than a habit.

Every `VITE_`-prefixed value is **public** — Vite inlines it into the shipped
bundle. No secret may ever be added. `.env.example` is committed and must stay in
sync with `src/config/env.ts`; `.env` is git-ignored by the repository root.

`VITE_MAPBOX_TOKEN` is optional and the UI must treat it as such: no token means
the trip screen renders its timeline without a map, not that it fails.
`TripDetailPage` decides that — with no token it never mounts `TripMap` at all
and the page is a single column.

**There is a second degradation, and it is not the same one.** A token may be
present while the plan has nothing to place: `lat` and `lon` are nullable and
*independently* so, and the agent may have been running without the Mapbox MCP
server configured. `TripMap` answers that with a small `Empty` rather than an
initialised map showing an ocean, and it skips any item carrying only one of the
pair — a marker at longitude zero because latitude was missing is worse than no
marker.

## 5.1 No path literal outside `src/config/`

Neither an API path nor an app route may be written as a literal anywhere else.

- **`src/config/apiRoutes.ts`** holds every API path, grouped by feature.
- **`src/config/appRoutes.ts`** holds every client-side route.

A `"/trips"` or a `<Link to="/login">` written at a call site is a path nobody
can enumerate: when it changes, the compiler is silent and the break surfaces in
whichever screen held the stale copy. One registry gives a rename one edit site,
and it is the same argument the backend makes for not storing a derived value
twice (`03-backend-conventions.md` §6).

**Enforced by `src/test/pathLiteralBoundary.test.ts`** since stage 6. Its pattern
is *derived* from both registries rather than restated — the API segments are
`Object.keys(apiRoutes)`, which are the first path component of every entry, and
the app segments are `appRoutes`' string values — so a route registered tomorrow
is covered with no edit to the spec. Comments are stripped first, which is
load-bearing: several files in this project discuss these paths, and every one of
them would otherwise be a false positive.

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

## 7. Where plan 04 is wrong

Recorded here rather than only in the plan, because this is the document a
frontend session reads first. Each row is a place following the plan literally
produces broken or non-idiomatic code. The plan is complete and is now the record
of *why*; where it and this document disagree, **this one is right**.

| Plan 04 says | What is true |
|---|---|
| The error envelope is `{ statusCode, errorCode, message, details? }` | The field is **`code`**, not `errorCode`, and there are three more: `timestamp`, `path`, `requestId?`. A schema written from the plan rejects every error the backend sends. Source of truth is `backend/src/common/exceptions/error-codes.ts:36-45` — **not** `openapi.json`, where every `>= 400` response is description-only with no schema. |
| `queryKey[0]` is the URL and `['/trips/:id']` is a key | Neither works. See §9.1. |
| The refresh interceptor should "redirect to `/login`" | It registers a handler instead; stage 2 redirects. See §9.5. |
| The preferences document has ten fields | Eleven — the plan's list omits **`homeAirport`** (`/^[A-Z]{3}$/`, upper-cased). |
| `sonner` for toasts (dependency table) | The scaffold's base is **Base UI**, and the shadcn rule is that Base UI projects use the registry `toast` component. `sonner` was installed at stage 0 and removed the same day; it is not a dependency. |
| `zod ^4` installs cleanly | `npm install zod` alongside `ai@6` resolves to **3.25.76**, because `@ai-sdk/*` peers accept `^3.25.76 \|\| ^4.1.8` and npm picks the lower satisfying version. `zod@^4` must be requested explicitly; it is now pinned at 4.4.3, matching the backend exactly. |
| `ai` and `@ai-sdk/react` at `latest` | `latest` is `ai@7` / `@ai-sdk/react@4`, which target each other and **not** this backend. The v6 line is behind the `ai-v6` dist-tag. See §8. |
| Vercel AI Elements render the conversation (stages 3–4) | **Settled at stage 3: they do not.** The conversation is shadcn's own `MessageScroller` / `Message` / `Bubble` / `Marker`, which cost **one** first-party npm package against AI Elements' nine third-party ones — and `Response`, the streaming-markdown component the plan names, has since been **removed** from AI Elements. Full comparison in [`02-tech-stack.md`](02-tech-stack.md) §7.2.1; the chat law is §14 below. |
| `Response` (AI Elements) renders streaming markdown | It no longer exists. Markdown is `react-markdown` + `remark-gfm` + `remend`, styled by shadcn `typeset` — §14.3. |
| `npx skills add https://github.com/shadcn/ui` | The plan already corrects this to `shadcn-ui/ui`; both the source and the skill name are as installed in [`07-agent-skills.md`](07-agent-skills.md) §3. |
| **[verify at install]** that the scaffold's shadcn primitives match the ported D8 components | They match **exactly** — checked against the live `base-vega` registry sources before writing any code. `Field` takes `orientation`, `FieldError` takes `errors?: Array<{message?: string} \| undefined>`, `InputGroupButton` has a real `icon-xs` size, Base UI `Select.Value` takes `placeholder` and a `ReactNode \| ((value) => ReactNode)` child, `Checkbox` takes `onCheckedChange`. The port needed **no structural change** — only the Lucide→HugeIcons swap and one a11y fix. |
| The app has both a `/profile` and a `/settings` route | One page. The plan's own Design blueprint describes a *single* centred column holding "profile, travel preferences, security (change password)", so `/settings` had nothing of its own to show and put two sidebar entries on one destination. `settings` was removed from `appRoutes.ts` at stage 2. |
| `sonner` toasts are dismissed with `toast()` | Unrelated to sonner: in the Base UI generation `<Toaster>` **wraps its children** rather than sitting beside them — it *is* the provider. Rendering it as a sibling compiles and then silently drops every `toast.add()`. |
| The approval card is built from AI Elements' `Confirmation` family (stage 4) | Nothing to install — AI Elements is not used at all (row above). `ApprovalCard` is an `Alert` with two `Button`s, and §13.5's "a confirmation is always a `ConfirmationDialog`" is explicitly carved out for it. |
| The card is driven by `data-tool-call-approval.args` | It is driven by the **tool part**, which carries the same args as `input`, exists first, and — unlike any `data-*` part — survives a reload. The data part renders `null`. §14.2.3. |
| If merge-in-place is unreliable, fall back to `readUIMessageStream` + `setMessages` | Not needed, and the fallback would cost status, abort and error handling. Verified on the wire: the continuation carries **no `start` chunk** and no message id, which is exactly what makes the SDK append it to the assistant message already on screen. |
| Approve/decline files live in `features/chat/approval/**` | They do not exist. The card is `components/ApprovalCard.tsx`, the query and its patch are `hooks/usePendingApproval.ts`, and the routing is the existing `transport/chatTransport.ts` — a fourth sibling directory for one card buys nothing (§3). |
| `POST /agent/chat/approval` `{ threadId, approved, toolCallId? }` — send `toolCallId` optionally | Send it **always**. Omitted, the server answers "the most recently suspended call", which is right almost always and wrong exactly when it matters; naming the call makes a stale card answer 404 instead of approving something the user never saw. |
| Trip detail reuses "Stage 4's `TripPreview` renderer" (stage 5) | There is no `TripPreview`, and the component that exists must **not** be reused. `ProposedTrip` reads an approval's unvalidated `args` defensively on purpose; trip detail reads a Zod-parsed document and may index it. One component serving both drags the lenient reader onto the validated path. `features/trips/components/Itinerary.tsx` is the second renderer, and the duplication is the decision. |
| "`CheckboxField` where a boolean fits" in the preferences form | **No preference field is a boolean.** `mornings` is `early \| late` — a `SelectField`. `CheckboxField` found no consumer in stage 5. |
| One multi-select field is the phase's single anticipated field addition | It is **two**, for two genuinely different kinds of value. `interests` and `dietary` pick from closed vocabularies (`ToggleGroupField`); `avoid` is free text with no vocabulary at all, and Base UI's Combobox documents that it "does not allow free-form text input", pointing at Autocomplete — which the shadcn registry does not carry (`npx shadcn search @shadcn -q autocomplete` → 0 items). Hence `TagsField`. §10.1. |
| `POST /trips` gets a client writer and the trips empty state offers a manual create | Built at stage 5 as **neither**, by decision. The approval-gated `save_trip` is the only way a plan comes into existence, which is the durable-state story the screen exists to show; a manual creator would also need a nested editor for a document `PATCH` deliberately cannot touch. The endpoint stays exercised by the backend suite. |
| `PATCH /users/me` takes the profile | It takes **`displayName` and `avatarUrl` only**, and it is the one request DTO in the API that is a plain `z.object` rather than a `strictObject` — an unknown key is silently **stripped**, not rejected (verified on the wire). Email, `emailVerified` and `lastLoginAt` are the system's. |
| Deleting handles "204/403/404" as three outcomes of one call | They are three *different* calls. A `DELETE` of a trip that does not exist is a **404**, not a silent success — unlike logout, which is idempotent by design. An empty `PATCH` body is a 400 on both `/trips/{id}` and `/users/me/preferences`, so a form must disable submit rather than send `{}`. |
| `vitest` + `@testing-library/react` are the test dependencies (stage 6) | Those two cannot run a test. `jsdom` is mandatory — Vitest's default environment is `node`, with no `document` — and `@testing-library/jest-dom` supplies the matchers. Four dev dependencies, and the resolved majors differ from every `^` range the plan guessed. [`02-tech-stack.md`](02-tech-stack.md) §7.2.3. |
| The smoke suite is four specs: `App`, the token holder, `defaultQueryFn`, one D8 form | Six. `defaultQueryFn` is module-private in `queryClient.ts`, so the URL-building claim is asserted on **`resolveQueryKey`**, which is its exported half; and two mechanical boundary specs were added for §5 and §5.1, which had been prose-only since stage 1. |
| The mark is deliverable as SVG with `currentColor` (stage 6 spec) | The delivered artwork is **PNG**, so there is no SVG favicon and no `currentColor` seam in the mark. The lockup gets its theme-flip from the *wordmark*, which is type. §11.1. |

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

The one thing that *is* stored is a boolean — whether this browser last had a
session (`src/lib/sessionHint.ts`) — and it is not a credential: it decides
which screen the boot shows, never whether a request is authorised. §9.10.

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

**The hourly limits are reachable by ordinary development, not just by abuse**,
and they are per IP: register **5/hour**, `forgot-password` **3/hour per
address**, `resend-verification` **3/hour**, `logout-all` **10/hour**. Clicking
through the auth flows a few times exhausts them, and the answer is a 429 in ~2 ms
— which looks like "the button did nothing" rather than like a limit. Every
mutation that can hit one therefore says so in its own words. Restarting the
backend clears the counters; the storage is in-process.

### 9.8 A mutation that unmounts its caller must not use `mutate()` callbacks

React Query runs the callbacks passed to `mutate(vars, { onSuccess, onError,
onSettled })` **only while the observer still has listeners** — literally
`if (this.#mutateOptions && this.hasListeners())` in
`@tanstack/query-core/build/modern/mutationObserver.js:77`. If the mutation
unmounts the component that called it, those callbacks are **silently skipped**.

Three of this application's mutations do exactly that, because setting or
clearing the token flips `AuthProvider`, which makes a route guard redirect in
the same pass:

| Mutation | What unmounts the caller |
|---|---|
| `useLogin` | token set → `GuestRoute` redirects → `LoginPage` goes |
| `useRegister` | same |
| `useLogout`, `useLogoutAll` | token cleared → `ProtectedRoute` redirects → the sidebar goes |

**This was a real bug, not a theoretical one.** `logout-all` put its confirmation
toast and its `navigate()` in a `mutate()` callback: the user was signed out and
**no toast ever appeared**. It looked like a toast problem. It was not — the
sign-out came from `ProtectedRoute`, and the callback that looked responsible had
never run. The same shape silently broke "return to where you came from" after
signing in: `LoginPage`'s `navigate(from)` never ran, so every sign-in landed on
`/chat`.

Two rules follow:

- **An outcome the user must see goes in the hook's own `onSuccess`/`onError`.**
  Those belong to the mutation, not to whoever rendered it, and always run. That
  is why the "Signed out everywhere" toast lives in `useLogoutAll`.
- **A redirect caused by an auth-state change belongs to the guard**, not to a
  page callback. `GuestRoute` owns where a signed-in user goes, including
  `state.from`; `ProtectedRoute` owns where a signed-out one goes. A `navigate()`
  in the page is dead code that reads as the cause of a redirect it does not
  perform.

A `mutate()` callback is still the right place for anything scoped to a caller
that **stays mounted** — `form.setError` on a validation failure, for instance,
which is why the auth forms keep their `onError` there.

### 9.9 One endpoint is slow by backend design

`POST /auth/resend-verification` **awaits the SMTP send** — `resendVerification`
awaits `dispatchVerificationEmail`, deliberately, so that its 204 means the
attempt finished (`backend/src/modules/auth/auth.service.ts`). Against Mailpit
that is ~75 ms; against a real mail host it will be seconds, and the button must
stay disabled with a spinner for as long as it takes.

`register` and `forgot-password` dispatch the same mail **unawaited**, so they
are fast and always will be. Do not "fix" the slow one in the client: the
difference is a deliberate backend decision about what the status code means.

### 9.10 The API sleeps, so the boot does not wait for it unless it must

Since 2026-12-06 the API scales to zero (ADR-0009): the first request after
~5 idle minutes waits **~25 s** for a replica to start. At boot that request is
the refresh, and it goes to every visitor, because the cookie is unreadable
from here — so an unconditional boot gate kept a first-time visitor, the
person a portfolio link brings, on a spinner for half a minute before a
sign-in form.

The rule: **the boot gate holds only for a browser with a session hint.**
`AuthProvider` reads `hasSessionHint()` once, at mount.

| Hint | What renders | While the refresh is open |
|---|---|---|
| present | `ServerWakeScreen` — the old spinner, which after `WAKE_AFTER_MS` (2 s) becomes the mark, a sentence saying why, and a pace bar; after `SLOW_AFTER_MS` (60 s) it says it is taking too long | nothing else renders, exactly as before (§4.8.30) |
| absent | the routes, at once — a signed-out visitor lands on sign-in | `awaitingServer` is true, and `AuthLayout` shows `ServerWakeNotice` after the same 2 s |

The hint is rewritten from the token: on every change (sign-in, sign-out,
expiry) and once when the boot refresh settles, because a failed refresh from
no token to no token is not a change and fires no listener. Unreadable storage
reads as "present" — the gated boot is correct for everyone, merely slower.

Three things that are easy to undo by accident:

- **A refresh speaks only for the session it started from** (`session.ts`).
  With sign-in usable behind an open refresh, the refresh can answer *after*
  the visitor signed in — a 401 for a cookie that never existed — and applying
  it would sign them straight back out with a "session ended" toast. So a
  failure ends the session only if the token is still the one it started
  with, and a late success does not overwrite a token that changed. Two specs
  in `session.test.ts`, proven to fail without the guard. Verified in a
  browser through a proxy that holds every request for 25 s: sign-in landed at
  14 s, the refresh failed at 102 s, and the session stayed.
- **The pace bar is not progress.** Nothing reports how far a container start
  has got. It eases towards 92 % over 30 s and never finishes; the page
  replaces it. It is `motion-safe` only, because the sentence says everything
  it does.
- **Both wait components are mounted for exactly one wait**, the
  `ActivityIndicator` pattern (§14.2.1): `useWakeStage` keeps two timers in
  one effect with no reset branch, and nothing is drawn for the first 2 s, so
  a warm API (~0.16 s) never flashes either.

## 10. Form law

Every form in the application is **a Zod schema, a `useForm`, and a list of D8
field components**. Nothing else. A page containing an inline `Controller`, a
hand-rolled `<label>`, or ad-hoc error text is a convention violation, not a
shortcut — the whole point of the layer is that accessibility and invalid-state
wiring are decided in one file rather than per screen.

```tsx
const form = useForm<Input, unknown, Values>({ resolver: zodResolver(Schema) })

<form onSubmit={form.handleSubmit(onSubmit)} noValidate>
  <FieldGroup>
    <InputField control={form.control} name="email" label="Email" type="email" />
    <PasswordInputField control={form.control} name="password" label="Password" />
    <Button type="submit" disabled={mutation.isPending}>Sign in</Button>
  </FieldGroup>
</form>
```

### 10.1 The pieces

- **`FormBase`** (named export, `src/components/forms/FormBase.tsx`) wraps RHF's
  `Controller` and renders the shadcn `Field` family. It injects `id` and
  `aria-invalid` into the control through a render prop, sets `data-invalid` on
  the `Field`, and supports `horizontal` / `controlFirst` for controls that
  precede their label.
- **Field components** (default exports, `forms/fields/`) are thin typed
  wrappers: `InputField`, `PasswordInputField`, `SelectField`, `CheckboxField`,
  and — added at stage 5 — `ToggleGroupField` and `TagsField`. A new kind is
  added **by the same pattern** — never by dropping a `Controller` into a page.
  - There are **two shapes**, and which one a new field takes is decided by
    whether it needs its own value generic. `InputField` and
    `PasswordInputField` are `FormControlFunc<ExtraProps>`; `SelectField`,
    `CheckboxField`, `ToggleGroupField` and `TagsField` are generic functions
    over `FormControlProps<…> & ExtraProps`.
  - **A list-valued field always produces an array, and the field is where that
    is decided.** Empty means `[]`, never `null` — the preferences document
    clears a list with `[]` and answers 400 to a `null`, while it clears a
    *scalar* with `null`. Leaving the rule to each caller is how one of them
    eventually gets it backwards.
  - `ToggleGroupField` is for a **closed vocabulary** small enough to show at
    once (the shadcn forms rule: option sets of 2–7 use `ToggleGroup`; the two
    consumers are 8 and 7). `TagsField` is for free text with **no** vocabulary,
    and it exists because Base UI's Combobox refuses free-form input by design
    and the registry ships no Autocomplete — see §7.
- **`FieldGroup`** from `@/components/ui/field` wraps the field list. Never a
  `div` with `space-y-*`; that is a shadcn rule and it is also what gives the
  group its container query.
- **`applyServerErrors`** (`forms/serverErrors.ts`) is where a server's
  per-field message lands. It takes an explicit allowlist of field names and
  **returns a boolean**, because a `details` entry naming a field this form does
  not render must not be silently swallowed — the caller falls back to a
  form-level `root` error.

### 10.2 Three generics on `useForm`, always

`zodResolver` returns `Resolver<z4.input<T>, Context, z4.output<T>>`, and this
project's schemas transform (`EmailSchema` trims and lower-cases), so a form's
input type is genuinely not its output type. The spelling is
`useForm<z.input<S>, unknown, z.output<S>>`. With one generic, `handleSubmit`'s
callback receives the *raw* type and the mismatch only surfaces wherever the
value is eventually used.

### 10.3 The client mirrors the server's bounds, including its order

Form schemas repeat the backend's field bounds so the client rejects what the
server would. Where they disagree the client is wrong.

One trap is inherited verbatim: **`z.email().trim()` rejects `"  a@b.com  "`**,
because Zod 4 runs a format check before transforms appended after it. The
working spelling is `z.string().trim().toLowerCase().pipe(z.email())`. The
backend hit this first and documented it; repeating it here would show up as a
validation error on an address the server would have accepted.

A password being *set* is held to the 12–128 rule. A password being *presented*
(login, and stage 5's `currentPassword`) is not — the policy may have tightened
since the account was created, and rejecting it client-side would lock out
exactly the person who needs to sign in and change it. The backend makes the
same distinction for the same reason (`04-api-contract.md` §3.11).

## 11. Layout law

Plan 04's Design blueprint, carried here by the stages that settled it — stage 2
the two frames, stage 5 the trip and profile screens, stage 6 the mark. The
blueprint remains the record of what was *intended*; this section is what was
built, and where the two differ this one is right.

### 11.0 Two frames, and what renders its own header

**`AuthLayout`** (`features/auth/components/`) frames all five signed-out
screens: a brand panel on the left and the form on the right, the panel
`hidden lg:flex` so a phone gets the centred column with no second layout to
maintain. Every auth screen renders into it; none draws its own page chrome.

**`AppShell`** (`components/common/`) frames everything behind a session:
`SidebarProvider` → `AppSidebar` → `SidebarInset`, with the verify-email banner
above the outlet. Below the sidebar's breakpoint the registry component swaps
itself for a sheet, so again there is one layout rather than two.

**The page renders its own header, through `PageHeader`** — exported from
`AppShell.tsx` and carrying the `SidebarTrigger`, which must be on every page
because it is the only way back to the navigation once the sidebar is off-canvas
on mobile. Deliberately not a route-to-title map: a chat's title is the thread's,
and it changes while the user is looking at it.

The sidebar's four zones are fixed by the blueprint — brand, **New chat** plus
nav, the scrolling thread list, the user menu in the footer. The thread-list zone
exists from stage 2 as a labelled placeholder rather than being added later, so
the sidebar's proportions are settled once.

### 11.0.1 The sidebar collapses to a rail, and what survives is a decision

`collapsible="icon"`, so collapsing leaves a 48 px rail rather than removing the
sidebar. Four things survive, and they are the four the product needs at any
width: **the mark**, **New chat**, **the three nav destinations**, and **the
avatar**.

**The conversation list is deliberately not among them.** It is *content*, not
navigation — a thread is identified by its title, and 48 px cannot carry one.
Substituting icons for conversations would give every conversation the same
glyph, which is worse than an honest absence. The whole `SidebarGroup` carries
`group-data-[collapsible=icon]:hidden`, not the list inside it, so the label,
the padding and the scroll container go with it and the rail has no empty box
where the conversations were.

Three rules fall out of it, and each has a failure mode that is invisible on
screen:

- **Collapse in CSS, never from `useSidebar().state`.** Below the breakpoint the
  registry swaps the whole component for a `Sheet`, and none of the
  `group-data-[collapsible=icon]` rules match there. `state` is a **desktop**
  fact that stays `"collapsed"` while the mobile sheet is open at full width, so
  a state-driven collapse renders a mark-only brand inside a 288 px drawer. The
  one thing CSS cannot express is a tooltip's `hidden`, which is why
  `AppSidebar` reads `state` for that and nothing else.
- **A label that is the control's accessible name collapses with `sr-only`, not
  `hidden`.** `display: none` removes it from the accessibility tree too, and a
  rail of unnamed buttons is a worse outcome than a rail of unlabelled ones. The
  brand wordmark, the **New chat** label and the user menu's identity block all
  use `sr-only`; the chevron (already `aria-hidden`) and the duplicated
  "Unverified" badge use `hidden`, because losing those loses nothing.
- **Everything in the rail names itself on hover.** An icon with no label is a
  guess (§13.6). `SidebarMenuButton` takes a `tooltip` and shows it only when
  collapsed and not on mobile — `hidden={state !== "collapsed" || isMobile}`.
  **New chat** is a `Button` rather than a `SidebarMenuButton`, because it is the
  primary action and keeps its filled treatment so the rail has one solid accent
  square among ghost icons; it composes the same tooltip by hand with the same
  predicate.

`SidebarRail` is rendered, which offcanvas did not need: it puts a click target
on the sidebar's own edge, so expanding does not mean finding the trigger in the
page header. It is `tabIndex={-1}`, so the keyboard path is still `SidebarTrigger`
and ⌘/Ctrl+B.

**The registry writes a `sidebar_state` cookie and never reads it back, so
`AppShell` has to.** That is not a bug in the component — it is a Next.js
component, where the *server* reads the cookie and passes `defaultOpen`. In a
Vite SPA there is no server, so `defaultOpen` keeps its default of `true` and the
sidebar springs open on every reload whatever the user chose: a defect with no
symptom except the one the user hits every single time. `AppShell` reads it in a
`useState` initialiser — once, at mount, because reading `document.cookie` during
render is an untracked read of external mutable state (§14.8). The cookie name is
restated there rather than exported from `sidebar.tsx`, so that file stays
`--overwrite`-safe (§2.2); if the registry ever renames it, the sidebar simply
stops remembering, which is the mild failure.

This is the **one** part of the collapse that the smoke suite can check: jsdom
applies no CSS, so nothing there can assert a 48 px rail, but it can assert the
`data-state` the rail is drawn from — which is the half that was actually
missing. `app.test.tsx` does, and was proven to fail without the read.

### 11.1 The mark has one home

`src/components/common/Brand.tsx` renders the lockup — the mark beside the word
"Itinera" — and is the **only** place allowed to. The sidebar header, the auth
screens and anywhere else a mark belongs all render `<Brand />`, so replacing the
identity is an edit to one file. A second inline "Itinera" in the tree is a
convention violation for the same reason a duplicated derived column is
(`03-backend-conventions.md` §6): two copies of one answer eventually disagree.

Three things about the lockup are decisions rather than defaults.

**The mark is artwork; the word is type.** A wordmark drawn into the image would
be a third typeface in a product that has two, would go soft when scaled, and
would need a second file for dark mode. Set in Inter it inherits
`text-foreground` and flips for free — **and it is separable**, which is what
lets the collapsed sidebar keep the mark and drop the word (§11.0.1) with no
second asset. A drawn lockup would have needed one.

**The committed asset is cropped, and the delivered one is not.** The artwork
arrived square with 12–18% padding and an alpha bounding box of 972 × 860 in a
1254 square — so 1.13:1, because the orbital ring extends sideways. At 20 px that
padding is most of the mark. `src/assets/itinera-mark.png` is trimmed to those
bounds and downscaled to 192 px wide, which puts spacing under this component's
control and stays past 3× at every size below.

**The mark carries the only gradient and the only violet in the application**
(`#1095FC` → `#3F32ED` → `#7B42FB`; everything else is Tailwind blue on zinc).
That is not an inconsistency waiting to be reconciled by adding a violet token —
it is the brand appearing where a brand belongs and nowhere else, so the
interface around it stays quiet. Do not introduce a violet accent to "match" it.

**One asset serves both themes, and that holds for the silhouette rather than
for every pixel.** Measured: 33% of its opaque pixels are below 3:1 against
white (the pale orbit and the rims on its three dots), and its darkest pixel is
1.70:1 against the dark background (the pin's shaded underside). Each theme
therefore loses a different secondary detail while the blue-to-violet body and
the three solid dots carry the shape in both. At the 20–32 px this is rendered
at, that is the right trade against maintaining two assets — but it is the reason
**the mark must not be pressed into service as a large hero graphic** without
looking at it in both themes first.

### 11.2 A text link is a `Button variant="link"`, never a styled `<Link>`

```tsx
<Button variant="link" size="sm" render={<Link to={appRoutes.register} />}>
  Create an account
</Button>
```

Not `<Link className="font-medium underline underline-offset-4 hover:…">`. The
moment a link carries its own colour, weight, underline offset and hover state,
those values are a private copy of the design system that nothing keeps in step
with `Button`'s — and there is no single place to change how a link looks. The
`render` prop keeps the semantics right: one `<a>` with routing, wearing the
variant.

`size` picks the scale (`xs` for a small utility link, `sm` inline in a
sentence). `className` may still adjust **layout and colour role** —
`self-end`, `text-muted-foreground` — but never typography or the underline.

A link that is really an action still uses the ordinary variants:
`<Button render={<Link to={…} />}>Sign in</Button>`.

### 11.3 An `Alert`'s corner action goes in `AlertAction`

`Alert` reserves `pr-18` whenever an `AlertAction` is present, and `AlertAction`
is absolutely positioned `top-2.5 right-3`. Putting a dismiss button anywhere
else — inside `AlertDescription`, say — leaves it trailing the text instead of
pinned to the corner *and* wastes the padding the component already reserved.

The split is by role, not by convenience: the corner slot is for dismissing or
closing, and an action that belongs to the sentence ("Send the link again")
stays in the description beside it.

### 11.4 The trip and profile screens (stage 5)

**Every page below the shell brings its own scroll container**, because the shell
is a bounded-height column and hands its overflow downward (§14.1). A page that
forgets this does not look broken until its content is long, and then it is the
mouse-wheel symptom §14.1 describes. The container is
`min-h-0 flex-1 overflow-y-auto` plus the four scrollbar utilities of §14.1.1 —
which apply to *every* scroll container this project owns, not only the chat
transcript. Stage 5 added three: the trips grid, the itinerary column, and the
profile column.

**The trip detail is two panes and two pieces of state, and the second one is
what makes selection legible.** `hoveredDay` is transient and only highlights;
`selectedDay` is sticky, comes from a click, and flies the map to that day's
stops until another day is chosen or the same one is chosen again. Both live in
the page, because both panes read and write both — hovering a pin lights its day
in the timeline exactly as hovering the day lights its pins. A single
hover-driven state cannot say *this is the day I am looking at* once the pointer
has moved away, which is precisely when it is needed. Both are driven by focus as
well as hover, and the day header is a real `<button>` with `aria-pressed`, so
the whole correspondence is reachable from the keyboard.

**The split is draggable above the mobile breakpoint and stacked below it.**
`ResizablePanelGroup` with **string** sizes — see
[`02-tech-stack.md`](02-tech-stack.md) §7.2.2, where a bare number means pixels.
`useIsMobile()` picks the tree; a drag handle needs two dimensions worth of room
to be worth anything, and on a phone the map is a band under the schedule rather
than a peer.

**One palette joins the two panes, and it is the only place this screen spends
colour.** `features/trips/lib/dayColors.ts` owns an ordered list of the
scaffold's `--chart-*` tokens, keyed on `day.day` so the timeline and the map
agree even though the map only knows about days carrying coordinates. Each entry
carries **both** a Tailwind utility and the raw token, because the two consumers
need different mechanisms: the timeline is CSS, the map is not. Class names are
written out in full — Tailwind scans source text, so `` `bg-chart-${n}` ``
produces no CSS at all. Verified against the built stylesheet rather than
assumed.

**Numbered markers are legitimate here and are usually not.** The
`frontend-design` skill's test is whether the content genuinely is a sequence: an
itinerary is, days are ordered and stops within a day are ordered by `startTime`,
so the number carries information rather than decorating a list. It goes further
than the day: **a stop's number in the timeline is the number drawn inside its
pin**, so the route reads in either pane, and a stop with no coordinates shows a
hollow number instead of a filled one. The day number comes from `day.day`, which
the document carries, **not** from the array index — a plan may legitimately
start at day 2.

**Map pins are teardrops anchored at their tip.** `anchor="bottom"` is
load-bearing: the default `center` sits the whole pin half a pin above the place
it names. Two things that look right and are not: `drop-shadow()` has **no
spread parameter**, so a focus ring cannot be faked with it — the pin's focus
affordance is a real `outline`; and mapbox-gl cannot parse the `oklch()` the
tokens are authored in, which is what `resolveDayColor`'s canvas normalisation is
for.

**The basemap is Mapbox Standard, and its style never changes — only its
config.** `light-v11` / `dark-v11`, which this screen used first, are the classic
flat styles; **Mapbox GL v3's actual default is `standard`**, which carries 3D
buildings, landmarks and far richer geometry, and exposes **45 tunable
properties** (read from its own schema document, not from the types — `config`
is `Record<string, ConfigSpecification>` and says nothing about what a style
accepts).

Three of those are set, and each answers "is this a basemap or a competitor":
`theme: "monochrome"` because Standard's default paints land use, water and
greenspace in full colour and the day-coloured routes have to fight it;
`densityPointOfInterestLabels: 1` because the default of 3 buries the pins under
restaurant names at city zoom; and `lightPreset` following the app's theme.

**Light and dark are a `lightPreset`, not two styles.** Swapping `mapStyle` tears
down and rebuilds every source and layer, so the routes would blink out and back
on every theme toggle. `config` is an *init* option and does not re-apply, so the
change goes through `setConfigProperty` — guarded on `isStyleLoaded()`, because
configuring a style that is still loading throws and the init `config` has
already set the right value by then.

**A resized map must be told, and mapbox's own `trackResize` is not enough.**
`TripMap` observes its container and calls `map.resize()`, coalesced into an
animation frame. Without it, dragging the split wider stretches the existing
canvas instead of drawing the ground just revealed — the GL viewport and the
camera transform still describe the old width, so the new strip on the right
renders from tiles never requested for it. `reuseMaps` is off for the same
family of reason: a pooled instance carries the size of wherever it last lived.

**A whole card is made clickable with a stretched pseudo-element, never by
wrapping it in a `<button>`.** `TripCard` and the itinerary's day cards both use
`after:absolute after:inset-0` on the one real control inside them. A button
wrapped around a card announces the card's entire contents as its own accessible
name, and nesting anything interactive inside it is invalid. The trade is that
text inside the card stops being selectable, which is the right trade for a card
whose whole job is to be chosen.

**The map is behind `React.lazy` and the reason is measured**, not stylistic:
`mapbox-gl` is a 502 KB gzip chunk, larger than the entire chat page. See
[`02-tech-stack.md`](02-tech-stack.md) §7.2.2.

**A value derived in render must not be read from an effect.** `TripMap`'s
fly-to effect recomputes the stops it needs from `itinerary` rather than closing
over the array the render already built, so its dependency list stays the two
simple expressions the React Compiler infers. `features/trips/lib/geo.ts` exists
for exactly that — one function both the render and the effect call.

**A `PATCH` sends only what changed.** Both stage-5 patch endpoints merge, both
answer **400** to an empty body, and the preferences document is also written by
the agent's approval-gated `update_preferences` while a form may be open —
so a full-document save would silently undo a change the user approved in chat
and never saw on the form. The patch is built from `form.formState.dirtyFields`
and submit is disabled while nothing is dirty, which makes the empty-body 400
unreachable rather than merely unlikely. Note a list's dirty flag is an **array
of per-entry flags**, not a boolean.

**The profile page is three tabs and each panel is one `Card`.** The three
sections have nothing to say to each other — nobody sets a home airport and a new
password in the same visit — and stacked, the eleven-field preferences form sat
between the two short ones and pushed security off the screen.

**A section heading has exactly one home, and inside a card it is the
`CardHeader`.** A `FieldSet` + `FieldLegend` *and* a `CardTitle` is the same title
twice; the forms here keep `FieldGroup` for the field list, which is what §10.1
actually requires, and give up the legend. `FieldSet` + `FieldLegend` remains
right for a named subgroup *within* a form — it is not right for the form's own
name when something above it already carries one.

**The `<form>` wraps the `Card`, not the other way round.** `Card` lays its
direct children out with its own gap and padding, so a `form` interposed between
it and `CardHeader`/`CardContent`/`CardFooter` collapses that spacing. Putting
the form outside keeps the full registry composition intact *and* puts the submit
button in `CardFooter` while it is still inside the form — no `form="id"`
plumbing.

Tabs use the registry's **default** `TabsList`, not `variant="line"`: the boxed
list reads as a control against carded panels, where an underline reads as a
heading rule and competes with the card edges.

**A tab's data loads on mount, not on activation.** `usePreferences` runs when
the page mounts even though its panel may never be opened: the query is cheap,
and a tab that pauses to load the first time it is clicked reads as a slow tab.

**One action, one name, all the way through.** The button says "Delete trip", the
confirmation says "Delete trip", the toast says "Trip deleted". A control that
renames itself between the click and the outcome is how an interface stops being
learnable.

## 12. Testing

Comprehensive frontend test coverage is **deliberately deferred** — the thesis
contribution is the MCP-based agentic architecture, which the backend's 687 specs
carry. Phase 4 ships a Vitest smoke suite only, and this is the decision on the
record rather than an omission.

`npm run test` (`vitest run`) / `npm run test:watch`. Seven files, 40 specs, ~4 s
warm. `vitest.config.ts` merges `vite.config.ts` so the `@` alias and the React
plugin are declared once.

**Expect the first run after a cold start to be an order of magnitude slower**,
and re-run once before investigating a failure — the same rule the backend has
for its own cold start (`CLAUDE.md` §4.3). Building the jsdom environment
dominates a cold run here (measured at 38 s of the 52 s first run on
2026-08-21), and the spec that loses that race is always `app.test.tsx`'s boot
gate, because it is the one with a 10 s budget of its own: it holds the refresh
open on purpose. Warm, the whole suite is 3.5 s and green. A second failure is a
finding; the first is usually the environment.

### 12.1 What the suite covers, and what it deliberately does not

| Spec | Claim |
|---|---|
| `app.test.tsx` | The whole tree boots. Provider nesting, one refresh under StrictMode, the boot gate, the redirect law, a lazy route chunk |
| `authToken.test.ts` | The token holder round-trips, notifies on *change* only, and unsubscribes |
| `apiPath.test.ts` | The query-key law over the real registry, including all four throw paths |
| `form.test.tsx` | The D8 layer binds label to control, renders the schema's message, and gives a password field its own accessible name |
| `envBoundary.test.ts` | §5, mechanically |
| `pathLiteralBoundary.test.ts` | §5.1, mechanically |
| `activityPhase.test.ts` | §14.2.1's phase derivation, over part shapes copied from the wire |

`activityPhase.test.ts` is the one chat spec, and it is here rather than deferred
with the rest of the chat because it needs nothing the rest needs — no DOM, no
transport, no model, just a pure function over the AI SDK's part union. Its
subject is also the exact class of defect a run catches and review does not: the
condition it replaced was true for the whole turn after the first token, so every
later silence went unmarked while `tsc`, ESLint and the build stayed green.
Nothing about *time* is covered — the appear delay and the "Still …" wording live
in two timers inside a component the suite never mounts, and both are exercised
by hand through `?stream=multi-step`.

**There is still no browser automation**, and that is the honest limit. Routing
behaviour beyond the boot redirect, scroll and pagination, the streaming
transport, the approval flow, the map, and anything about layout or computed
style are covered **by a person walking the application** — not by a run. The
classes of defect this leaves to people are real and have happened: the shell's
missing bounded height, which passed `tsc`, ESLint and the build while the chat
did not scroll at all (§14.1), is the archetype.

### 12.2 One seam, and it is a transport, not a module

`src/test/httpStub.ts` installs an **axios adapter** on `axios.defaults`. No
`vi.mock`, no `msw`. The backend has zero `jest.mock` calls by policy
(`CLAUDE.md` §4.5.38) and the argument carries: mocking `@/lib/session` would
replace precisely the single-flight refresh the smoke test exists to exercise,
leaving a spec that asserts its own stub. Replacing the socket leaves
`session.ts`, `axios.ts`, its interceptors and `errors.ts` all running real code.

Two consequences to know before writing a spec:

- **`setup.ts` imports `./httpStub` first, and the order is load-bearing.**
  `axios.create()` copies `axios.defaults.adapter` into the instance at creation
  time, and `session.ts` creates its refresh client at module scope. Evaluated
  second, the stub would sit unused while jsdom attempted a real request —
  silently. `requestLog()` is the check: a spec asserting a request was seen goes
  red if the stub was bypassed.
- **A handler may return a promise**, which is how a loading state is observed
  deterministically instead of raced. `app.test.tsx` holds the refresh open to
  assert the boot gate.

`setup.ts` also stubs `window.matchMedia` (jsdom has none, and `ThemeProvider`
calls it during render) and clears the token and the query cache after each spec,
both being module singletons that outlive one. `ResizeObserver` and
`IntersectionObserver` are **not** stubbed — nothing here mounts their users, and
the day something does, its failure will name what it needs.

### 12.3 A scan with no negative control is not a check

Every mechanical claim in this suite was **proven to fail** before being kept,
which is the lesson of §4.8.15 — a measurement that cannot go red is measuring
nothing. On 2026-08-20: adding one `import.meta.env.VITE_API_URL` and one
`"/trips"` to `src/lib/utils.ts` reddened both boundary specs by name; setting
`bootstrapped`'s initial state to `true` reddened two of the three `app.test.tsx`
cases; and deleting the `if (inFlight) return inFlight` line from `session.ts`
turned one refresh into two. Do the same for anything added here.

On 2026-08-21, for `activityPhase.test.ts`: restoring the old rule — return
`null` as soon as the assistant message holds anything drawable — reddened
**six of its eleven cases by name**, and they are exactly the silences and
suppressions the change exists to produce.


## 13. UI state law

How a screen shows that it is loading, empty, or conditional. These are the
repository owner's rules and they bind every stage, not only the one that wrote
them down.

### 13.1 Spinner and skeleton are both correct, for different things

Pick by **whether the shape of the result is known**:

- **`Skeleton`** when it is, and the layout should not jump — the user menu's
  name and avatar, a thread row, a trip card. Holding the shape is the whole
  value; a spinner in a slot that has a known size produces a reflow the moment
  the data lands.
- **`Spinner`** when it is not — a button mid-submit, an inline action, the boot
  gate in `AuthProvider`, and **a conversation's history**, where what renders
  next is exactly what is being decided.

That last one was a skeleton first and was wrong for the reason the rule gives.
Three stacked blocks standing in for a transcript claimed a layout that was
almost never the one that arrived: one exchange landed under three grey slabs,
forty landed under the same three. The placeholder produced the jump it exists to
prevent. The **title** beside it keeps its skeleton — one line of text at a known
size is exactly the case a skeleton is for — so the two appear together on that
screen, which is the rule working rather than an inconsistency.

Neither is the default. Both appear in the shell for this reason: `UserMenu`
renders a skeleton row, `AuthProvider` renders a centred spinner.

A submitting button composes `Spinner` + `disabled`; there is no `isLoading`
prop on `Button` in this generation.

**A skeleton is a copy of the card, not a suggestion of one — and everything
that does not depend on the data is drawn for real.** A card's structure — its
ring, its rules, a tinted band, a connector — is identical for every row, so a
grey block standing in for it is *less* accurate than the thing itself, and it
loses the silhouette that lets a reader recognise what is arriving. Only the
parts that differ per row are `Skeleton`, and **each is sized to the line box it
stands in** rather than to eye: a `text-lg` total is `h-7`, a `text-sm` line is
`h-5`, an 11 px eyebrow is `h-3`.

That is measurable, so measure it. `BookingCardSkeleton` was left behind when
`BookingCard` was rebuilt around its span (§14.12) and still mirrored the old
`CardHeader`/`CardContent` shape; sized by eye it came out at **173 px against
the card's 187** — a 14 px jump per row, 56 across a four-row list, which is
precisely the reflow §13.1 exists to prevent. Sized to the line boxes it is
**187 px with bands of 74 / 61 / 52, identical to the card's**, verified in the
browser on 2026-08-26 by holding the response back and sampling both states.

The corollary is a maintenance rule: **a card and its skeleton change in the
same commit.** Nothing enforces it — a stale skeleton type-checks, lints and
passes every spec, because it is a valid component that is merely describing a
layout that no longer exists.

### 13.2 Empty states are always `Empty`, always with icon media

Never a centred paragraph, never a bare "Nothing here". The full composition:

```tsx
<Empty>
  <EmptyHeader>
    <EmptyMedia variant="icon">
      <HugeiconsIcon icon={Luggage01Icon} aria-hidden="true" />
    </EmptyMedia>
    <EmptyTitle>No trips yet</EmptyTitle>
    <EmptyDescription>Saved itineraries will show up here.</EmptyDescription>
  </EmptyHeader>
  <EmptyContent>{/* the action, if there is one */}</EmptyContent>
</Empty>
```

`variant="icon"` is load-bearing — it is what produces the rounded `bg-muted`
tile behind the icon (`emptyMediaVariants` in the registry source). Without it
the icon floats and the state reads as a gap rather than as a designed screen.

This covers the *failure and terminal* screens too, not only empty lists: the
404 page, the root error boundary, "check your email", "this link no longer
works". Per the `frontend-design` guidance, an empty screen is an invitation to
act — so it carries the next action, and its copy explains rather than
apologises.

**`Empty` centres itself only if the page lets it, and it fails silently when
the page does not.** The registry gives it `flex-1 … justify-center`, which is
inert unless **every** element between it and the shell's bounded height is a
flex column that grows. A page-level scroll container written as
`min-h-0 flex-1 … overflow-y-auto` is not one — it is a *block* box, so
`flex-1` on its child does nothing, the state takes its content height, and it
sits at the top of an otherwise blank page. That reads as a list that failed to
load rather than as one with nothing in it, and it is invisible to every gate:
the markup is correct, the classes are correct, and the composition above is
exactly what §13.2 asks for.

So a page whose whole body can become an `Empty` carries `flex flex-col` on its
scroll container, and `flex-1` on any column between that and the state:

```tsx
<div className="flex min-h-0 flex-1 flex-col … overflow-y-auto p-4">
  <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
    <BlockUI …>{…}</BlockUI>
  </div>
</div>
```

It costs the populated case nothing — a flex column stacks from the start, and
`min-height: auto` stops the item shrinking below its content, so a full list
renders and scrolls identically. Measured on both states before and after
(2026-08-26): empty went from 286 px at the top of a 704 px scroller to filling
it; a populated grid stayed at the top at its own 129 px.

This is the same chain §14.1 documents for the chat, found the same way — by a
person looking at the screen. It applies to a **page-level** state only: an
`Empty` inside a tab panel or a card is centred in that region and must not be
stretched to the window, which is why `ProfilePage` is deliberately left alone.

### 13.3 A conditional with no else branch uses `&&`

And **its left operand must already be a boolean**:

```tsx
{items.length > 0 && <List items={items} />}   // yes
{Boolean(user.avatarUrl) && <Avatar />}        // yes
{items.length && <List items={items} />}       // no — renders a literal 0
{cond ? <X /> : null}                          // no — use &&
```

A ternary is still correct when there genuinely are two branches.

This looks like it contradicts `vercel-react-best-practices` and does not. That
skill's *index* line says "Use ternary, not && for conditionals", but the rule it
points at (`rules/rendering-conditional-render.md`, `impact: LOW`) only prescribes
a ternary **"when the condition can be `0`, `NaN`, or other falsy values that
render"** — its stated purpose is "prevents rendering 0 or NaN". The hazard is a
non-boolean operand, not `&&`. One rule satisfies both. See
[`07-agent-skills.md`](07-agent-skills.md) §4.

### 13.4 `BlockUI` — stage 3, not before

A wrapper that decides pending / error / empty / data once, so §13.1 and §13.2
and the `error.code` branch are applied in one place instead of per screen:

```tsx
<BlockUI query={q} skeleton={<ThreadRowSkeleton />} empty={<Empty>…</Empty>}>
  {(data) => …}
</BlockUI>
```

Deliberately **not built at stage 2**, which has two query-driven surfaces (the
boot gate and `/users/me`) — the auth screens are mutations, which report
`isPending` on a button rather than swapping a region. A wrapper abstracted from
two call sites is a guess at what the other call sites will need. Stage 3 has
five at once (thread list, message history, pending approval) and introduces it
there.

**Built at stage 3**, `components/common/BlockUI.tsx`. `skeleton` is required
rather than optional — every caller here knows the shape of its result, and a
required prop is what stops a spinner appearing in a slot with a known size.
`isEmpty` defaults to "an empty array", so anything else must say so. The error
branch reads `error.code`, never `error.message`, for the reason in §9.7.

### 13.5 A confirmation is `ConfirmationDialog`, never a hand-built `AlertDialog`

`components/common/ConfirmationDialog.tsx`. Two variants, and the difference is
not cosmetic:

- **`destructive`** marks an action that **cannot be undone**. It changes the
  default icon, the action button's variant, and the confirm label's register
  together.
- **`default`** is everything else, including actions that are merely
  significant. Reaching for `destructive` to add emphasis is how an interface
  teaches people to click through red buttons.

Everything else is props: `title`, `description`, `icon`, `confirmLabel`,
`cancelLabel`, `isPending`.

**Always an `AlertDialog`, never a `Dialog`.** The two differ in exactly the
property that matters here — an alert dialog does not dismiss on an outside
click, because the answer must be deliberate. A confirmation built from `Dialog`
looks identical and is dismissible by accident.

A destructive confirmation's `description` must say **what is lost**. "Are you
sure?" with nothing after it is not a confirmation.

This is a deliberate exception to §13.4's "a wrapper abstracted from two call
sites is a guess": the *shape* here is not being guessed at — a confirmation is
a fixed composition of eight registry parts, and only the copy varies. Without
it every site repeats ~40 lines whose only interesting content is four strings,
and re-decides the accessible wiring each time.

**One thing is exempt, and it looks like the rule's best example: the approval
card.** `ApprovalCard` asks a yes/no question about an irreversible write with
inline buttons and no dialog at all. That is not an oversight to be tidied up.
The card already names the action, renders the exact proposal and says nothing
is saved until it is approved — it *is* the confirmation. Wrapping it would ask
the user to confirm that they want to confirm, and it would hide the proposal
behind the modal that is asking about it. The rule holds everywhere a
confirmation interrupts something the user initiated; this one is a question the
*agent* asked, and it belongs in the transcript where it was asked. See §14.2.3.

### 13.6 An icon-only button says what it does — `IconButton`

`components/common/IconButton.tsx`. One `label` prop is **both** the tooltip and
the `aria-label`, so the two cannot drift — an `aria-label` that no longer
matches the tooltip beside it is a bug nobody sees, because the two audiences
never compare notes.

Not every icon needs one. A `×` that dismisses and a paper plane that sends are
read correctly by everyone, and a tooltip on a `DropdownMenu` trigger fights the
menu it opens. The test is the one the repository owner set: **an icon that is
not obvious at first glance**. Full-screen, edit and delete pass it; dismiss and
send do not.

It deliberately does **not** render a `TooltipProvider` — `AppShell` installs one
for the whole authenticated tree, and a nested provider restarts the shared open
delay, so the first tooltip of a group would behave differently from its
neighbours.

**One honest degradation:** a tooltip is portalled to `document.body`, and inside
a `requestFullscreen()` element the browser paints only that element's subtree —
so a tooltip on a control *inside* something full-screen does not appear, though
the `aria-label` still does. The only such control is the one that leaves full
screen, whose meaning is never less obvious than the moment after it was pressed.

---

## 14. Chat law (stages 3 and 4)

### 14.1 The conversation is shadcn's chat primitives

`MessageScroller` / `Message` / `Bubble` / `Marker`, and everything AI-specific
— reasoning, tool card, progress strip, composer — is composed from primitives
already installed. Vercel AI Elements was measured against them and rejected;
the numbers are in [`02-tech-stack.md`](02-tech-stack.md) §7.2.1.

**`MessageScroller` owns scroll behaviour and nothing else may.** Streaming
follow, yielding when the user scrolls up, `scrollAnchor` on the turn's user
message, and `preserveScrollOnPrepend` for backwards pagination are all built
in. There is no `useStickToBottom`, no `ResizeObserver` and no `scrollTop`
arithmetic anywhere in `features/chat/`, and adding one is a regression rather
than a fix. Where composition genuinely cannot express something, read state
from `useMessageScroller` / `useMessageScrollerVisibility` instead.

The composer is `InputGroup` + `InputGroupTextarea` + `InputGroupButton` — never
a raw `Textarea` inside an `InputGroup`.

**The shell is a bounded-height column, and every link in the chain must say
so.** This is the one layout rule in the project that breaks loudly when it is
broken, and it broke once already:

| Element | Required classes | Why |
|---|---|---|
| `SidebarProvider` | `h-svh overflow-hidden` | The registry ships `min-h-svh` — a *minimum*, which lets the page grow with its content. Right for a document, wrong for a chat |
| `SidebarInset` | `min-h-0 overflow-hidden` | A flex item does not shrink below its content unless told to |
| the banner, the header, the composer | `shrink-0` | Otherwise they surrender their height to the transcript instead of it scrolling |
| `MessageScroller` | `flex-1 min-h-0` | It ships `h-full`, which claims the whole parent and leaves the composer none |

With any of these missing the symptom is the same and does not look like a
layout bug: the transcript grows the page, the composer scrolls off the bottom,
and **the mouse wheel does nothing** — because the scroll container never
overflows, so there is nothing for it to scroll.

`flex-1` works on `MessageScroller` despite its `h-full` because `flex-basis: 0%`
takes precedence over `height` for a column flex item; the scroller then takes
exactly the space the composer does not.

**`ScrollArea` is not an option for the transcript, and this is not a
preference.** The shadcn chat rules name `MessageScroller` and say not to reach
for `ScrollArea`, and the reason is mechanical: `ScrollArea` brings its own
scroll container, while streaming follow, `scrollAnchor`, `preserveScrollOnPrepend`
and `MessageScrollerButton` all operate on the viewport element `MessageScroller`
owns. Swapping it in does not restyle the scrollbar — it removes four behaviours
and leaves the jump-to-latest button inert.

### 14.1.1 Scrollbars are styled with `scrollbar-color`, not replaced

A scroll container this project owns carries three utilities:

```
scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent
hover:scrollbar-thumb-muted-foreground/50
```

The registry's `message-scroller` already sets `scrollbar-width: thin`, but it
sets a **`scrollbar-color` only under `data-autoscrolling:`** — where it makes
the bar transparent so it disappears while the view is following a stream. In
the resting state no colour is set at all, so the thumb falls back to the
operating system's, which is the grey slab Windows draws and the thing that
makes an otherwise finished screen look unfinished.

These are Tailwind 4's own utilities and they write the same
`--tw-scrollbar-thumb` custom property the registry's variant writes, so the two
compose instead of fighting: while autoscrolling the `[data-autoscrolling]`
selector still wins on specificity and the bar stays hidden; the moment the user
scrolls, it appears in the theme's border colour. Colours come from tokens
(`--border`, `--sidebar-border`, `--muted-foreground`), so dark mode needs no
`dark:` override — §13's rule, unchanged.

Applied to the transcript viewport and to the sidebar's conversation list. Any
new scroll container gets the same three.

### 14.2 Transient parts and persisted parts are different channels

This is the single most confusing thing about the stream, so it is a table.

| Part | Transient? | Where a client reads it | Survives a reload? |
|---|---|---|---|
| `data-agent-step` | **yes** | `onData` **only** | no — and that is correct |
| `data-tripwire` | no | `message.parts` *and* `onData` | no — a refused turn persists nothing |
| `data-tool-call-approval` | no | `message.parts` — but **nothing reads it**, see §14.2.3 | no — **no** `data-*` part survives a history read |
| `data-turn-cut-short` | no | `message.parts` | no — see §14.2.5 |
| `text`, `reasoning`, `tool-*` | no | `message.parts` | yes |

The mechanism is not a convention: a chunk carrying `transient: true` fires
`onData` and then **`break`s** before the part is appended
(`ai/dist/index.mjs:6306-6308`). So looking for `data-agent-step` in
`message.parts` finds nothing — always, not intermittently.

**`data-agent-step` is upserted by its `tool` id, never appended.** One tool call
emits several events as it progresses — verified on the wire 2026-08-17, a single
weather lookup produced `geocoding` → `fetching` → `done`. Appending them stacks
three rows for one lookup; the `tool` field is on the wire precisely so
concurrent calls stay apart and successive events for one call replace each
other.

**An unrecognised part renders nothing, silently.** The part union is the AI
SDK's and grows with every tool the agent gains; throwing or rendering a
placeholder would turn a forward-compatible stream into a broken screen. The
schema layer makes the same choice — `parts` is `z.array(z.unknown())`, because
a closed union would *strip* an unknown part rather than reject it.

### 14.2.5 An answer can stop early, and only the stream can say so

The provider sometimes ends a turn before the model has finished — a content-side
halt that the AI SDK maps to the finish reason `other`. Nothing failed: the
request succeeded and the text already on screen is real. But **the wire is
otherwise identical to a normal ending** — same `finish-step`, same `finish` —
so the user is left choosing between "done", "still thinking" and "broken", and
the true answer is the one they cannot reach.

`data-turn-cut-short` (`{ reason }`) is injected immediately before `finish` and
renders as `TruncationNotice`: an `Alert` in the **default** variant, never
`destructive`. A red box would tell the user to worry about a turn that mostly
worked.

Two rules come with it:

- **Render it as a note under the reply, not in place of one.** It is the last
  part in the message by construction, which is what puts it under whatever text
  did arrive.
- **It does not survive a reload, and nothing should pretend otherwise.** The
  part is injected at the backend's HTTP edge, downstream of everything Mastra
  persists — the same structural limit as the guardrail's injected refusal. The
  truncated *text* does come back on a history read; the marker does not. Making
  it durable means writing into the message list from inside the agent run,
  which is a larger change than this has so far justified.

Develop it with `?stream=cut-short`, which is deliberately a **different**
scenario from `?stream=truncate`: that one is the *transport* dying with no
`finish` at all, and telling the two apart is most of the value of having both.

### 14.2.1 Every silence in a turn is marked, not only the first

A turn does not begin producing text immediately: the **scope classifier is a
second model call that runs ahead of the chat model on every turn** (`CLAUDE.md`
§4.5.52), so there is a real second or two in which the composer has cleared and
nothing has appeared. Unmarked, that reads as a dropped message.

**That is one silence of several, and treating it as the only one was the
defect.** A turn also goes quiet while the model composes a tool call after
having spoken, while a tool without progress events runs, and — longest of all —
between a tool returning and the model resuming. Through every one of those the
screen showed nothing at all, which is what "it looks like it crashed" meant when
it was reported.

Two components cover a turn, and the division is by **specificity**:

- `AgentStepStrip` shows whenever there are steps at all. It reports what the
  agent *did*.
- `ActivityIndicator` names what it is doing *now*, whenever nothing more
  specific is speaking.

They stack; they do not exclude each other. A **running** step suppresses the
indicator, because "Locating Niš…" is the better sentence and the vague word
would talk over it. A strip of **finished** ticks suppresses nothing — `done` and
`failed` are terminal, so a static tick says nothing about the model working
behind it.

#### The word comes from the transcript, not from a clock

`activityPhase` (`features/chat/lib/activityPhase.ts`) reads the last message and
returns one of three phases, or `null` when something is already arriving:

| Phase | Read from | Word |
|---|---|---|
| `thinking` | no tool part in the turn yet — or none that is this turn's business | Thinking… |
| `gathering` | a tool call is awaiting its result | Gathering data… |
| `analysing` | every call has returned and the model is working with them | Analysing the results… |

A rotation on a timer was the alternative and is **rejected**: a word that
advances on the clock eventually claims something that is not happening —
"Planning…" while the turn is in fact blocked on a currency lookup. Every word
here is a statement about a state the message is demonstrably in, and the
vaguest of them is also the fallback, so an unrecognised shape degrades into the
claim that cannot be wrong.

Two readings inside that function are worth keeping:

- **An empty streaming text part is not arrival.** `text-start` creates the part
  before the first delta and `MessagePart` draws nothing for it, so treating the
  part's existence as content would blank the indicator over a blank column.
- **A gated call is skipped entirely.** While it waits, the turn has ended and it
  is the *user* being waited on; while it runs, `ApprovalCard` carries the busy
  state on the button that started it. Either way a second, vaguer line under it
  is noise (§14.2.3).

#### The component owns one wait, and is mounted for exactly that long

`ActivityIndicator` holds two timers and **no reset branch**: the caller mounts
it when a silence begins and unmounts it when anything arrives, so a new wait is
a new instance. The alternative — one long-lived instance driven by a `waiting`
prop — needs a synchronous `setState` in an effect on the falling edge, which
`react-hooks/set-state-in-effect` rejects and which would re-render on every
chunk. A phase *change* does not remount, so the clock spans the whole silence
rather than restarting three times inside it.

- **250 ms before it appears.** Not taste: without it the indicator flashes for a
  frame at the end of **every** turn, because `text-end` marks the last text part
  `done` while `finish` arrives in a later task — one render in which the turn is
  still streaming with nothing arriving. It also swallows every sub-frame gap
  between chunks. Anything under ~400 ms still reads as immediate.
- **10 s to "Still …".** Ten seconds of an unchanging word is where a working
  screen starts to look like a stuck one. This is the only thing here that is
  about the clock, and all it claims is that the same thing is still happening.

`shimmer`, never a spinner and never a custom keyframe. It is the registry's own
utility, it is what `ReasoningBlock` and `AgentStepStrip` already use for
in-progress text, and it is a **text** effect (`background-clip: text`) — a word
that breathes rather than a widget that spins, and one that would not compete
with the spinner in a running strip row above it. It also switches itself off
under `prefers-reduced-motion`, which `tw-animate-css` does **not** do — so the
crossfade on a phase change is written `motion-safe:animate-in
motion-safe:fade-in-0` and the shimmer needs no guard.

The scripted fixtures reproduce the waits rather than streaming instantly, or
none of this would be testable without spending model quota: `CLASSIFIER_GAP_MS`
for the first gap, and `?stream=multi-step` for the mid-turn ones — a turn of
three model calls whose tool (`list_past_trips`) deliberately emits no progress
events, and whose last gap exceeds ten seconds so the "Still …" wording can be
seen at all.

### 14.2.2 A gated tool call *does* have a state of its own — but only live

**Stage 4 narrowed this section, and the old reading is worth keeping because it
explains the shape of the code.** Stage 3 said a gated call has no state and the
badge must infer one from `input-available` plus "the turn has ended". Half of
that is right.

Live, the call carries a real state: `tool-approval-request` sets the tool part
to **`approval-requested`** and attaches `approval: { id }`
(`ai/dist/index.mjs:6157`). Nothing has to be inferred.

Persisted, it does not. Measured against the live backend on 2026-08-18: a
suspended turn comes back as **one** assistant message whose only part is
`{ type: "tool-update_preferences", state: "input-available" }` — no `approval`
field, and no `data-*` part of any kind. Mastra writes `approval-requested` to
the store only on a path a suspend never takes.

So the inference survives, for a narrower case: `input-available` on a finished
turn now means the stream was interrupted, **or** a suspended run whose approval
has not been patched back in yet. `ToolCard`'s "Waiting for approval" badge is
kept for it, and a `ToolCard` never shows "Running" with a spinner on a finished
turn — a spinner that can never resolve is not a neutral default, it is the
whole screen's worth of evidence that the application has hung, which is how it
was first reported.

The patch is `withPendingApproval`, and §14.2.3 is why it exists.

### 14.2.3 The tool part is the approval — one channel, live and reloaded

**`ApprovalCard` is rendered from the tool part and from nothing else.** The
predicate is one line in `MessagePart`: a part whose `approval` is defined is an
approval, everything else is a `ToolCard`.

That is not the obvious design — the stream carries a whole part dedicated to
the event, `data-tool-call-approval`, with the args in it — and the obvious one
is wrong for a reason nothing in the types shows. **A `data-*` part does not
survive a history read.** So a card built from it exists live and vanishes on
reload, and the reloaded path needs a second renderer fed from
`GET …/pending-approval`. Two renderers for one card is two things to keep in
step.

The tool part avoids that, because it is always there first and always survives:
Mastra emits `tool-call` → `tool-input-available` *before* `tool-call-approval`
(verified on the wire, 2026-08-18), so the part exists with `input` already equal
to the approval's `args`. `data-tool-call-approval` therefore renders **`null`**.
It is still declared in the message type — swallowing an undeclared part
silently is worse — and `runId` on it stays required, because on the wire it
always is.

The one thing that would break the equivalence is a backend
`toolPayloadTransform`, which rewrites the data part's `args` and leaves `input`
alone. None is configured.

Restoring the card after a reload is then a **patch, not a render path**:
`withPendingApproval` flips the persisted `input-available` part to
`approval-requested` and sets `approval.id`. It is pure, and idempotent *by
identity* — it returns the array it was given unless it has something to change,
because `ChatSession` primes the history cache with messages that already carry
the state and the remount runs it again over them.

`approval.id` is ours to choose. Live it is Mastra's `` `${runId}::${toolCallId}` ``;
patched it is the plain `toolCallId`, because `GET …/pending-approval` returns no
`runId` and there is nothing to imitate. Nothing reads it back — the request
sends `toolCallId` and **never** a `runId`, which is what makes answering
somebody else's approval unexpressible (CLAUDE.md §4.6.35). The store agrees, as
it happens: a resolved call persists `approval: { id: "<toolCallId>", approved }`.

#### It renders the proposal, not the payload

The point of a human-in-the-loop gate is that a **person** decides, and a person
cannot decide about a JSON object. `save_trip` renders as an itinerary,
`update_preferences` as a **before → after diff**; the literal payload stays
available behind "Show exact request".

The diff is why `ApprovalCard` reads `usePreferences` across a feature boundary:
"budget → mid" is not a decision until you can see it replacing "comfort". Three
rules fall out of the patch being **sparse** — a key absent from it is untouched
and is not rendered at all; `null` on a scalar and `[]` on a list both read as
*cleared*; a value never set reads as an em dash. The diff **degrades rather
than blocks**: with no document loaded, every row shows the proposed value
alone, which is exactly what stage 3 showed.

Those readers (`ProposedTrip`, `ProposedPreferences`) are deliberately
**lenient**, which is a departure from §10's validate-at-the-boundary rule and
the one place it is correct to depart. These args are the *model's* proposal:
they have not been through the tool's own validation, and this card is the one
screen where a malformed proposal could be **seen** rather than merely rejected.
A schema that threw here would replace the evidence with an error.

#### And the card *is* the confirmation

§13.5 says a confirmation is a `ConfirmationDialog` over `AlertDialog`. This is
the one place that rule must not be applied. The card already states what will
happen and asks; putting a modal on top of it asks the user to confirm that they
want to confirm. Approve and Decline are inline `Button`s, and Decline is
`outline` rather than `destructive` — declining destroys nothing, the agent
answers and the conversation continues.

### 14.2.4 Answering an approval: one `useChat`, a different endpoint

The answer goes to `POST /agent/chat/approval`, not to the chat endpoint, and it
streams back the **continuation of the same assistant message**. Four facts make
that work, none of them visible in the types:

1. **`prepareSendMessagesRequest` may return `api`**, overriding the endpoint for
   one request (`ai/dist/index.d.ts:3893`). That is the whole routing mechanism:
   same `useChat`, same custom `fetch` with its refresh and its `ApiError`
   conversion, different URL. The alternative — a bespoke `fetch` plus
   `readUIMessageStream` and `setMessages` — re-implements status, abort and the
   merge by hand.
2. **The continuation carries no `start` chunk**, so it has no message id, and
   `createStreamingUIMessageState` reuses an assistant `lastMessage`
   (`ai/dist/index.mjs:5729`). That is *why* it merges in place. Confirmed on the
   wire in both directions, approve and decline.
3. **`sendMessage()` with no argument** is the trigger — a request built from the
   messages already held, which is exactly what a continuation is.
   `sendAutomaticallyWhen` is deliberately unused: it re-evaluates after every
   stream settles, so any state a continuation happens not to clear becomes an
   infinite re-fire. Note the guarantee is **not** that the option is unset —
   `useChat` always installs a wrapper returning `?? false`
   (`@ai-sdk/react/dist/index.mjs:205-208`) — but that nothing makes it true.
4. **The answer travels in `sendMessage`'s per-request `body`**, not in a getter
   beside `getThreadId`. A getter reads React state that has not committed yet:
   `answer()` sets state and sends in the same tick, so the transport the SDK
   reaches for is the previous render's, which still sees no answer and posts an
   empty message to the chat endpoint. The thread id survives that pattern only
   because it is written by a *response*, never read in the tick it is set.
   `readApprovalAnswer` is shared by both transports so the scripted one
   recognises a continuation the same way the real one does.

**Mark the answer after the request, never before.** An optimistic flip has no
rollback, and the endpoint's own 10/min limit makes failure ordinary: the part
would read `approval-responded`, the buttons would be gone, and nothing would
have been answered. On failure the part is untouched and the card is answerable
again — the run is still suspended, and nothing was written.

The two outcomes then resolve differently, and both correctly:

- **approved** — the continuation emits `tool-output-available`, so the part
  reaches `output-available` on its own and `addToolApprovalResponse` hits its
  own `state === "approval-requested"` guard and does nothing. `updateToolPart`
  never clears `approval`, so the call stays visibly gated after it has run.
- **declined** — Mastra enqueues **no chunk at all**: it marks the call
  `output-denied` on the stored message and `continue`s
  (`@mastra/core/dist/agent-Dj30gJa3.js:24525-24540`). The part therefore stays
  `approval-requested` on the wire and **the client must write the terminal
  state itself**. Without that one call the card sits under Approve and Decline
  buttons that have already been used. After a reload the same call comes back
  as `output-denied` — the state the client wrote by hand live.

`?stream=approval` and `?stream=approval-preferences` exercise both, and
`?stream=approval-limited` fails the *continuation* with a 429 so the
answerable-again path can be seen without a live rate limit.

**A 404 here is not an error to alarm anyone with.** `NOT_FOUND` on the approval
route means nothing is waiting — answered in another tab, or the run finished —
and is indistinguishable from an unknown thread by design. Both caches are
invalidated and the user is told it was already answered.

**One rate-limit sentence covers both endpoints.** They are counted separately
server-side but both allow ten a minute, so a branched copy adds a way to be
wrong and tells the user nothing more. The cooldown it starts must disable the
approval buttons as well as the composer, or the user walks straight into a
second 429.

**A resolved turn is two assistant messages in the store, one on screen.** Mastra
rotates the response message id when a run resumes, so the live merge is a single
bubble while a later history read shows the pre-approval part and the
continuation as separate assistant messages. Observed, harmless, and not worth
correcting — but do not read it as a merge that failed.

### 14.3 Markdown: one surface, one stylesheet

`react-markdown` + `remark-gfm` parse; `remend` heals markdown that is still
arriving; `src/typeset.css` styles it. Applied to **exactly one surface** — an
assistant message's text parts, via `features/chat/components/Markdown.tsx`. Not
user bubbles, not tool cards, not the progress strip.

`react-markdown` allows no raw HTML by default, and that default is
security-relevant rather than incidental: assistant text can quote a tool result,
and a tool result is untrusted input ([`05-security-model.md`](05-security-model.md)).

`Markdown` is `memo`ised on its text because it re-renders on **every delta**.

### 14.4 The transport, and the two things only it can do

`features/chat/transport/`. Chat does not go through axios (plan 04 D7): the
token must stay in a header and the body must stay a stream.

- **It calls the same `refreshAccessToken`** as the axios interceptor, from
  `lib/session.ts`. Two single-flight implementations are two racers, and a
  replayed refresh is treated as theft (§9.3).
- **It builds the `ApiError` itself.** Left alone the SDK answers a non-ok
  response with `new Error(await response.text())` — the envelope as a bare
  string, headers discarded (`ai/dist/index.mjs:13664-13668`) — so `onError`
  would have no `code` to branch on and no `Retry-After` at all. `authThreadFetch`
  throws `toApiErrorFromResponse(response)` while it still holds the `Response`,
  and the SDK never reaches that branch.
- **A pre-stream 401 is the only recoverable one**, and only `UNAUTHENTICATED`
  qualifies (§9.4). It must be resolved *before* the body streams, because after
  that there is no error envelope at all (§14.5).
- It reads `X-Thread-Id` from the response and **returns the `Response`
  untouched**. Reading `response.body` here would lock the stream the SDK is
  about to consume; the error path reads a `clone()`.

### 14.5 Failure after the status line has no envelope

| Condition | What the UI does |
|---|---|
| pre-stream 401 `UNAUTHENTICATED` | refreshed and retried once inside the transport; invisible |
| pre-stream 503 `MODEL_UNAVAILABLE` | toast; the composer stays usable |
| 429 `RATE_LIMITED` | toast plus a disabled composer counting `Retry-After` down. Never the server's own message (§9.7) |
| mid-stream truncation | `onFinish`'s `isDisconnect`, or a non-`ApiError` in `onError`. A "response was interrupted" `Marker` on the message — not a toast, not a crash |
| user pressed stop | `onFinish`'s `isAbort`. No notice at all |

### 14.6 A thread switch is a remount

`useChat` recreates its `Chat` and discards every message when `options.id`
changes (`@ai-sdk/react/dist/index.mjs:213`). That rules `id` out as "the current
thread id", because **the thread id arrives in the middle of the first turn** —
the server names the conversation in `X-Thread-Id`, and flipping `id` then would
erase the reply that was streaming when it arrived.

So `ChatPage` fetches history and mounts `<ChatSession key={threadId ?? "new"}>`;
React's `key` does the resetting and `useChat` is given no `id` at all. When the
first turn finishes, `ChatSession` **primes the history cache from the messages
it already has** and only then navigates — without that, the key change would
show the history spinner over a conversation that is finished and on screen.

### 14.7 A turn with no `X-Thread-Id` creates nothing

Not an edge case to guard against but the contract (`CLAUDE.md` §4.7.2): the one
turn that both started a conversation and was refused as out of scope has its
thread withdrawn and its header withheld. No sidebar entry, no navigation, no
title. The decline renders in place and the next message starts a conversation
properly.

### 14.8 Manual memoisation must match what the React Compiler infers

The compiler is enabled here, and `react-hooks/preserve-manual-memoization` is
an **error**. A `useMemo`/`useCallback` whose dependency list disagrees with the
inferred one makes the compiler skip the *whole component* — strictly worse than
writing none. `ChatSession` therefore has neither; the compiler memoises it.

The same rule set rejects reading a ref during render, which is why the active
thread id is state rather than a ref: `useChat` resolves its `transport` through
a ref on every call, so a transport rebuilt on re-render is picked up on the next
request and nothing needs to be mutable across renders.

### 14.9 The model's caveat is one line, under the composer

An agentic travel planner states plainly that it can be wrong, and this is where:
a single muted line beneath the composer, in `ChatSession`. Three decisions in it
are deliberate.

**It is not an `Alert`.** A callout is the registry's component for something
that has just happened; a standing caveat that is identical on every screen and
in every state must not wear that costume, or it trains the user to ignore the
one alert that matters. `text-xs text-muted-foreground` is the softest legible
step in this scale, which is the whole brief — present, not shouting.

**It names what to check.** "AI can make mistakes" is a caveat nobody can act
on. Prices, opening hours and entry rules are the three things *this* agent will
get confidently wrong: they change faster than a model's knowledge and **no tool
in this project verifies any of them** — the live data it does have is weather,
exchange rates and geography. So the sentence is specific because the system's
limits are specific.

**It lives under the composer rather than in it.** `Composer` is a control and
knows nothing about product copy; the caveat is a statement about the answers
above it. The position also means it appears in every state the screen has,
including the empty one before the first message — which is when a first-time
user is deciding how much to trust what follows.

It is **not** an `aria-live` region and carries no `role`: static prose, met once
in document order. The same caveat is *not* repeated on a saved trip, which is a
gap worth naming rather than a decision — an itinerary is the agent's output
read days later, out of the conversation that produced it.

### 14.10 A message action goes in `MessageFooter`, revealed on hover

Copying a message is the first one, on both roles, and the registry has the slot
for it: `MessageFooter` inside `MessageContent`. Using it rather than a hand-built
row buys the alignment — the footer carries
`group-data-[align=end]/message:justify-end`, so identical markup puts the button
under the left edge of an answer and under the right edge of the user's bubble.
Note that it belongs **inside** `MessageContent`: `Message` itself is a *row*
(avatar | content) and only `MessageContent` is the column.

The reveal follows the registry's own sidebar pattern (`ui/sidebar.tsx:570`),
because an action icon under all forty messages of a conversation is noise. Three
details make it safe rather than clever:

- **`opacity`, never `hidden`** — the row keeps its height in both states, so
  nothing shifts when the pointer arrives.
- **`group-focus-within` beside `group-hover`** — without it the button takes a
  tab stop while invisible, which is worse than not having it.
- **`max-md:opacity-100`** — Tailwind gates `hover:` and `group-hover:` behind
  `@media (hover: hover)`, so on a touch screen the reveal never fires at all.
  Below `md` the button is simply always there. Written as three variants that
  all set `100` over a base of `0`, which is order-independent; the `md:opacity-0`
  spelling depends on how Tailwind sorts two conflicting variants.

Two rules about the action itself:

**What is copied is decided in `lib/messageText.ts`, and it is the text parts
only.** Not reasoning, not tool arguments or results — those are evidence, kept
*inspectable* on screen and not what anyone wants pasted into a note. It is the
**markdown source**, because the plan is headings, tables and lists and every
plausible destination renders or shows markdown; reading `innerText` off the DOM
would flatten the table that carries the itinerary. Parts are joined on a blank
line, since a multi-step turn produces one text part per step.

**The confirmation is the button, not a toast.** `IconButton`'s single `label`
becomes the tooltip *and* the accessible name (§13.6), so flipping it to "Copied"
flips both and they cannot drift. A toast per copy announces something the user
did on purpose and stacks in a long conversation; a **failure** does get one,
because then nothing happened and the button cannot say so. The reachable failure
is a page served over plain HTTP from anything but `localhost`, where
`navigator.clipboard` is absent and the property access itself throws — which is
why the `try` wraps the access, not just the `await`.

The footer is withheld while the last message is still streaming, and withheld
entirely for a message with no text (a turn that only asked for an approval). An
action whose result depends on when you reached it is worse than one that arrives
a moment later.

### 14.11 A selection is driven by the data part; an approval by the tool part

The two human-control surfaces in this chat are mirror images, and the difference
is not a matter of taste — it is what each primitive actually does to the message.

| | `ApprovalCard` | `SelectionCard` |
|---|---|---|
| The question | *may I commit this?* | *which of these?* |
| Source | the **tool part** (`part.approval !== undefined`) | the **data part** (`data-tool-call-suspended`) |
| Survives a reload? | yes — the tool part is persisted | no — no `data-*` part survives a history read |
| Restored by | `withPendingApproval` correcting the tool part | `withPendingSelection` **recreating** the data part |
| Answered on | `POST /agent/chat/approval` | `POST /agent/chat/resume` |

An approval **mutates** the tool part to `approval-requested`, so one predicate
covers every state it passes through. A suspend mutates nothing: `ai@6`'s tool
part `state` union has no `suspended` member for anything to write, so the tool
call sits at `input-available` and the payload lives only on the data part.

**Both paths must produce the same part.** `withPendingSelection` synthesises a
`data-tool-call-suspended` part from `GET …/pending-selection`, so `MessagePart`
has one branch and the card one input, live and restored alike. Its `runId` is
the empty string, which is honest rather than a placeholder — the endpoint
returns none because nothing reads it back, verified live by answering a
rehydrated card successfully.

**A suspended tool call must be suppressed, and this is the part that bites.**
Nothing marks the tool part, so left alone it renders a `ToolCard` that is still
running *underneath the cards waiting for an answer*, and `activityPhase` reads
`input-available` as `"gathering"` and shimmers **"Gathering data…"** for as long
as the traveller takes to decide. That is the permanent-shimmer failure §14 was
already fixed for once (§4.8.104), reintroduced by a different route.
`features/chat/lib/suspendedParts.ts` is the one answer: `suspendedCalls(message)`
returns a `Map` of the calls a message has paused on, and **three** consumers ask
it — `MessagePart` suppresses the tool part, `activityPhase` skips it as it
already skips a gated call, and the card reads whether its choice went through.
Compute it **once per message**, never per part: both callers loop over the same
array.

**Answered state is read off the tool output, never held locally.** Resuming runs
the tool, so the continuation carries `tool-output-available` and its `selected`
option is the one the *server* confirmed — which need not be the one clicked, since
an option can go while the traveller decides. A local flag would show a confident
lie in exactly that case.

**Selecting and committing are separate.** A radio group buys keyboard
navigation; a resume spends a model turn, so an arrow key must not send one. The
traveller moves freely and commits with **Choose this**, and the answered card
says **Chosen** — the same word, because an action keeps its name through the
flow.

**The choice-card is `FieldLabel > Field`, not a hand-built surface.** Reading the
installed `ui/field.tsx` rather than the skill's summary is what found it:
`has-[>[data-slot=field]]:border` makes a `FieldLabel` wrapping a `Field` into a
bordered card, and `has-data-checked:bg-primary/5` highlights the chosen one.
"The chosen card stays marked" therefore needs **no conditional class of ours**.
A `cn()` ternary there would duplicate working CSS and break two styling rules.

**Fixtures come from the wire, never from a reading of the docs.**
`?stream=selection`, `-resume` and `-reload` replay
`transport/__fixtures__/selection-wire.json`, recorded by
`backend/test/selection-wire.e2e-spec.ts` with `RECORD_WIRE=1` — a mock model, the
real tool, the real `toAISdkStream`, so it costs no quota and reproduces. That
spec also *asserts* the shapes it records, so a backend change reddens there
rather than silently rotting a fixture here. §4.8.46 is why this rule exists.

### 14.12 A booking is an interval, and only the hold is loud

The bookings surface is the one screen in this project with no precedent to
follow, so the decisions behind it are recorded rather than left in the markup.

**The card's structure is the stay itself.** A booking is *an interval in a
place*, and the first version only stated that — "Nov 5, 2026 · 2 nights ·
2 guests" as a run of text with the price floating under it. It read as a form
field, and the reader had to reconstruct the interval from a date and a count. So
the middle of the card is the span: two dated anchors with the nights on the rule
between them, which is the vernacular of every ticket and confirmation and is
*true* rather than decorative. Same move as `TripCard`'s day strip — encode the
shape of the thing, do not describe it.

**Check-out is derived at the edge, never stored.** The API carries `checkIn` and
`nights`, which is the honest storage shape: two facts, with no third that can
drift out of step. `staySpan` converts once, where it is displayed, and does the
arithmetic **in UTC** — `checkIn` is a calendar day in the destination, and
reading it back in local time shows the 4th to a reader west of Greenwich.

**Exactly one thing on the page is accented: a hold counting down.** It is the
only state that changes while you look at it and the only one worth acting on
soon. Everything else — including `confirmed` — is a quiet badge. That was
settled by looking: `confirmed` was a solid `default` badge at first and pulled
harder than the ticking clock beside it, inverting the point.

**A countdown reaching zero refetches; it never relabels.** Expiry is not a
client-side fact — the server settles a lapsed hold *as it answers a read* and
writes the transition back — so a component that flipped its own label would
assert something nobody checked, and a browser clock a few seconds fast would
show a live, still-confirmable hold as gone. The client's whole job is to
*notice*; `useLapsedHoldRefresh` invalidates once for the page, and the status
shown afterwards is the server's. Past the deadline the row falls back to a plain
**Held** badge — what the server last said, and therefore the only thing certainly
true — which is also what stops it going blank if a server clock runs behind.

**One clock for the page.** `useNow` ticks a shared `Date` and every row derives
`expiresAt − now` during render. Not `useRetryCountdown`, which is imperative and
decrements a *duration*: that drifts, and comes back wrong from a backgrounded
tab. Not one timer per row either — N intervals and N re-render schedules for one
fact.

**The caveat is a full-width band above the page header.** Not an `Alert` — §14.9's
rule, whose reasoning is exactly why this shape works: something identical in
every state must not wear the costume of something that has just happened, or it
trains the reader past the one alert that matters. Above the title rather than in
the list, because it is true of the whole screen and belongs to its chrome.

**Grouping encodes something true.** `Active` and `Past` are a trip ahead and
history; the headings appear only when both groups have content, so one booking
does not get a section title it does not need.

**The nav entry is gated, the route is not.** `useAgentCapabilities().supply`
filters the sidebar item — with `SUPPLY_PROVIDER=off` the agent has no booking
tool and says so, and an entry would be a door to a room that is not there. The
*route* stays registered whatever the capability says, because a 404 would turn a
bookmark into a dead link while the page degrades correctly on its own.
