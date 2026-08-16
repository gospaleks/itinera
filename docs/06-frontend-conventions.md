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
  components/
    ui/           # shadcn/ui — CLI-owned, see §2.2
    forms/        # FormBase.tsx + fields/ + serverErrors.ts — see §10
    common/       # cross-feature shared components (AppShell, Brand, …)
    theme/        # ThemeProvider, ModeToggle
  hooks/          # ALSO CLI-owned — see §2.2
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
| **[verify at install]** that the scaffold's shadcn primitives match the ported D8 components | They match **exactly** — checked against the live `base-vega` registry sources before writing any code. `Field` takes `orientation`, `FieldError` takes `errors?: Array<{message?: string} \| undefined>`, `InputGroupButton` has a real `icon-xs` size, Base UI `Select.Value` takes `placeholder` and a `ReactNode \| ((value) => ReactNode)` child, `Checkbox` takes `onCheckedChange`. The port needed **no structural change** — only the Lucide→HugeIcons swap and one a11y fix. |
| The app has both a `/profile` and a `/settings` route | One page. The plan's own Design blueprint describes a *single* centred column holding "profile, travel preferences, security (change password)", so `/settings` had nothing of its own to show and put two sidebar entries on one destination. `settings` was removed from `appRoutes.ts` at stage 2. |
| `sonner` toasts are dismissed with `toast()` | Unrelated to sonner: in the Base UI generation `<Toaster>` **wraps its children** rather than sitting beside them — it *is* the provider. Rendering it as a sibling compiles and then silently drops every `toast.add()`. |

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
  wrappers: `InputField`, `PasswordInputField`, `SelectField`, `CheckboxField`.
  A new kind is added **by the same pattern** — never by dropping a `Controller`
  into a page.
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

## 11. Layout law (completed at stage 6)

*The Design blueprint in [`plans/04-frontend.md`](plans/04-frontend.md) is
carried here when the implementation stages have settled it. Stage 2 settled the
two frames below; the chat and trip screens are added by the stages that build
them.*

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
because it is the only way back to the navigation once the sidebar is
off-canvas. Deliberately not a route-to-title map: a chat's title is the
thread's, and it changes while the user is looking at it.

The sidebar's four zones are fixed by the blueprint — brand, **New chat** plus
nav, the scrolling thread list, the user menu in the footer. The thread-list zone
exists from stage 2 as a labelled placeholder rather than being added later, so
the sidebar's proportions are settled once.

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
  gate in `AuthProvider`, where what renders next is exactly what is being
  decided.

Neither is the default. Both appear in the shell for this reason: `UserMenu`
renders a skeleton row, `AuthProvider` renders a centred spinner.

A submitting button composes `Spinner` + `disabled`; there is no `isLoading`
prop on `Button` in this generation.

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
