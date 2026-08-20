# Plan 04 — Frontend

## Purpose

This plan defines how the Itinera frontend (`frontend/`, currently empty) is scaffolded and built into an end-to-end MVP that exercises every capability delivered in Phases 1–3: authenticated access, streaming agentic chat, human-in-the-loop (HITL) approval of write tools, transparent agent-step visibility, guardrail refusals, durable trips, and the versioned preferences profile. It is the single source of truth for the frontend's stack decisions, folder architecture, wire-contract handling, and stage-by-stage delivery, at the same register and rigor as `02-agent-core.md` and `03-mcp-integration.md`. Deployment is explicitly out of scope for this phase.

## Status & prerequisites

- **Status:** **COMPLETE — all six stages (stage 6 on 2026-08-20).** `frontend/`
  is built, runnable against the live backend, and carries a Vitest smoke suite.
  Read Stage 0's *Departures* block before trusting the pin table in §5 — four of
  its entries were wrong, including one dependency that must not be installed —
  and read every stage's *Departures* block before trusting its task list. This
  plan departed from itself often, and almost always because something installed
  disagreed with the documentation it was written from.
  [`docs/06-frontend-conventions.md`](../06-frontend-conventions.md) is now the
  authority for how the frontend is written; this plan is the record of why.
- **Phases 1–3:** COMPLETE. NestJS 11 / Express 5 / Node 24 backend; Mastra 1.x runtime (`@mastra/core@1.57.0`, `ai@6.0.244`, AI SDK v6 contract); 23 paths / 30 operations under `/api/v1`, documented in `openapi.json` and `docs/04-api-contract.md`; 687 backend specs.
- **Prerequisites for Stage 0:** backend runnable locally on `:3000`; `openapi.json` current; Node ≥ 22.22 (React Router v8's stated floor of Node.js ≥ 22.22.0 and React ≥ 19.2.7; Vite 7+ is required only for framework mode, which we do not use) — the repo's Node 24 satisfies this; the Mapbox token available for `.env`.
- **Independence:** `backend/` and `frontend/` are independent projects; there is no root `package.json`. All commands in this plan run inside `frontend/`.

## Scope

### Deliverables

1. A Vite + React 19 + TypeScript SPA scaffolded with the pinned shadcn preset command.
2. Tailwind CSS v4 with shadcn/ui CSS variables and a Vite-idiomatic dark-mode toggle.
3. An axios + TanStack Query data layer (default query function, per-hook mutations, single-flight refresh interceptor) plus a hand-written Zod schema layer per feature.
4. A reusable form architecture: `FormBase` (react-hook-form `Controller` over shadcn `Field` primitives) plus a minimal set of typed field components ported from the owner's prior project (Decision D8).
5. An `@ai-sdk/react` `useChat` chat integrated with a custom transport (Bearer auth, `X-Thread-Id` capture) and Vercel AI Elements UI.
6. Full HITL approval UX (approval card from both stream parts, continuation stream via the separate approval endpoint, mid-approval rehydration).
7. Trips (list/detail/timeline + Mapbox map), profile/preferences form, and all auth flows.
8. New doc `docs/06-frontend-conventions.md`; three agent skills installed and registered; a `frontend/README.md`.
9. A minimal Vitest smoke-test setup.
10. A recorded **Design blueprint** — layout, navigation, and thread-action placement — that bounds the UI's structure so implementation sessions do not drift, while deferring all pixel-level decisions to the `frontend-design` skill.

### Explicitly deferred

- Deployment / hosting / production CORS & cookie-domain configuration (repo owner's decision — addressed once the MVP demo exists).
- Comprehensive frontend test coverage (thesis contribution is MCP, not FE test breadth; backend carries 687 specs).
- i18n (project non-goal — English UI, English content only).
- Any generated OpenAPI client (owner decided: hand-written types + Zod).
- Offline/PWA, SSR/SSG (SPA only, non-framework mode).
- Field components beyond the initial set (`TextareaField`, `OtpField`, `DateTimeField` and any multi-select field) — added later **by the same D8 pattern**, when a feature needs them, not before. `DateTimeField` in particular would pull in `date-fns`, which is deferred with it (hard rule 1: no dependency without a consumer).

## Decisions settled by this plan

Each decision carries a one-paragraph thesis-defence rationale.

**D1 — Page-component naming: `*Page.tsx` (PascalCase suffix).** The owner delegated the choice between `*.page.tsx` and `*Page.tsx`. We adopt `LoginPage.tsx`, `ChatPage.tsx`, etc. The convention already fixed for the project is "component files in PascalCase"; `login.page.tsx` violates that (dotted lowercase), whereas `LoginPage.tsx` is a strict PascalCase filename that a reader immediately recognises as a routed page by its `Page` suffix. One rule, no exceptions, no lint carve-out — the least-surprise choice that keeps a single casing law across the tree.

**D2 — No global `defaultMutationFn`; mutations are per-hook `mutationFn` in dedicated files.** React Query maintainer Dominik "TkDodo" Dorfmeister, answering TanStack/query GitHub Discussion #8192 ("Default mutation function, POST, PATCH, etc", Oct 20 2024), confirms a global `defaultMutationFn` is possible but not idiomatic: asked whether a `defaultInsertFn`/`defaultUpdateFn` could exist, he answers "No because react-query isn't tied to http," adding that distinguishing PUT/PATCH/DELETE/POST is "up to you. You can pass it in as part of the variables, or you can set meta to contain that." A single global mutation function cannot cleanly express those verbs against different endpoints, and its one endorsed use (resuming persisted offline mutations) does not apply to Itinera. We therefore keep the owner's mandated per-hook structure (`features/trips/hooks/useCreateTrip.ts` etc.), each hook owning its `mutationFn` (typed axios call), `onSuccess` invalidation, and error mapping. This is symmetrical with the backend's explicit-handler philosophy and keeps every write auditable in one file.

**D3 — Auth state: module-level token holder + React Context; NOT Zustand.** The access token must be read *synchronously by non-React code* (the axios request interceptor and the chat transport's custom `fetch`). A plain module-level holder (`src/lib/authToken.ts`: `let accessToken; getToken(); setToken(); clearToken()`) satisfies that cleanly; a thin React Context (`AuthProvider`) exposes reactive login/logout status and the current user to components. Zustand would add a new dependency whose only advantage here — reactive cross-component subscription — is already met by Context, and the project's hard rule requires recorded rationale for every dependency. Rejecting Zustand keeps the dependency budget honest without losing anything. The token lives in memory only, never `localStorage` (backend mandate); identity survives reload via boot-time `POST /auth/refresh` → `GET /users/me`.

**D4 — Map: `react-map-gl` (vis.gl) over Mapbox GL JS v3, not hand-rolled `useEffect`.** `react-map-gl` is the maintained React wrapper for Mapbox GL JS; its `react-map-gl/mapbox` entry point requires `mapbox-gl >= 3.5.0`, the current published version is 8.1.2, and the v8.1 line (Oct 2025) rewrote the Mapbox GL wrapper to use `Proxy` for improved camera synchronization — it supports Mapbox GL v3 and React 19 and exposes a declarative `<Map>`, `<Marker>`, `<Source>`/`<Layer>` API. Hand-rolling `mapbox-gl` in `useEffect` would re-implement camera/lifecycle sync that the wrapper already solves and would fight React 19's effect semantics. The itinerary document already carries lat/lon per item, so the map is pure render-from-data (markers + a day route line); lazy-loading it keeps it off the chat bundle. Map loads count against the Mapbox free tier — acceptable for a thesis demo.

**D5 — API types are hand-written TypeScript + Zod per feature.** Per the owner and the backend's "validation at the boundary with Zod" philosophy, each feature owns `features/<feature>/api/schemas.ts` (Zod schemas + `z.infer` types). We *parse* critical/high-value responses (auth payloads, trips, preferences, the error envelope) and stay pragmatic elsewhere (list endpoints may be typed without runtime parse). This mirrors the server's boundary-validation stance client-side where it earns its place, and keeps the type surface readable and reviewable rather than a generated blob.

**D6 — Routing: React Router v8 in data mode (`createBrowserRouter`), SPA/non-framework.** We use the current major with `createBrowserRouter` + `RouterProvider`, a `ProtectedRoute` layout route rendering `<Outlet/>` (redirects to `/login` with `state.from`), and lazy route splitting so auth, chat, and trips load independently.

**D7 — Streaming auth: shared module token store + a pre-flight/401-aware transport `fetch`.** The chat endpoint uses `fetch` (not axios, not `EventSource`) so the Bearer token stays in the `Authorization` header and out of URLs. Because a failure *after* the stream starts has no error envelope, a 401 must be resolved *before* the stream begins: the transport's custom `fetch` reads the shared token, and on a pre-stream 401 triggers the same single-flight refresh used by axios, then retries once.

**D8 — Form architecture: react-hook-form + shadcn `Field` primitives behind a `FormBase` wrapper, with a minimal set of typed field components.** Every form in the application is built from react-hook-form (RHF) with `zodResolver` and rendered through shadcn/ui — never a hand-rolled `<form>` with ad-hoc labels and error text. The mechanism is a set of components the repository owner already built and proved in a prior project, ported into `src/components/forms/`:

- **`FormBase`** is the core (named export; every field uses it). It is a generic wrapper around RHF's `Controller` that renders the shadcn **`Field` family** (`Field`, `FieldContent`, `FieldLabel`, `FieldDescription`, `FieldError`), injects `id` and `aria-invalid` into the control via a render-prop, sets `data-invalid` on the `Field`, and supports `horizontal` and `controlFirst` layout flags (used by checkbox-style fields where the control precedes the label). Its `FormControlProps` / `FormControlFunc<ExtraProps>` types keep every field fully generic over `TFieldValues`/`TName`/`TTransformedValues`, so field usage is type-safe against the form's Zod-inferred shape with no casts.
- **Field components** are thin typed wrappers (default exports): the initial set for this phase is **`InputField`**, **`PasswordInputField`** (shadcn `InputGroup` + visibility toggle button), **`SelectField`** (shadcn `Select` with `placeholder`/`renderValue` and pass-through `selectProps`/`triggerProps`/`contentProps`), and **`CheckboxField`** (`controlFirst horizontal` layout). `TextareaField`, `OtpField`, `DateTimeField` and any multi-select field are **deferred** and added by the same pattern when a feature needs them.

**Rationale:** the pattern makes every form-bearing component read as *schema + `useForm` + a declarative list of fields* — no per-field `Controller` boilerplate, no duplicated label/error/aria wiring, and one place where accessibility and invalid-state styling are decided. It is the client-side mirror of the backend's "validation at the boundary with Zod": the Zod schema is the single source of the form's shape, RHF enforces it at input time, and the field layer is pure presentation. Porting proven components is also the honest cost decision — the pattern is already debugged, and the thesis gains a consistent, defensible form story across auth, preferences, and trips.

**Two adaptation notes, recorded so they are not rediscovered:** (a) the ported components use **Lucide** icons (`EyeIcon`, `CalendarIcon`, …) while this project's scaffold preset ships **HugeIcons** — swap icons during the port (or incrementally; it is a cosmetic seam, not a structural one); (b) the components target the **current shadcn registry generation** — the `Field` family, `InputGroup`, and Base-UI-style `render` props — **[verify at install]** that the `b1Z6BvbGa` preset scaffold produces that same generation (`npx shadcn@latest add field input-group select checkbox input`), and adjust imports if the generated primitives differ.

## Key API facts verified (current as of August 2026)

> **Stage 0 has now installed these. Read its *Departures* block first.** The
> table below is research done before installing; four entries proved wrong —
> `sonner` (wrong primitive base), `zod` (resolves to v3 unless asked for v4), the
> AI SDK tags (both halves of the pair now default to the v7 line), and the stated
> reason for the dev proxy. The as-installed versions are in
> [`02-tech-stack.md`](../02-tech-stack.md) §7, which is the authority.

**Package pins** (`[verify at install]` where the exact patch cannot be confirmed without installing):

| Package | Pin | Notes |
|---|---|---|
| `ai` | `^6` (backend is `6.0.244`) | Import `DefaultChatTransport`, `readUIMessageStream`, types from here. |
| `@ai-sdk/react` | `^3` (latest v6-line tag `3.0.246`, published under the `ai-v6` dist-tag Aug 6 2026) | **Pair rule:** ai v6 ↔ @ai-sdk/react v3 (ai v7 ↔ @ai-sdk/react v4). The npm `latest` tag now points at `@ai-sdk/react` **4.0.58**, which targets ai v7 — do NOT install it; it would skew against the `6.0.244` backend. |
| `@tanstack/react-query` | `5.101.4` (current npm release) | React Query stays on the v5 line; there is no React Query v6 (only Solid Query v6 betas exist). |
| `@tanstack/react-query-devtools` | `5.101.4` | dev only |
| `axios` | latest 1.x `[verify at install]` | |
| `react-router` | `^8` (v8.0.0 shipped June 17 2026; current v8.2.0, July 2026) | **[API DRIFT]** — see below. |
| `react-map-gl` | `^8.1` (current 8.1.2) | import from `react-map-gl/mapbox`; requires `mapbox-gl >= 3.5.0` peer. |
| `mapbox-gl` | `^3` (≥ 3.5.0) `[verify at install]` | v3; requires its CSS import. |
| `react-hook-form` | `7.66.1` `[verify at install]` | |
| `@hookform/resolvers` | `5.2.2` `[verify at install]` | Supports Zod 4. |
| `zod` | `^4` (match backend Zod 4) | |
| `ai-elements` CLI | `@latest` | installer, not a runtime dep |
| `sonner` | latest `[verify at install]` | toasts (shadcn's recommended toast) |

**[API DRIFT] React Router package name.** The owner's brief says `react-router-dom`. Per the official React Router v8 announcement (dated 2026-06-17), **v8.0.0 shipped June 17 2026, with v8.2.0 the current release as of July 2026**; v8 is ESM-only, **removes the `react-router-dom` package entirely** (it was consolidated into a single `react-router` package as of v7 in Nov 2024), and marks React Router v6 and Remix v2 End-of-Life. Install `react-router` and import `createBrowserRouter`, `RouterProvider`, `Navigate`, `Outlet`, `useNavigate`, etc. from `react-router`. Version floors: Node.js ≥ 22.22.0, React ≥ 19.2.7 (Vite 7+ is required for framework mode only). We use **data mode**, not framework mode, so the Vite-7 floor does not bind us, but we should be on a current Vite/React regardless. *Rationale for the plan: record `react-router` as the install target and treat "react-router-dom" as the historical name.*

**[API DRIFT] shadcn agent-skill source.** The owner's brief lists `https://github.com/shadcn/ui`. The correct repository is **`shadcn-ui/ui`**, and the official shadcn skill ships with shadcn CLI v4 at `skills/shadcn/SKILL.md`. Install with `npx skills add https://github.com/shadcn-ui/ui --skill shadcn`. The skill's own rule matches the owner's workflow: search the registry first, own the source, never fetch raw files from GitHub, always use the CLI.

**shadcn registry components the form layer needs** `[verify at install]`: `field` (the `Field`/`FieldContent`/`FieldLabel`/`FieldDescription`/`FieldError` family), `input`, `input-group` (for `PasswordInputField`), `select`, `checkbox` — all installed via the shadcn CLI, source-owned, not runtime dependencies. The ported field components import exactly these paths (`@/components/ui/field`, `@/components/ui/input-group`, …).

**AI SDK v6 client contract (verified against ai-sdk.dev):**

- `useChat({ transport, messages, onData, onError, onFinish, sendAutomaticallyWhen })` — v5+ is transport-based; `headers`/`body`/`credentials` are no longer top-level hook options, they live on `DefaultChatTransport` or per-`sendMessage`.
- `DefaultChatTransport({ api, headers, credentials, fetch, prepareSendMessagesRequest })`. `headers` may be a function (for a fresh Bearer). `fetch` is a `FetchFunction` `(input, init) => Promise<Response>` explicitly usable "as a middleware to intercept requests" and responses — this is how we read `X-Thread-Id` (read headers only; never consume the body the SDK needs, `.clone()` if you must).
- Message `parts` union: `text`, `reasoning`, `tool-<NAME>` (typed tool parts with `state`), `data-<NAME>` (custom data parts), and approval parts. A tool-approval-requested part carries `approval = { id, approved?, reason?, isAutomatic? }`; `approval.approved === undefined` is the only state in which a response is callable.
- `addToolApprovalResponse({ id, approved, reason? })` — **mutates local UI state only; it does not itself POST anywhere.** The subsequent request is a normal `sendMessage()` driven by `sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses`, going to the transport's `api`. (See Stage 4 for how Itinera redirects it to the separate approval endpoint.)
- **Transient data parts are delivered ONLY via the `onData` callback and never appear in `message.parts`** (they are not added to history). This is the correct channel for `data-agent-step`. Type-safety for transient parts still requires declaring them in the custom `UIMessage` `DATA_PARTS` type parameter.
- `readUIMessageStream({ message, stream })` + `setMessages` allow manual consumption/merge outside the built-in flow (Stage 4 fallback).
- `prepareSendMessagesRequest` can return `{ api, body, headers, credentials }` and thereby **override the target URL per request** — the documented building block for the approval-continuation redirect.
- Stop/abort: `stop()`; unmount aborts the fetch, which the backend treats as a cancel.

**Wire contract the frontend must honour** (from `docs/04-api-contract.md` / `CLAUDE.md §4.7`): all 17 points from the brief are load-bearing and encoded in Stages 3–5 below. Key ones: `X-Thread-Id` is a *response header* set before the body and is *withheld* on a refused conversation-start; a guardrail refusal is `text` + `data-tripwire` with `finishReason: "other"` and is not persisted; a HITL approval is `tool-approval-request` + `data-tool-call-approval` (two parts, one event); answering is a second request to `POST /agent/chat/approval` `{ threadId, approved, toolCallId? }` (never `runId`); `GET /agent/threads/{id}/pending-approval` rehydrates a mid-approval reload; `data-agent-step` progress is transient; message history at `GET /agent/threads/{id}/messages?page=&perPage=` is **backwards-paginated (page 0 = newest), oldest-first within a page**, the only paginated endpoint; the error envelope is `{ statusCode, errorCode, message, details? }` **[verify at install against the uploaded `openapi.json`]** except health probes and mid-stream failures (no envelope after the stream begins); every route can return 429 + `Retry-After`; chat and approval are 10/min each.

**Preferences fields** (profile form, `[verify at install against openapi.json]`): `homeCity`, `budgetTier` (`budget|mid|comfort`), `currency`, `interests` (enum array), `pace`, `mornings`, `dietary`, `accommodationType`, `mobility`, `avoid`. Closed versioned document; absence is `null`, never an absent field; changes take effect on the next agent turn automatically (server-injected).

**Identity is never client-supplied.** No endpoint takes a `userId`; the JWT carries identity; `save_trip`/approval find the suspended run from the JWT. The frontend never sends `userId` anywhere — verified against the operation list.

## Stages

### Stage 0 — Cleanup, scaffold & baseline

**Goal:** Reconcile Phase-3 docs into Phase-4 readiness and stand up a runnable, styled, empty-but-wired SPA.

**Tasks:**
- Register Plan 04 in `CLAUDE.md §4`; verify `openapi.json` freshness against the running backend; fix any stale Phase-3 doc references.
- Install the three agent skills (with the §2 normalisation from `docs/07-agent-skills.md`):
  - `npx skills add https://github.com/anthropics/skills --skill frontend-design`
  - `npx skills add https://github.com/shadcn-ui/ui --skill shadcn` **[corrected source]**
  - `npx skills add https://github.com/vercel-labs/agent-skills --skill vercel-react-best-practices`
- Scaffold with the pinned command (run inside `frontend/`): `npx shadcn@latest init --preset b1Z6BvbGa --template vite --pointer`.
- Add Tailwind v4 + shadcn CSS variables; confirm `bg-background`/`text-foreground` tokens resolve; add the `.dark` class strategy on `<html>`.
- Base config: path alias `@/*`; ESLint + Prettier (stance: lint on, format on save, no heavy custom rules); `.env` with `VITE_API_URL` and `VITE_MAPBOX_TOKEN`; Vite dev proxy `/api/v1 → http://localhost:3000` with `changeOrigin: true` so the refresh cookie is same-origin in dev (no CORS). Production proxy/CORS is out of scope.
- Create the folder skeleton (see Architecture below) and the initial `docs/06-frontend-conventions.md`.
- Install core deps and record each in the dependency table.

**Files:** `frontend/` (new), `components.json`, `vite.config.ts`, `tsconfig*.json`, `.env.example`, `src/index.css`, `docs/06-frontend-conventions.md`, `CLAUDE.md`, `docs/07-agent-skills.md`.

**Settles for later stages:** the folder law, the alias, the proxy, and the theming tokens every subsequent component relies on.

**Definition of Done:**
- [x] `npm run dev` serves a themed blank shell; light/dark toggle flips `.dark` on `<html>`.
- [x] Three skills installed and registered in `docs/07-agent-skills.md` **§3** (the task said §5, which is the *planned* list — installing them is what moves them out of it).
- [x] Dev proxy forwards `/api/v1/*` to `:3000` with cookies intact.
- [x] Plan 04 registered in `CLAUDE.md §4`; `openapi.json` confirmed current.

**Verified, 2026-08-16.** `npm run typecheck`, `npm run lint` and `npm run build`
all pass. `curl http://localhost:5173/api/v1/health/live` answers **200** through
the proxy, and Vite transforms `/src/main.tsx` with every import resolving, so the
module graph is sound at runtime and not merely at compile time. `openapi.json`
was re-exported against the running backend after `npm run db:migrate` and
produced **no diff** — still 23 paths / 30 operations.

*One honest gap:* the theme toggle is verified by build and by reading
`ThemeProvider`'s `root.classList.add(resolvedTheme)` path, not by a click in a
browser — there is no browser automation in this repository and adding one for a
single assertion was not worth a dependency. The provider is the scaffold's own.

**Departures from this plan, and corrections to it.** Stage 0 is the stage that
turns §5's pin table from research into fact, and four of its entries were wrong.
Each is recorded in `CLAUDE.md` §4.8 and in
[`06-frontend-conventions.md`](../06-frontend-conventions.md) §7.

1. **`sonner` is wrong for this scaffold and is not installed.** The dependency
   table calls it "shadcn's recommended toast". That holds for Radix and React
   Aria projects; this preset resolves to the **Base UI** generation
   (`components.json` → `"style": "base-vega"`, `"base": "base"`,
   `@base-ui/react`), and the shadcn skill's own rule is that Base UI projects use
   the registry **`toast`** component — which wraps `@base-ui/react/toast` and
   exports `Toaster`, `toast`, `useToastManager` with no third-party package.
   Verified against the live registry item. `sonner` was installed and removed the
   same day. **Strike the `sonner` row from the dependency table.**
2. **`zod` must be requested as `zod@^4` explicitly.** `npm install zod` alongside
   `ai@6` resolved to **3.25.76**: the `@ai-sdk/*` packages declare
   `peer zod@"^3.25.76 || ^4.1.8"` and npm takes the lowest satisfying version.
   Nothing errors, which is what makes it dangerous. Now **4.4.3**, identical to
   the backend.
3. **The AI SDK pins moved and the `latest` trap is worse than §5 states.** §5
   warns that `@ai-sdk/react@latest` is 4.0.58; it is now **4.0.69**, and
   `ai@latest` is **7.0.66** — so *both* halves of the pair now default wrong,
   not just one. The v6 line is behind the `ai-v6` dist-tag: installed `ai@6`
   (**6.0.256**) and `@ai-sdk/react@3` (**3.0.259**). Two other pins drifted
   upward harmlessly: `react-hook-form` 7.85.0 (plan said 7.66.1),
   `@hookform/resolvers` 5.9.0 (plan said 5.2.2), `react-router` 8.3.0 (plan said
   8.2.0), `axios` 1.19.0.
4. **The dev proxy's stated rationale is wrong, though the proxy is right.** The
   plan says it keeps the refresh cookie same-origin. That cookie is
   `sameSite: 'strict'`, and a *site* excludes the port, so `localhost:5173` and
   `localhost:3000` are the same site and it travels either way; `CORS_ORIGINS`
   already lists the Vite origin. The **real** reason is `X-Thread-Id`: the
   backend's `enableCors()` sets no `exposedHeaders`, verified by request, so
   cross-origin `res.headers.get('X-Thread-Id')` would be `null` silently and
   Stage 3's whole thread-capture contract would break looking like a bug. This
   also becomes a deployment constraint — one origin, or add the expose header.
5. **The scaffold command needs `--name frontend`.** §5's form assumes the shell
   is already inside the target directory; `init` creates a project only when
   `--name` is given. `--pointer` *does* exist on CLI 4.18.0 despite being absent
   from the shadcn skill's `cli.md` flag table.
6. **`components/ai-elements/` and `stores/` were not created.** The first because
   shadcn now ships its own chat primitives and Stage 3 must choose (see the
   research note below); the second because D3 rules a store out and an empty
   directory would imply otherwise.
7. **The scaffold ships one lint error against its own component.**
   `react-refresh/only-export-components` fails `ui/button.tsx`, and will fail
   every shadcn component, because they all export their `cva` variants. The rule
   is disabled for `src/components/ui/**` alone.

**Research carried into later stages** (raised by the repository owner during
stage 0; recorded here rather than acted on, because neither belongs to stage 0):

- **`@shadcn/helpers/ai-sdk`** (`createChat()`, `user()`, `assistant()`,
  `writer.tool()`, `transport()` with `delayMs`/`fallback`, and a
  `needsApproval: true` option) is a **scripted transport for building chat UI
  without a model**, not a production transport — it does not replace
  `DefaultChatTransport` against `/api/v1/agent/chat`. That makes it valuable
  rather than irrelevant: the chat model's free tier is **5 requests a minute and
  20 a day** (`CLAUDE.md` §4.6.50), and Stages 3–4 need to iterate on streaming
  parts, tool cards and the approval card many times over. Building that UI
  against a scripted stream and switching to the real transport at the end is the
  obvious move. **Stage 3 must verify** the reading above against the installed
  package before depending on it, and must confirm it does not constrain
  `prepareSendMessagesRequest`, which Stage 4's endpoint override needs.
- **`Questionnaire`** (`Questionnaire.Root`/`Item`/`Choices`/`Choice`/`Input`/
  `Progress`/`Previous`/`Skip`/`Next`/`Submit`, answers read via `FormData`,
  per-item `onStatusChange` reporting `unanswered`/`answered`/`skipped`) is
  documented as suiting "agent clarification prompts". It is **not** the right
  component for the HITL gate — that is a binary approve/decline over a proposed
  `args` payload, which is a confirmation, not a questionnaire. Where it does fit
  is **Stage 5's travel-preferences intake**: ten closed fields that currently
  plan to be one long form would read far better as a guided one-question-at-a-time
  flow, and `skipped` maps cleanly onto the preferences document's "unset is
  `null`" rule. Stage 5 decides; it is an alternative to the D8 form for that one
  screen, not a replacement for the D8 layer.
- **The wordmark placeholder is already a single seam.**
  `src/components/common/Brand.tsx` renders the text "Itinera" and is the only
  place permitted to; every screen renders `<Brand />`, so dropping in a logo
  asset later is a one-file edit.

### Stage 1 — API foundation

**Goal:** A typed, resilient data layer shared by every non-chat request and by the chat transport's auth.

**Tasks:**
- `src/lib/authToken.ts`: module-level token holder (`getToken/setToken/clearToken`).
- `src/lib/axios.ts`: instance with `baseURL = VITE_API_URL`, `withCredentials: true`; request interceptor attaches `Authorization: Bearer <token>`; response interceptor implements **single-flight refresh**: on 401 (and not already retried), if a refresh is in flight, queue the request on the shared promise; else set `isRefreshing`, `POST /auth/refresh`, on success update the token holder and flush the queue, on failure `clearToken()` + redirect to `/login`. The refresh request itself is flagged to avoid infinite loops.
- `src/lib/queryClient.ts`: `QueryClient` with a **`defaultQueryFn`** adapted from the TanStack docs — `queryKey[0]` is the URL path, `queryKey[1]` (optional) is a params object: `const [path, params] = queryKey; const { data } = await api.get(path, { params }); return data;`. Sensible `staleTime`, `retry` (no retry on 4xx).
- `src/lib/errors.ts` + a shared Zod `errorEnvelopeSchema` (`{ statusCode, errorCode, message, details? }`); a helper that narrows axios errors to the envelope and a fallback for envelope-less failures.
- Query-key conventions doc section: `['/trips']`, `['/trips/:id']`, `['/agent/threads']`, `['/users/me/preferences']`, etc.

**Files:** `src/lib/{authToken,axios,queryClient,errors}.ts`, `src/app/providers.tsx` (QueryClientProvider), conventions doc update.

**Settles for later stages:** every `useQuery` needs only a key; every mutation hook imports `api`; the transport imports `authToken` + the refresh routine.

**Definition of Done:**
- [x] Concurrent 401s trigger exactly one `POST /auth/refresh`; all retried after.
- [x] Refresh failure clears token and ~~redirects to `/login`~~ fires the session-expired handler (the redirect is stage 2's — see departure 3).
- [x] `useQuery({ queryKey: apiRoutes.agent.status() })` returns data with no explicit `queryFn`.
- [x] Error envelope parsed via Zod; envelope-less errors handled without throwing on `.details`.

**Verified, 2026-08-16**, against the running backend with a throwaway harness
that loaded the real modules through Vite's `ssrLoadModule` and was deleted
afterwards. It is **not** a test suite — Vitest stays deferred to stage 6 — but
the first DoD item cannot be established by reading code, and the failure it
guards against costs a user their session rather than a request.

Measured, counting distinct `POST /auth/refresh` request ids in the backend log:

| | refresh calls | outcome of 4 concurrent 401s |
|---|---|---|
| single-flight **enabled** | **1** | 4 × 200, session intact |
| single-flight **disabled** (negative control) | **4** | 1 × 200, **3 × `INVALID_REFRESH_TOKEN`** |

The negative control was run deliberately, because the first version of this
measurement passed while measuring nothing: it read the log through the Bash
path `/tmp/backend.log`, which Node on Windows resolves to `D:\tmp\...`, so both
reads threw, both returned a `-1` sentinel, and the delta was a healthy-looking
`0`. A check that cannot fail is not a check — the guard was removed and the
measurement made to go red before its green was believed.

Also verified: a wrong-password 401 triggers no refresh; a dead backend
normalises to a `NETWORK` `ApiError` with `.details` safely `undefined`; and the
session-expired handler fires exactly once, clearing the token.

`npm run typecheck`, `npm run lint` and `npm run build` pass in `frontend/`. The
backend suite is **687 green — 491 unit + 196 e2e**, unchanged by the one
backend edit (departure 7), which no test covers and which was therefore
verified on the wire instead.

**Departures from this plan, and corrections to it.**

1. **The error envelope is not what this plan says.** It is `code`, not
   `errorCode`, and it carries `timestamp`, `path` and `requestId?` besides
   (`backend/src/common/exceptions/error-codes.ts:36-45`). A Zod schema written
   from this plan would have rejected every error the backend sends. `openapi.json`
   cannot settle it either way — every `>= 400` response there is
   description-only with no schema.
2. **The query-key shape had to change.** `queryKey[0]`-as-URL with
   `['/trips/:id']` cannot work: `:id` is a literal, and `['/trips']` is not an
   array-prefix of `['/trips/abc']`, so prefix invalidation would silently miss
   every detail query. Keys are now path segments, and they come from a registry
   (departure 4).
3. **"Redirect to `/login`" moved out of the interceptor.** Stage 1 has no
   router, and `window.location` would hard-navigate and discard SPA state. The
   interceptor calls a registered `onSessionExpired` handler; stage 2's
   `AuthProvider` registers one and `ProtectedRoute` redirects.
4. **New law, at the repository owner's instruction: no path literals.** Every
   API path lives in `src/config/apiRoutes.ts` and every app route in
   `src/config/appRoutes.ts`, grouped by feature. Because a query key *is* a
   path, one registry serves as both the URL source and the query-key factory.
   `src/env.ts` moved to `src/config/env.ts` to join them.
5. **The refresh lives in `src/lib/session.ts`, not in the interceptor**, and it
   uses its own interceptor-free axios instance rather than this plan's
   "flag the refresh request". A separate client makes recursion structurally
   impossible instead of conditionally avoided, and D7 requires stage 3's chat
   transport to call the *same* single-flight function — two implementations
   would be two racers, which is the exact hazard.
6. **No proactive refresh**, though `expiresIn` (900 s) invites one: a timer plus
   the reactive path is a second trigger that can race the first.
7. **One backend change**, agreed with the owner: `exposedHeaders` on
   `enableCors`. Not an endpoint, so not a breach of this plan's out-of-scope
   list, and it closes the gap that hides `X-Thread-Id`, `Retry-After`,
   `X-Request-Id` and `X-RateLimit-*` from any cross-origin client.
8. **`npm run typecheck` was a no-op** and is fixed. The scaffold ships
   `tsc --noEmit`, which resolves `tsconfig.json` — a solution-style file with
   `"files": []` — and therefore compiles nothing and always exits 0. It is now
   `tsc -b`. The first real type error in this stage was caught by `npm run
   build`, not by the script whose entire job it was.
9. **The preferences document has eleven fields, not ten** — this plan's list
   omits `homeAirport` (`/^[A-Z]{3}$/`, upper-cased at the boundary). Recorded
   now so stage 5's form is built against the real shape.

### Stage 2 — Auth feature, form layer & app shell

**Goal:** The D8 form architecture in place, all auth flows, protected routing, boot-time session restore, and the themed layout.

**Tasks:**
- **Port the D8 form layer** into `src/components/forms/`: `FormBase.tsx` (named export, core), then `fields/InputField.tsx`, `fields/PasswordInputField.tsx`, `fields/SelectField.tsx`, `fields/CheckboxField.tsx` (default exports). Prerequisite shadcn components via CLI: `field`, `input`, `input-group`, `select`, `checkbox`. Swap Lucide icons for HugeIcons during the port (the preset's icon library); `[verify at install]` that the generated `Field`/`InputGroup` primitives match the ported imports and adjust if the registry generation differs. Record the pattern in `docs/06-frontend-conventions.md` ("every form = Zod schema + `useForm` + D8 fields; new field kinds are added by the same pattern, never inline `Controller`s in pages").
- `AuthProvider` (Context) wrapping the module token holder; exposes `user`, `status`, `login/logout/logoutAll`.
- Boot sequence: on app mount, attempt `POST /auth/refresh`; on success `GET /users/me` (read `emailVerified` here — it is NOT in the token) and hydrate; on failure render as logged-out.
- Pages: `LoginPage`, `RegisterPage`, `VerifyEmailPage` (token from the email link → `POST /auth/verify-email`), `ForgotPasswordPage`, `ResetPasswordPage`; `ChangePassword` lives in settings. **All built on the D8 fields** — `InputField` (email), `PasswordInputField` (password/confirm), with `zodResolver` over `features/auth/api/schemas.ts`.
- `ProtectedRoute` layout route (`<Outlet/>`, redirect to `/login` with `state.from`); `createBrowserRouter` tree with lazy chunks.
- App shell **per the Design blueprint**: shadcn `sidebar` (brand, New chat, nav, thread-list zone placeholder, footer user menu with theme toggle and logout / logout-all), slim header, a non-blocking "verify your email" banner for unverified users; `frontend-design` skill consulted before styling.

**Files:** `src/components/forms/**`, `src/features/auth/**`, `src/app/{router,providers}.tsx`, `src/components/common/AppShell.tsx`, `src/components/theme/*`.

**Settles for later stages:** authenticated context, redirect law, the shell every page renders into, and **the form pattern Stages 4–5 reuse** (preferences form, trip forms, approval-adjacent inputs).

**Definition of Done:**
- [x] `FormBase` + the four initial fields compile against the scaffold's shadcn primitives and render label/description/error with correct `aria-invalid`/`data-invalid` wiring.
- [x] Auth pages contain no inline `Controller` — only D8 fields over Zod schemas.
- [x] Reload while logged in restores session via refresh → `/users/me`.
- [x] Unauthenticated access to a protected route redirects to `/login` and returns after login.
- [x] Register → (optional) verify → login → logout and logout-all all work end-to-end.
- [x] Unverified users see a dismissible, non-blocking verify prompt.

**What the ticks rest on.**
`npm run typecheck`, `npm run lint` and `npm run build` all pass, and the auth
flows were driven against the **live backend** by a script that runs the real
`features/auth/api/schemas.ts` module over real responses — register, `/users/me`,
login with a deliberately messy email, refresh, verify-email, a replayed
verification link, a wrong password, a validation failure, forgot-password for
both a real and an unknown address, reset-password, sign-in with the new
password, logout, logout-all, and a negative control proving the schemas can
still reject. 17 checks, all green on 2026-08-16, plus a separate pass confirming
`logout-all` → 204, a subsequent refresh → 401, and the access token **still
valid** afterwards (ADR-0001, which is why the UI's copy says "no device can
renew its session" rather than "all sessions ended").

**The last three boxes were verified by the repository owner in a browser, by
hand, on 2026-08-16** — the boot gate on reload, the redirect law including the
`state.from` return, and the verify banner. They are ticked on that evidence and
nothing stronger: no browser automation exists in this project, and Playwright
would be a new dependency for a stage that otherwise adds none. **Nothing here is
covered by an automated test**, which is a decision (stage 6 ships a Vitest smoke
suite) rather than an oversight — but it means a regression in any of the three
will be found by a person, not by a run.

**Departures from this plan:**

1. **The `[verify at install]` on the D8 port discharged clean.** The ported
   components match the `base-vega` generation exactly — `Field`'s `orientation`,
   `FieldError`'s `errors` array, `InputGroupButton`'s `icon-xs`, Base UI
   `Select.Value`'s `placeholder`, `Checkbox`'s `onCheckedChange` — all checked
   against the live registry JSON *before* any code was written. **No structural
   adaptation was needed**, only the icon swap this plan already anticipated and
   one a11y fix it did not: `PasswordInputField` carried `aria-label="Password"`,
   which overrides the `FieldLabel` `FormBase` renders and would have made every
   password field announce "Password" instead of "Confirm new password".
2. **`/settings` is gone.** This plan's route list and its Design blueprint
   disagreed: the blueprint describes one centred column holding "profile, travel
   preferences, security (change password)". `settings` was removed from
   `appRoutes.ts`; **change-password moves to stage 5** with the rest of that page.
3. **`sonner`'s replacement is a wrapper, not a sibling.** In the Base UI
   generation `<Toaster>` **wraps its children** — it is the provider. Rendering
   it beside them compiles and then silently drops every toast.
4. **The generated `ui/spinner.tsx` does not compile as shipped** and carries a
   labelled local edit; see `06-frontend-conventions.md` §2.2.
5. **`BlockUI` was specified and deliberately not built** — two query-driven
   surfaces is not repetition. Stage 3 has five and introduces it there
   (`06-frontend-conventions.md` §13.4).
6. **Zero npm dependencies were added.** Every shadcn component is source, and
   all of them resolve against the already-installed `@base-ui/react`.

### Stage 3 — Chat core

**Goal:** Streaming chat with thread management, history, AI Elements rendering, and robust stream-failure handling.

**Tasks:**
- `useChat` wired to a **custom transport**. Design (settled):
  - `DefaultChatTransport({ api: '/api/v1/agent/chat', credentials: 'include', headers: () => ({ Authorization: 'Bearer ' + getToken() }), fetch: authThreadFetch, prepareSendMessagesRequest })`.
  - `authThreadFetch` wraps global `fetch`: pre-flight — if no token, refresh first; call fetch; on a **pre-stream 401** run the single-flight refresh and retry once (must happen before the body streams, since there is no post-stream envelope); on success read `res.headers.get('X-Thread-Id')` and, when present, store it as the active thread id; return the untouched `Response` to the SDK (read headers only — never consume the body).
  - `prepareSendMessagesRequest` sends `{ message: <lastUserText>, threadId? }` to match the backend body contract (1–4000 char trimmed message + optional `threadId`), sending only the latest user turn (server owns history).
- Chat screen composition **per the Design blueprint**: centred reading column, header with the open thread's title + rename/delete actions, pinned composer with stop/countdown states.
- Thread sidebar **per the Design blueprint**: `GET /agent/threads` (unpaginated) → list; `title === null` renders a "New conversation" placeholder; row `⋯` menu carries **Rename** (dialog, D8 `InputField`, notes the auto-title opt-out) and **Delete** (`AlertDialog` confirm — irreversible); `POST /agent/threads` (omit `title` to keep auto-naming; supplying a title opts out permanently); `PATCH /agent/threads/{id}` rename; `DELETE` → 204. After a turn completes, refetch the thread list (auto-titles land a second or two later).
- **`X-Thread-Id` handling:** capture from the response header via `authThreadFetch`; send as `threadId` next turn. A refused conversation-start withholds the header — do NOT create a sidebar entry from such a turn; the next message starts with no `threadId`.
- Message rendering via AI Elements: `Conversation`/`ConversationContent`/`ConversationScrollButton` (autoscroll), `Message`/`MessageContent`, `Response` (streaming markdown) for text parts, `Reasoning` (collapsible) for reasoning parts, `Tool` for `tool-*` parts (with an "external content" hint when a tool output carries `untrustedContent`).
- History loading with **backwards pagination**: on thread open fetch `page=0` (newest), render oldest-first within the page; "scroll up to load older" fetches `page+1`; seed `useChat`'s `messages` from the returned AI SDK UI message format so history and live replies share one type.
- Streaming states: `status` drives the composer (disabled while streaming), a `Loader`/shimmer, and the stop button (`stop()`); unmount aborts.
- **Guardrail refusal:** render the `text` parts normally (they read as a sensible decline); additionally style the decline by reading the `data-tripwire` part (`{ reason, metadata: { category, language, refusal }, processorId }`, `finishReason: "other"`). A refused turn is not persisted, so it is absent on reload — expected.
- **Error/truncation path:** `onError` + `finishReason` handling that does NOT expect an error body (mid-stream failure truncates with no envelope; a mid-generation provider failure arrives as an error part in-stream); pre-stream provider exhaustion is `MODEL_UNAVAILABLE` 503 with an envelope, surfaced as a toast.
- **Rate-limit UX:** 429 + `Retry-After` on chat → toast with the retry-after seconds and a disabled-composer countdown.
- **Transient `data-agent-step`:** consume via `onData` (transient parts never reach `message.parts`); render as ephemeral status using AI Elements `Task`/`ChainOfThought`, collapsing/clearing when the turn finishes; never persist as a message.

**Files:** `src/features/chat/**` (`ChatPage.tsx`, `hooks/useItineraChat.ts`, `transport/authThreadFetch.ts`, components), `src/features/threads/**`, `src/components/ai-elements/*` (installed via CLI).

**Settles for later stages:** the transport, the message-part switchboard, and the thread lifecycle that Stage 4 extends for approvals.

**Definition of Done:**
- [x] First message on a fresh thread captures `X-Thread-Id` and reuses it next turn.
- [x] A guardrail-refused first turn creates NO sidebar entry and shows a styled decline.
- [x] History renders via one message type; scroll-up loads older pages correctly (page 0 newest).
- [x] Stop aborts server generation; a mid-stream truncation shows a graceful "response interrupted" state, not a crash.
- [x] 429 shows a countdown; agent-step progress shows transiently and disappears on finish.

**What the ticks rest on, 2026-08-17.** `npm run typecheck`, `npm run lint` and
`npm run build` all pass. The wire contract was verified against the **live
backend** by a throwaway harness that loaded the real
`features/chat/api/schemas.ts` through Vite's `ssrLoadModule` and ran it over
real responses — the same method stages 1 and 2 used, and deleted afterwards.
**25 checks, all green, including a negative control** proving the schemas can
still reject.

What it established, none of it re-derivable by reading code:

| Check | Result |
|---|---|
| `X-Thread-Id` readable on a chat response | present |
| `X-Thread-Id` on a refused conversation-start | **withheld**, and the thread list stayed at one |
| stream chunk types | `start`, `start-step`, `text-start/delta/end`, `finish-step`, `finish` |
| a refusal's chunks | text **plus** `data-tripwire`, with **no** `transient` flag — so it reaches `message.parts` |
| persisted part types after a turn | `text` only; **no** `data-agent-step` |
| `GET /agent/threads`, `…/messages`, `…/pending-approval`, `PATCH …` | all parse against the client schemas |

A second, focused probe spent one more turn on a question that **must** call a
tool, because the first turn did not and `data-agent-step` is what the progress
strip is built on. It found the shape on the wire is `{ tool, status, label }`
and that **one tool call emits three events** — `geocoding` → `fetching` →
`done`. That is the finding that changed the code: the strip upserts by `tool`
rather than appending, or a single weather lookup stacks three rows.

**Three things are not covered by any automated check**, and the reason is
stage 2's unchanged (§4.8.39): no browser automation exists in this project.
Scroll-up pagination, the 429 countdown and the stop button were built against
the scripted transport (departure 3) rather than clicked through in a browser.
The scripted fixtures are themselves copied from live wire output, not invented
— the `data-tripwire` fixture was corrected after the live run showed
`category: "scope"` and a full sentence in `refusal`, where the first draft had
guessed. A fixture that guesses is a fixture that passes while the real shape
fails.

**Departures from this plan, and corrections to it.**

1. **AI Elements is not used, and one of its named components no longer
   exists.** This plan's Stage 3 and 4 tasks are written around
   `Conversation`/`Message`/`Response`/`Tool`/`Confirmation`. Measured against
   the live registries: the shadcn primitives cost **one** first-party npm
   package (`@shadcn/react`, transitively with `message-scroller`) and AI
   Elements costs **nine** third-party ones — including `lucide-react` against
   this project's hugeicons, `use-stick-to-bottom` duplicating `MessageScroller`,
   `@radix-ui/react-use-controllable-state` inside a Base UI application, and
   `streamdown`, whose core hard-depends on **`mermaid`**. And **`Response` has
   been removed from AI Elements** — markdown moved inside its `message`. Its
   sources were read as reference; none was installed. Full comparison in
   [`02-tech-stack.md`](../02-tech-stack.md) §7.2.1, the resulting law in
   [`06-frontend-conventions.md`](../06-frontend-conventions.md) §14.
2. **Markdown is `react-markdown` + `remark-gfm` + `remend`, styled by shadcn
   `typeset`** — a stylesheet built for streaming (`margin-block-start` only, no
   forward-looking selectors, so an appended block never restyles the ones above
   it). `react-markdown` allows no raw HTML by default, which matters because
   assistant text can quote an untrusted tool result. `src/typeset.css` is owned
   source, replaced by re-downloading rather than edited.
3. **The no-quota development path is our own transport, because
   `@shadcn/helpers` cannot be installed.** Stage 0's research block recommends
   it; both published versions declare `peer ai@">=7.0.0 <8"` and this project is
   pinned to the v6 line. `transport/scriptedTransport.ts` replaces it — dev-only,
   tree-shaken from production (verified: no fixture string appears in the built
   bundle), selected with `?stream=<scenario>`, and it emits **Itinera's** chunks
   including the two-part Mastra approval event that `@shadcn/helpers`' generic
   `needsApproval` cannot produce.
4. **A thread switch is a remount, not a `useChat` `id` change.** `useChat`
   recreates its `Chat` and discards every message when `options.id` changes
   (`@ai-sdk/react/dist/index.mjs:213`), and **the thread id arrives mid-turn** —
   so using it as `id` would erase the first reply of every new conversation at
   the moment the server named it. `ChatPage` keys `ChatSession` instead, and
   primes the history cache from the messages it already holds before navigating,
   so the remount is invisible rather than a skeleton over a finished
   conversation.
5. **The transport builds its own `ApiError`, and this plan does not anticipate
   it.** On a non-ok response the SDK throws `new Error(await response.text())` —
   the envelope as a bare string with the headers discarded
   (`ai/dist/index.mjs:13664-13668`). `onError` would therefore have no `code`
   and no `Retry-After`, making this stage's own "429 → countdown" and
   "`MODEL_UNAVAILABLE` → toast" requirements unreachable. `authThreadFetch`
   throws while it still holds the `Response`; `toApiErrorFromResponse` was added
   to `lib/errors.ts` for it.
6. **`POST /agent/threads` has no consumer and no hook was written.** This plan
   lists creating a thread up front. Nothing needs it: "New chat" clears the
   active conversation and the *first message* creates it server-side, which is
   also what keeps auto-titling on. A `useCreateThread` with no call site is dead
   code, and creating threads eagerly would litter the sidebar with empty ones
   for every abandoned draft.
7. **`ConfirmationDialog` was added at the repository owner's request.** A shared
   `components/common/` wrapper over `AlertDialog` with `default` and
   `destructive` variants, rather than each site rebuilding the eight-part
   composition. Recorded as a deliberate exception to the "abstract at two call
   sites, not one" rule in
   [`06-frontend-conventions.md`](../06-frontend-conventions.md) §13.5, with the
   reason the shape is not a guess.
8. **The React Compiler rejected the first draft's manual memoisation.**
   `react-hooks/preserve-manual-memoization` is an error in this project, and a
   `useMemo`/`useCallback` whose deps disagree with the inferred set makes the
   compiler **skip the whole component**. `ChatSession` now has neither. The same
   rule set forbids reading a ref during render, which is why the active thread
   id is state — `useChat` resolves `transport` through a ref per call, so
   nothing needs to be mutable across renders.
9. **Stage 3 renders the approval and cannot answer it, deliberately.** Plan 04
   scopes approve/decline to stage 4, and the boundary is real rather than
   arbitrary: answering is a *second* HTTP request whose response streams the
   continuation of the same assistant message. But rendering it is stage 3's,
   because a client that ignores both approval parts shows an **empty assistant
   message** (§4.7.4). `PendingApprovalNotice` therefore shows what is proposed
   — an itinerary for `save_trip`, a field list for `update_preferences`, with
   the raw payload demoted behind a disclosure — and `ToolCard` reports a gated
   call as "Waiting for approval" rather than "Running", because after a reload
   the turn has ended and a spinner that can never resolve reads as a hang.
   Stage 4 adds the controls and the `pending-approval` rehydration that brings
   the card back after a reload; until then the run stays suspended and nothing
   is lost.
10. **Five shadcn components arrived with zero local edits**, unlike stage 2's
   `spinner.tsx`. `message-scroller`, `message`, `bubble`, `marker` and
   `collapsible` (plus `card`, `dialog`, `alert-dialog`) all compile and lint as
   generated, with hugeicons and Base UI `render` already correct.

### Stage 4 — HITL approval (hardest integration point)

**Goal:** A correct, demo-grade approval flow: render the request, answer it against the *separate* approval endpoint, merge the continuation into the same assistant message, and rehydrate on reload.

**Design (settled after dedicated research):**
- **Reading the request:** a HITL approval is TWO parts for one event — `tool-approval-request` (protocol-level, `approvalId = "<runId>::<toolCallId>"`, `toolCallId`) and `data-tool-call-approval` (`{ runId, toolCallId, toolName, args }`). The confirmation card is built from the **second** (`args` is the exact proposed change). Handling is NOT optional — ignoring both renders an empty assistant message.
- **The continuation problem.** In AI SDK v6, `addToolApprovalResponse` only mutates local state, and the built-in `sendAutomaticallyWhen` would re-POST the whole history to the transport's `api` (the chat endpoint). Itinera's contract instead requires the answer to go to a *different* endpoint, `POST /agent/chat/approval` `{ threadId, approved, toolCallId? }` (never `runId` — the server finds the suspended run from the JWT), and that endpoint streams the **continuation of the same assistant message**. The v6-idiomatic solution is to override the target per-request in **`prepareSendMessagesRequest`**: detect an `approval-responded` part on the last message and return `{ api: '/api/v1/agent/chat/approval', body: { threadId, approved, toolCallId } }`; a normal turn returns the standard chat body. The `api` field on the prepared request overrides the transport default (confirmed in the useChat API reference). `credentials`/Bearer flow through the same custom `fetch`; `X-Thread-Id` is always present on the approval response.
  - For the continuation to merge into the paused assistant message (not spawn a new one), the *server* must emit the continuation **without a new message id** and with proper step boundaries — this is the documented continuation pattern (shadcn's AI SDK helper describes exactly this: the continuation streams as a new step of the paused assistant message, the helper "omits the continuation's message id so the merge stays in place"). **[verify at install]** that the backend's `toAISdkStream` continuation omits the id so the client merges in place.
  - **Fallback if merge-in-place is unreliable:** manual consumption — `fetch` the approval stream through `authThreadFetch`, `readUIMessageStream({ message: pausedMessage, stream })`, and `setMessages` to splice parts into the paused message. Heavier (loses automatic status/abort integration), but fully under our control.
- **Rendering:** use the AI Elements `Confirmation` component family (`Confirmation`, `ConfirmationRequest`, `ConfirmationActions`, `ConfirmationAction`, `ConfirmationAccepted`, `ConfirmationRejected`) driven by the tool part's `approval` state; buttons call our approval flow (approve/decline). Distinct bodies:
  - `update_preferences` → a **diff-style** card (preference delta: field → old/new).
  - `save_trip` → a **meaningful itinerary preview** (destination, dates, day-by-day items) rendered from `args`, never raw JSON.
- **Decline flow:** answer with `approved: false`; the continuation reflects the denied path; the card switches to its rejected state.
- **Mid-approval rehydration:** on thread load, call `GET /agent/threads/{id}/pending-approval` → `{ pending: { toolCallId, toolName, args, suspendedAt } | null }`; if pending, re-render the confirmation card from the server snapshot's `args` (a page reloaded mid-approval must recover).
- **Rate limit:** approval is a separate 10/min counter from chat — surface it independently.

**Files:** `src/features/chat/approval/**` (`ApprovalCard.tsx`, `PreferencesDiff.tsx`, `TripPreview.tsx`, `useApprovalContinuation.ts`), transport `prepareSendMessagesRequest` extension, `usePendingApproval.ts`.

**Settles for later stages:** the trip-preview renderer is reused by Stage 5's trip detail.

**Definition of Done:**
- [x] An approval renders a card from `data-tool-call-approval.args`, not an empty message. *(From the **tool part's** args — same values, one channel. Departure 2.)*
- [x] Approve → `POST /agent/chat/approval` → continuation appears in the SAME assistant message.
- [x] Decline → denied path renders; no write occurs.
- [x] Reload mid-approval re-shows the card from `pending-approval`.
- [x] `save_trip` shows an itinerary preview; `update_preferences` shows a field diff.
- [x] The client never sends `runId`.

**What the ticks rest on, 2026-08-18.** `npm run typecheck`, `npm run lint` and
`npm run build` all pass, and the scripted fixtures are still absent from the
production bundle. The wire was verified against the **live backend** by two
throwaway harnesses loading the real client modules through Vite's
`ssrLoadModule` — the method stages 1–3 used (§4.8.49) — then deleted.
**38 checks, all green, including four negative controls.** Four model turns:
two chat, two approval.

What they established, none of it re-derivable by reading:

| Check | Result |
|---|---|
| order of the suspending turn's chunks | `tool-input-start` → `tool-input-delta` → `tool-input-available` → `tool-approval-request` → `data-tool-call-approval` |
| `approvalId` | `` `${runId}::${toolCallId}` ``, confirmed against the data part |
| snapshot `args` vs streamed `args` | identical |
| **a suspended turn in `GET …/messages`** | **one** assistant message, whose only part is `{ type: "tool-update_preferences", state: "input-available" }` — no `approval`, **no `data-*` part of any kind**, and no text |
| `withPendingApproval` over that real pair | yields `approval-requested` carrying the snapshot args |
| negative controls | a `null` pending returns the same array by identity; a second pass returns the same array; both response schemas reject a malformed body |
| **the continuation, both ways** | **no `start` chunk and no message id** — which is what makes it merge in place |
| the **declined** continuation | `finish-step`, `start-step`, text, `finish` — **no tool chunk at all** |
| the **approved** continuation | emits `tool-output-available` for the same `toolCallId`; the write landed |
| the declined call after a reload | persists as `output-denied`, `approval: { id: "<toolCallId>", approved: false, reason }` |
| the approved call after a reload | persists as `output-available`, `approval: { id: "<toolCallId>", approved: true }` |
| a resolved turn's message count | **two** assistant messages in the store, one bubble on screen |

Two of those changed the code. The declined continuation emitting nothing is why
`ChatSession` writes the terminal state itself; the persisted part being
`input-available` with no `approval` is the whole reason `withPendingApproval`
exists rather than the card reading a state the store already had.

**Not covered by any check here, and unchanged from stage 3 (§4.8.39):** the
click path. No browser automation exists in this project, so the buttons, the
disabled states and the continuation visibly landing in the same bubble were
left to a manual pass. One thread was deliberately left suspended for it.

**Departures from this plan, and corrections to it.**

1. **The continuation problem is solved exactly as this plan proposed**, and the
   `[verify at install]` beside it is discharged: `prepareSendMessagesRequest`
   returns `api: CHAT_APPROVAL_ENDPOINT`, and the continuation merges in place
   because Mastra emits **no `start` chunk** on a resume, so the stream carries
   no message id and the SDK appends to the assistant message already on screen.
   Verified on the wire for both approve and decline. **The
   `readUIMessageStream` fallback was therefore never needed** and would have
   cost status, abort and error integration for nothing.
2. **The card is driven by the tool part, not by `data-tool-call-approval`.**
   This plan builds it from the data part's `args`; those args are also the tool
   part's `input`, the tool part is emitted **first**, and — decisively — a
   `data-*` part does not survive a history read while the tool part does.
   Building from the data part means one renderer for the live case and a second
   for the reloaded one. The data part now renders `null`, and `MessagePart`
   needs a single predicate: `part.approval !== undefined`. Rule in
   [`06-frontend-conventions.md`](../06-frontend-conventions.md) §14.2.3.
3. **A declined call emits no chunk at all, so the client writes the terminal
   state itself.** Mastra marks the call `output-denied` on the stored message
   and `continue`s without enqueuing anything
   (`@mastra/core/dist/agent-Dj30gJa3.js:24525-24540`). Nothing in this plan
   anticipates it, and the failure is silent in the worst way: the decline works,
   the agent replies, and the card sits under Approve and Decline buttons that
   have already been used. Approve needs no such write — it *does* emit
   `tool-output-available`.
4. **The answer is marked after the request, never before.** An optimistic
   `addToolApprovalResponse` has no rollback, and the endpoint's own 10/min limit
   makes failure ordinary; the card would be bricked until a reload. Ordering it
   the other way also happens to make both outcomes correct with one call.
5. **The answer travels in `sendMessage`'s per-request `body`, not in a getter.**
   The getter shape — the one `getThreadId` already uses — is a race here:
   `answer()` sets state and sends in the same tick, so the transport the SDK
   reaches for is the previous render's and sees no answer. Found by reasoning
   before it shipped, but it would have surfaced as an empty message posted to
   the *chat* endpoint.
6. **`sendMessage()` with no argument, not `sendAutomaticallyWhen`.** The helper
   re-evaluates after every stream settles, which turns any state a continuation
   does not clear into an infinite re-fire — and given departure 3, a decline is
   exactly such a state. Worth recording precisely: the guarantee against a
   double send is **not** that the option is unset, because `useChat` always
   installs a wrapper returning `?? false`
   (`@ai-sdk/react/dist/index.mjs:205-208`).
7. **No AI Elements `Confirmation` family**, because AI Elements is not
   installed at all (stage 3, departure 1). The card is an `Alert` with two
   `Button`s. `ConfirmationDialog` is deliberately **not** used either: the card
   is the confirmation, and §13.5 gained an explicit carve-out saying so, or the
   next reader would "fix" it into a modal.
8. **`update_preferences` shows a real before → after diff**, which needed
   `GET /users/me/preferences` — nominally stage 5's. Showing only the patch was
   the alternative and it is not a decision: "budget → mid" means nothing until
   you can see it replacing "comfort". This forced the one convention change of
   the stage: a feature's `api/schemas.ts` and its **read-only query hooks** are
   now its public surface, importable across features (§3). Stage 5 needs the
   same allowance for trips, and it inherits `usePreferences` and the full
   preferences schema already written.
9. **No `features/chat/approval/**` directory.** The card, the query and the
   routing went to the `components/`, `hooks/` and `transport/` that already
   exist. `ProposedTrip` also stays where stage 3 put it rather than becoming
   this plan's `TripPreview`: stage 5 renders the **stored, Zod-parsed** document,
   while this one is a deliberately lenient reader of an unvalidated model
   proposal, and one component serving both would drag the lenient reader onto
   the validated path.
10. **One rate-limit sentence for both endpoints.** They are separate counters
    but both allow ten a minute, so branching the copy adds a way to be wrong and
    tells the user nothing more. What did have to change is that the cooldown now
    disables the approval buttons as well as the composer.
11. **Three defects inherited from stage 3 were fixed on the way.** The scripted
    `approval` fixture emitted `tool-approval-request` with no preceding
    `tool-input-available`, which throws inside the SDK — so that scenario had
    never worked, and the fixture now mirrors the real order. `ToolCard`'s badge
    answered "Done" for the live `approval-requested` state. And every static
    tool card was rendering its name with a `tool-` prefix, because the part type
    was passed where the tool name was meant.

### Stage 5 — Trips & profile

**Goal:** Durable-data screens: trips list/detail with a map, and the preferences/profile forms.

**Tasks:**
- Trips list: `GET /trips` (no itinerary bodies; derived `destination/startDate/endDate/dayCount`) → cards; create is agent-driven, but `POST /trips` exists as a client writer (closed Zod itinerary schema: `destination` required, ≤30 days, ≤12 items/day; never send `schemaVersion` — rejected; `status` not accepted on create).
- Trip detail: `GET /trips/{id}` (full document) → **day-by-day timeline** (reuse Stage 4's `TripPreview` renderer) + **Mapbox map** (`react-map-gl/mapbox`, lazy-loaded): `<Marker>` per item from stored lat/lon, a `<Source>`/`<Layer>` line for each day's route; import `mapbox-gl/dist/mapbox-gl.css`; token from `VITE_MAPBOX_TOKEN`. Do NOT assume the agent can read a map (Mapbox MCP is optional backend config) — the map is a pure client render of the stored document.
- `PATCH /trips/{id}` — title and status ONLY (`draft|planned|completed|archived`); itinerary changes are rejected (they flow only via agent + approval). `DELETE /trips/{id}` → 204 (403 for another user's trip vs 404 for nonexistent) — handle both.
- Profile/preferences: `GET/PATCH /users/me` and `GET/PATCH /users/me/preferences` — **a D8-field form** over the ~10 closed fields (verify names against `openapi.json`): `SelectField` for the closed enums (`budgetTier`, `pace`, `mornings`, `accommodationType`), `InputField` for `homeCity`/`currency`, `CheckboxField` where a boolean fits; the enum-array fields (`interests`, `dietary`) get a multi-select field **built by the D8 pattern when this stage reaches them** (new `fields/` component over shadcn primitives — the one anticipated field addition of the phase). `null` = unset; a PATCH takes effect on the next agent turn automatically (nothing else to send).
- Settings: `ChangePassword` form (D8: `PasswordInputField` ×3); email-verify prompt + `POST /auth/resend-verification`.
- All forms: `react-hook-form` + `zodResolver`, feature schemas, D8 fields only — no inline `Controller`s.

**Files:** `src/features/trips/**` (`TripsListPage.tsx`, `TripDetailPage.tsx`, `TripMap.tsx`, `hooks/useCreateTrip.ts`, `useUpdateTrip.ts`, `useDeleteTrip.ts`, `api/schemas.ts`), `src/features/profile/**`, `src/components/forms/fields/*` (multi-select addition).

**Settles for later stages:** none downstream; this completes the feature surface.

**Definition of Done:**
- [x] Trips list and detail render from the API; the map shows markers + day routes from stored lat/lon.
- [x] `PATCH` title/status works; sending an itinerary body is rejected gracefully; delete handles 204/403/404.
- [x] Preferences form loads current values (nulls as empty), saves via PATCH, and a subsequent agent turn reflects the change — built entirely from D8 fields.
- [x] Change-password and resend-verification work. *(Resend was built at stage 2 and is deliberately not rebuilt — departure 6.)*

**What the ticks rest on, 2026-08-19.** `npm run typecheck`, `npm run lint` and
`npm run build` all pass, and the scripted chat fixtures are still absent from
the production bundle. `mapbox-gl` lands in a chunk of its own —
**502 KB gzip, five times the whole chat page** — which is what the `React.lazy`
boundary is for; `TripDetailPage` itself is 3.2 KB gzip. The wire was verified
against the **live backend** by a
throwaway harness that loaded the real `features/trips/api/schemas.ts`,
`features/profile/api/schemas.ts` and `features/auth/api/schemas.ts` through
Vite's `ssrLoadModule` and ran them over real responses — the method stages 1–4
used (§4.8.49) — then deleted. **50 checks, all green, including four negative
controls.** It spent **no model quota**: the trip fixture was created with a
direct `POST /trips`, which exists even though no UI calls it, and the two
accounts were the seeded dev ones rather than fresh registrations.

What it established, none of it re-derivable by reading:

| Check | Result |
|---|---|
| `POST /trips` echo | the server stamps `schemaVersion: 1` the request may not send, and upper-cases `"eur"` → `"EUR"` |
| `GET /trips` row | `dayCount` derived and non-null; `destination`/`startDate` derived; **no `itinerary` key at all** |
| `GET /trips/{id}` | unset scalars are `null`, never absent |
| `PATCH` with `itinerary` | **400 `VALIDATION_FAILED`, with `details[]`** — not an ignored key |
| `PATCH` with `{}` | 400, on trips *and* preferences *and* `/users/me` |
| another account's trip | **403 `FORBIDDEN`** on both `GET` and `DELETE` |
| an unknown UUID | **404**, including on `DELETE` — not a silent 204 |
| `GET /trips/not-a-uuid` | 400 `VALIDATION_FAILED` carrying **no `details[]`** (`ParseUUIDPipe`, not Zod) |
| preferences: `null` on a scalar vs a list | clears the scalar; **400** on the list — and an omitted field keeps its stored value |
| preferences with `schemaVersion` | 400 |
| `PATCH /users/me` with an unknown key | **silently stripped**, not rejected — the one non-`strictObject` request DTO in the API |
| wrong current password | **401 `INVALID_CREDENTIALS`**, never `VALIDATION_FAILED` |
| a successful change-password | **204 with no `Set-Cookie`** — this session is spared |

**Not covered by any check here, and unchanged since stage 2 (§4.8.39):** the
click path. No browser automation exists in this project, so the two-pane layout
and its independent scrolling, the map's markers and day routes, the
timeline↔map highlight, the map's absence with the token removed, the toggle
chips and the tag entry, and the destructive delete were left to a manual pass. A
three-day Ohrid trip with eight placed stops — and one item deliberately without
coordinates — was left in the dev account for it.

**Departures from this plan, and corrections to it.**

1. **There was no `TripPreview` to reuse, and the component that exists must not
   be.** This plan says trip detail reuses "Stage 4's `TripPreview` renderer";
   stage 4 departure 9 had already settled the opposite. `ProposedTrip` reads an
   approval's *unvalidated* `args` defensively on purpose, so that a malformed
   proposal still shows the user what was wrong with it;
   `components/Itinerary.tsx` reads a Zod-parsed document and may index it. The
   duplication is the decision.
2. **The one anticipated field addition was two fields, and the reason is a hard
   constraint rather than taste.** Base UI's Combobox documents that it "does not
   allow free-form text input", pointing at Autocomplete — which the shadcn
   registry does not carry (`npx shadcn search @shadcn -q autocomplete` → 0
   items). So `avoid`, which has no vocabulary at all, could not share a
   component with `interests` and `dietary`, which do. `ToggleGroupField`
   (registry `toggle-group`, every option visible, the shadcn forms rule for
   sets this small) and `TagsField` (`InputGroup` + `Badge` chips, ours).
   **`CheckboxField` found no consumer** — no preference field is a boolean.
3. **`POST /trips` got no UI, by decision with the repository owner.** This plan
   lists it as a client writer and puts a manual create in the empty state.
   Building it would mean a nested editor (≤30 days × ≤12 items × 7 fields) for
   the one document `PATCH` deliberately cannot touch — competing with the agent
   for authorship of the thing the approval gate exists to protect. The empty
   state points at chat and offers nothing else, which is the stronger thesis
   story: the approval-gated `save_trip` is the single path a plan takes into
   existence. `useCreateTrip.ts` was not written.
4. **The map needed no new colour tokens and could not use them directly
   anyway.** The scaffold already ships `--chart-1`…`--chart-5` in both themes —
   a categorical palette, which is exactly what per-day routes are. But Mapbox
   paint properties are parsed by mapbox-gl's own colour parser, not by CSS, and
   it does not understand the `oklch()` every token here is authored in. The
   value is read from the live stylesheet and normalised through a canvas
   `fillStyle`. Passing the token text straight to `line-color` type-checks and
   silently draws nothing.
5. **The React Compiler rejected the first draft's `useMemo`, exactly as §14.8
   warns.** `viewStateFor` was memoised on a computed key
   (`points.map(...).join("|")`), which `react-hooks/use-memo` refuses outright:
   a dependency list must be simple expressions. Deleted rather than worked
   around — `Map` reads `initialViewState` once and ignores it after, so a fresh
   object costs nothing, and a `useMemo` whose deps disagree with the inferred
   set makes the compiler skip the whole component.
6. **Resend-verification was not rebuilt.** This plan's task list puts it in the
   settings section; it has worked since stage 2 from `VerifyEmailBanner`, which
   `AppShell` renders above every authenticated page. A second control firing the
   same **3-per-hour** mutation would only be a second way to exhaust it, and
   `useResendVerification` is `auth/`'s private mutation (§3). The profile page
   shows the verification state and leaves the action where it is.
7. **`useChangePassword` lives in `profile/`, not `auth/`.** A mutation belongs to
   the feature whose page fires it, because it carries that page's toasts and its
   recovery — the route it happens to call is not the ownership question. It
   borrows only auth's *schema* (`NewPasswordSchema`, `DisplayNameSchema`, both
   newly exported), which is that feature's public surface.
8. **Both patch forms send `dirtyFields`, not the document.** Nothing in this plan
   says so and the failure is silent: the preferences endpoint merges, and the
   agent rewrites the same document through `update_preferences` while a form may
   be open, so a full-document save would undo a change the user approved in chat
   and never saw. A list's dirty flag is an **array of per-entry flags**, not a
   boolean, which a first draft got wrong.
9. **The profile page is three tabs of carded panels, not the blueprint's single
   stacked centred column.** Changed at the repository owner's request after the
   stacked version was built, and it is the right shape: the sections have
   nothing to say to each other, and the eleven-field preferences form sat
   between the two short ones and pushed security below the fold. Registry
   `tabs`, default `TabsList` (not `variant="line"`, which reads as a heading
   rule against card edges), each panel one `Card`, and the column left-aligned
   rather than centred. Two things fell out of it: the section heading moved from
   `FieldLegend` to `CardHeader`, because a card title *and* a legend is the same
   title twice; and the `<form>` wraps the `Card` rather than sitting inside it,
   because `Card` spaces its own direct children and an interposed `form`
   collapses that — which also puts the submit button in `CardFooter` while it is
   still inside the form.
10. **The trip screen's split is draggable and the day selection is sticky**,
    both at the repository owner's request after the first version was built.
    The plan describes a fixed two-pane layout and a hover-driven highlight;
    neither survives contact with a real itinerary. Hovering cannot say *this is
    the day I am looking at* once the pointer moves away, so selection became a
    second state: click sticks it, it flies the camera to that day's stops, and
    it stays until another day is chosen. The split is `ResizablePanelGroup`
    above the mobile breakpoint and stacked below it. The map gained a
    fullscreen button and a dismissible "Day N" pill, the pins became numbered
    teardrops anchored at their tip, and the day list became a proper timeline
    rail with per-day stop counts and cost subtotals.
11. **The day palette is now the join between the two panes**, and it moved into
    `features/trips/lib/dayColors.ts` so both can use it. Each entry carries a
    Tailwind utility *and* the raw token, because the timeline is CSS and the map
    is not. Class names must be literal — Tailwind scans source text, so
    `` `bg-chart-${n}` `` emits nothing; verified against the built stylesheet,
    which is also how `size-4.5` was caught as a class that does not exist in
    this scale.
12. **A resized map has to be told, which cost a real defect.** Dragging the
    split wider stretched the canvas instead of drawing the ground it had just
    revealed — mapbox's own `trackResize` does not cover a width that is being
    animated by a drag. `TripMap` observes its container and calls `resize()`,
    coalesced into an animation frame; `reuseMaps` went off at the same time,
    because a pooled instance carries the canvas size of wherever it last lived.
    Reported from the browser by the repository owner, and it is the class of
    defect §4.8.39 predicts will be found by a person rather than by a run.
13. **`IconButton` was added at the repository owner's request** — one `label`
    serving as both the tooltip and the `aria-label`, so a stale one cannot hide
    behind a correct one. Not every icon gets it: the stated test is "not obvious
    at first glance", which full-screen, edit and delete pass and dismiss and
    send do not. Conventions §13.6, including the one place it degrades — a
    tooltip is portalled to `document.body`, so it does not paint inside a
    `requestFullscreen()` element.
14. **`TripCard` was redesigned around a day strip**, one mark per day in the
    same palette the detail screen paints that day's route with. The card had
    been a title and two meta rows — correct and anonymous. The strip makes a
    trip's *shape* readable without counting and makes opening a card continuous
    with the screen behind it, and it is the card's only colour. The day-count
    text stayed because the strip is capped at twelve marks; nothing else was
    added beside it.
15. **Three npm dependencies and four registry components, and none of the four
   needed a local edit** — unlike stage 2's `ui/spinner.tsx`.
   `react-resizable-panels` is **not** in this plan's dependency table and is
   recorded in [`02-tech-stack.md`](../02-tech-stack.md) §7.2.2 instead, with
   the trap that v4 reads a bare `defaultSize` number as **pixels**.
   `openapi.json` is unchanged at 23 paths / 30 operations; stage 5 adds no
   endpoint, so neither export script was run.

### Stage 6 — Polish, hardening & docs

**Goal:** Demo-ready finish and durable documentation.

**Tasks:**
- Refine transient `data-agent-step` progress UI (chain-of-thought that collapses on finish); the `untrustedContent` "external content" hint on tool outputs; empty states; loading skeletons; toast polish.
- Smoke tests (Vitest + Testing Library): render `App`, auth-token holder logic (set/get/clear), `defaultQueryFn` URL building (key → path + params), and one D8 form render (label/error wiring). Record that comprehensive FE testing is deferred (rationale above).
- Finalise `docs/06-frontend-conventions.md` (structure, state, conventions, hand-written API layer, query-key law, naming law, **the D8 form law**, and the **Design blueprint** carried over from this plan as the layout law); register it in `CLAUDE.md §2/§8`.
- Update `CLAUDE.md §4` with a `§4.8`-style "what Phase 5 inherits" note; write `frontend/README.md`.

**Files:** `src/test/**`, `vitest.config.ts`, `src/app/App.tsx`, `src/main.tsx`, `src/components/common/Brand.tsx`, `src/assets/`, `public/`, `index.html`, `docs/06-frontend-conventions.md`, `docs/02-tech-stack.md`, `CLAUDE.md`, `frontend/README.md`.

**Definition of Done:**
- [x] `npm run test` passes the smoke suite. **6 files / 28 specs, ~4 s**, and
      every mechanical claim in it was proven to fail before being kept.
- [x] Conventions doc finalised and registered; README present.
- [x] `CLAUDE.md §4` has the Phase-5 handoff note (§4.9).

**Departures from this plan, and what stage 6 settled:**

1. **The polish list was already discharged, and the audit is the deliverable
   rather than the work.** Every item this stage names — the `data-agent-step`
   strip, the `untrustedContent` hint, empty states, skeletons, toasts — was
   built by the stage that shipped the surface it belongs to, because a stage
   that leaves its own screen half-finished is not finished. What remained was a
   sweep: one stale comment in `router.tsx`, the scaffold's `vite.svg`, and a
   re-verification of the bundle after `mapbox-gl` entered the graph. Recorded
   here because "stage 6 did almost none of its stated polish work" reads as a
   cut, and it is the opposite.
2. **Four dev dependencies, not two.** `vitest` + `@testing-library/react`
   cannot run a test: Vitest's default environment is `node`, with no `document`.
   `jsdom` and `@testing-library/jest-dom` join them, both recorded in
   [`02-tech-stack.md`](../02-tech-stack.md) §7.2.3 with `msw`, `happy-dom`,
   `@vitest/coverage-v8` and `user-event` as the rejected alternatives.
3. **Six specs, not four, and one of the four moved.** `defaultQueryFn` is
   module-private in `queryClient.ts`, so "key → path + params" is asserted on
   **`resolveQueryKey`**, its exported half. The two additions are static scans
   enforcing §5 and §5.1 of the conventions, which had been prose-only since
   stage 1 — the frontend twins of the backend's `process-env-boundary.spec.ts`,
   and the check `CLAUDE.md` §4.8.12 said this stage owed.
4. **The seam is an axios adapter, and there is no `vi.mock` in the repository.**
   Mocking `@/lib/session` would have replaced precisely the single-flight
   refresh the smoke test exists to exercise. `src/test/httpStub.ts` replaces the
   transport instead, which leaves every module under test running real code —
   and it must be imported **first** in `setup.ts`, because `axios.create()`
   copies `defaults.adapter` at creation time and `session.ts` creates its client
   at module scope. Evaluated second, the stub sits unused and jsdom attempts a
   real request, silently.
5. **`src/app/App.tsx` is new.** `main.tsx` composed
   `ThemeProvider > Providers > RouterProvider` inline, so a spec would have had
   to re-declare the very nesting it claims to test — and that nesting is
   load-bearing in both directions. `main.tsx` now owns the stylesheet and the
   root mount; `App` owns the tree.
6. **`import.meta.env.DEV` is exempt from the one-reader rule**, and the
   exemption is a finding rather than an oversight. Vite substitutes it as a
   literal at the import site, which is what lets Rollup tree-shake
   `scriptedTransport.ts` out of the production bundle; behind a re-exported
   module constant that elimination would depend on cross-module constant
   propagation instead. The scan looks for `VITE_`, and pins the list of files
   reading the build-mode constants so the exemption cannot spread quietly.
7. **The mark is PNG, so §5's SVG-and-`currentColor` spec does not apply.** The
   delivered artwork has no SVG and no colour seam; the lockup gets its
   theme-flip from the wordmark, which is type set in Inter. Two facts came out
   of measuring it: the alpha bounding box is **972 × 860 in a 1254 square**
   (1.13:1, not square, with 12–18% padding), so the committed in-app asset is
   cropped and downscaled rather than used as delivered; and
   `apple-touch-icon.png` arrived **transparent**, which iOS composites on black,
   so it is committed flattened onto white.
8. **No violet token was added.** The mark carries the only gradient and the only
   violet in the application; the UI stays Tailwind blue on zinc. Reconciling
   them would spend the brand's distinctiveness on making the interface louder.

## Architecture (folder tree)

```
frontend/
  src/
    app/            # providers.tsx, router.tsx (createBrowserRouter)
    features/
      auth/         { components/, hooks/, api/schemas.ts, *Page.tsx }
      chat/         { components/, approval/, transport/, hooks/, ChatPage.tsx }
      threads/      { components/, hooks/ }
      trips/        { components/, hooks/, api/schemas.ts, *Page.tsx }
      profile/      { components/, hooks/, api/schemas.ts, *Page.tsx }
    components/
      ui/           # shadcn/ui (CLI-owned)
      ai-elements/  # Vercel AI Elements (CLI-owned)
      forms/        # D8: FormBase.tsx + fields/ (InputField, PasswordInputField,
                    #     SelectField, CheckboxField; extended by the same pattern)
      common/       # cross-feature shared (AppShell, etc.)
      theme/        # ThemeProvider, ModeToggle
    lib/            # axios.ts, queryClient.ts, authToken.ts, errors.ts, utils.ts
    stores/         # only if a non-auth store proves necessary (none planned)
    test/           # smoke tests + setup
```

Conventions: PascalCase component files (`ChatMessage.tsx`); `use`-prefixed hooks (`useDebounce.ts`); pages `*Page.tsx` (D1); shared cross-feature components in `components/common/`; **every form uses D8 fields over a Zod schema — inline `Controller`s in pages are a convention violation**.

## Design blueprint (layout & navigation)

This section bounds the UI's *structure* so implementation sessions share one picture and do not drift. It deliberately fixes nothing at the pixel level — spacing, typography, exact colour usage and micro-interactions are decided at implementation time with the **`frontend-design` skill consulted before any styling work** (the skill is installed in Stage 0 for exactly this). Two laws frame everything below: only shadcn CSS variables (`bg-background`, `text-foreground`, `border`, `muted`, …) so dark mode is automatic, and AI Elements defaults are kept unless a contract in this plan says otherwise.

### App shell (authenticated)

The classic agentic-app shell: a collapsible left sidebar, a slim per-page header, and the page content. Built on the shadcn `sidebar` component family (collapsible on desktop, sheet/drawer under `lg`).

```
┌──────────────┬────────────────────────────────────────────────────┐
│  SIDEBAR     │ HEADER  <thread title | page title>   [⋯ actions]  │
│              ├────────────────────────────────────────────────────┤
│ ◆ Itinera    │                                                    │
│ [ + New chat]│              Conversation (reading column)         │
│              │   user bubble (right-aligned)                      │
│ Nav          │   assistant message                                │
│  • Chat      │     ├ reasoning (collapsed)                        │
│  • Trips     │     ├ tool card (+ "external content" hint)        │
│  • Profile   │     ├ approval card (Confirmation, inline)         │
│ ──────────── │     └ text (streamed markdown)                     │
│ Threads      │   transient agent-step strip (collapses on finish) │
│  ▸ Rome trip │                                                    │
│  ▸ New conv… │              ▼ scroll-to-bottom button             │
│  ▸ …      ⋯  ├────────────────────────────────────────────────────┤
│ ──────────── │  Composer (PromptInput)            [stop]/[send]   │
│ [UserMenu ▾] │  429 → disabled composer + retry countdown         │
└──────────────┴────────────────────────────────────────────────────┘
```

### Sidebar

Top to bottom, four zones:

1. **Brand** — logo/wordmark, doubles as a link to `/chat`.
2. **Primary action + nav** — a prominent **New chat** button (starts a fresh conversation: clears the active thread, sends the next message with no `threadId`); below it the primary nav: **Chat**, **Trips**, **Profile/Settings**.
3. **Thread list** (scrollable, fills the remaining height) — the caller's conversations, most recently active first (the API's order). The active thread is highlighted; `title === null` renders a muted *"New conversation"* placeholder. **Thread actions live on the row**: hover/focus reveals a `⋯` `DropdownMenu` with **Rename** (dialog with a D8 `InputField`; renaming permanently opts out of auto-titling — say so in the dialog's description) and **Delete** (an `AlertDialog` confirm — the delete is irreversible and the transcript is not archived, so the confirm copy states that). After a turn completes the list refetches, which is when auto-titles appear.
4. **User menu** (footer) — avatar + display name, opening a `DropdownMenu`: theme toggle (light/dark), Settings (change password), **Log out**, **Log out of all devices**. An unverified account shows a small badge here in addition to the non-blocking banner.

### Chat screen

- **Header:** the open thread's title (or the placeholder) on the left; on the right the same rename/delete actions as the sidebar row, scoped to the open thread. A brand-new conversation (no thread yet, or a refused start that withheld `X-Thread-Id`) shows "New conversation" and no actions.
- **Conversation:** a centred reading column (roughly `max-w-3xl`) inside AI Elements `Conversation` with autoscroll and the scroll-to-bottom button. User messages are right-aligned bubbles; assistant messages fill the column. Within an assistant message the part order is whatever the stream produced: `Reasoning` collapsed by default, `Tool` cards compact (with the `untrustedContent` hint when marked), the approval `Confirmation` card visually distinct (accent border; primary Approve, outline Decline; both disabled once answered), streamed markdown via `Response`.
- **Transient agent steps:** the `data-agent-step` chain-of-thought renders as an ephemeral strip attached to the in-flight assistant message and collapses when the turn finishes — never as a message, never persisted (it will be absent from history, and that is correct).
- **Composer:** AI Elements `PromptInput` pinned to the bottom of the column. Enter sends, Shift+Enter breaks a line; a character counter appears near the 4000 limit; while streaming the send button becomes **stop**; under a 429 the composer disables and shows the `Retry-After` countdown.
- **Scroll-up history:** reaching the top of the loaded transcript fetches the next (older) page per the backwards-pagination contract, prepending without scroll jump.

### Trips & profile screens

- **Trips list:** a card grid — title, destination, date range, `status` as a shadcn `Badge`, day count. Card click → detail.
- **Trip detail:** two-pane on desktop — the day-by-day **timeline** (Stage 4's `TripPreview` renderer) on the left, the **map** sticky on the right; stacked (timeline, then map) under `lg`. Header carries title + status with the `PATCH`-able controls (rename, status select) and delete.
- **Profile/Settings:** a single centred column of D8 forms in sections — profile, travel preferences, security (change password). No sidebar-within-a-page; the left app sidebar is the only navigation.

### Empty & edge states (fixed here because they encode contracts)

- **No threads:** the chat area shows a welcome block with AI Elements `Suggestion` chips (example travel prompts) — the first send creates the thread.
- **Refused first turn:** the decline renders in place (styled via `data-tripwire`), but **no sidebar entry appears** and the header stays "New conversation" — the blueprint makes the withheld-`X-Thread-Id` contract visible rather than surprising.
- **No trips:** an empty state pointing at chat ("plan one with the agent") with a `POST /trips` manual-create as the secondary action.
- **Pending approval on load:** the rehydrated confirmation card renders at the bottom of the transcript, above the composer.

### What the blueprint does NOT fix

Exact spacing, radii, shadows, typography scale, iconography details (HugeIcons per the preset), animation, and colour accents — all deferred to implementation with the `frontend-design` skill. The blueprint is the map; the skill draws the streets.

## Dependency table (destined for `docs/02-tech-stack.md`)

| Dependency | Rationale (hard-rule-1) |
|---|---|
| `react`, `react-dom` 19 | Fixed stack. |
| `vite` | Fixed build tool. |
| `tailwindcss` v4 | Fixed; shadcn theming. |
| `@ai-sdk/react` ^3 | `useChat` for the v6 UI message stream (pairs with backend `ai@6.0.244`). |
| `ai` ^6 | `DefaultChatTransport`, stream types, `readUIMessageStream`. |
| `ai-elements` (CLI) | shadcn-based AI/chat components; installs source, not a runtime dep. |
| `@tanstack/react-query` 5.101.4 | All non-chat fetching/caching/mutations. |
| `axios` 1.x | HTTP client + interceptors for single-flight refresh. |
| `react-router` ^8 | Routing (data mode, protected routes). |
| `react-map-gl` ^8.1 + `mapbox-gl` ^3 (≥3.5.0) | Declarative Mapbox GL v3 map for itinerary rendering (D4). |
| `react-hook-form` + `@hookform/resolvers` | Form state + Zod resolver; consumed exclusively through the D8 form layer. |
| `zod` ^4 | Boundary validation, mirrors backend (D5). |
| ~~`sonner`~~ | **Struck at stage 0 — do not install.** Recommended for Radix/React Aria projects; this scaffold is the **Base UI** generation, where the shadcn registry's own `toast` component (`@base-ui/react/toast`; exports `Toaster`, `toast`, `useToastManager`) is the answer and adds no dependency. |
| `vitest` + `@testing-library/react` (dev) | Minimal smoke tests. |
| **Rejected: `zustand`** | Not added — module holder + Context meets the need (D3). |
| **Rejected: `next-themes`** | Not added — Next-oriented; the shadcn Vite dark-mode uses a small custom `ThemeProvider` (Context + `.dark` class on `<html>`). |
| **Deferred: `date-fns`** | Arrives only with `DateTimeField`, which no Phase-4 feature needs (D8 deferral). |

## Risks & mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| AI SDK v6 client/server version skew | Med | High | Pin `ai@^6` + `@ai-sdk/react@^3` (never v4 — npm `latest` is now 4.0.58, which targets ai v7); assert the pair rule in the dependency table; smoke-test a real stream early in Stage 3. |
| AI Elements assume Next.js | Low | Med | Components ship a `"use client"` directive that Vite ignores; they wrap shadcn/ui and `useChat` and work on Vite + React. `Response` (streaming markdown) and `Confirmation` are the load-bearing ones — install and render early; if any component pulls a Next-only import, we own the source and strip it. **[verify at install]** |
| Approval continuation merge complexity | High | High | Primary: `prepareSendMessagesRequest` `api`-override to `/agent/chat/approval` (Stage 4). Fallback: manual `readUIMessageStream` + `setMessages` merge. Confirm server omits the continuation message id **[verify at install]**. |
| Ported D8 components target a different shadcn registry generation than the preset scaffolds | Med | Low | The components import the `Field` family, `InputGroup`, and Base-UI-style `render` props; verify against the `b1Z6BvbGa` output at Stage 2 and adjust imports — the pattern (FormBase render-prop over `Controller`) survives either generation. Lucide→HugeIcons swap is cosmetic and can be incremental. |
| `react-router-dom` name drift | High | Low | Install `react-router` (v8, ESM-only); update imports; recorded as [API DRIFT]. |
| Zod 4 + `@hookform/resolvers` compatibility | Low | Med | `@hookform/resolvers` 5.2.2 supports Zod 4; if the classic `zodResolver` hits the known resolver issue, use the `standardSchemaResolver` path. **[verify at install]** |
| `react-map-gl` React 19 support | Low | Med | v8.1 (current 8.1.2) supports React 19 + Mapbox GL v3 (requires `mapbox-gl >= 3.5.0`); lazy-load; if issues, fall back to direct `mapbox-gl` in an effect (D4 fallback). |
| Free-tier model quota slows live demo | Med | Med | Script the demo flows; pre-warm; keep prompts short; have a recorded fallback; surface `MODEL_UNAVAILABLE` 503 gracefully. |
| Mapbox free-tier map-load ceiling | Low | Low | Mapbox's pricing gives 50,000 free web map loads/month (a load is counted "every time Mapbox GL JS initializes on a webpage or in a web app"; overage bills at $5 per 1,000 loads) — ample for a thesis demo. Lazy-load the map so only trip-detail views count. |
| Stream 401 after body starts (no envelope) | Med | Med | Resolve auth *before* the stream: pre-flight refresh + pre-stream 401 retry in `authThreadFetch` (D7). |

## Thesis relevance

The frontend is where the thesis's core principles — **transparency** and **bounded autonomy** (docs/00-project-overview.md §3.2) — become *demonstrable* rather than merely implemented server-side.

| Thesis theme | Frontend demonstration |
|---|---|
| Bounded autonomy / human-in-the-loop | The HITL approval cards (Stage 4): the model cannot write preferences or save a trip without an explicit human approve/decline against a separate, JWT-scoped endpoint. This is the visible enactment of the approval-gated write tools. |
| Transparency of reasoning & action | Reasoning parts (collapsible), `Tool` call display, and the transient `data-agent-step` chain-of-thought make the agent's steps observable in real time. |
| Guardrails / scope control | `data-tripwire` rendering shows refusals as first-class, styled declines, demonstrating the three-layer scope guardrail to the user. |
| Trust boundaries | The `untrustedContent` "external content" hint surfaces the backend's trust marking to the user — data-provenance awareness in the UI. |
| Durable, auditable state | Trips as the source of truth, rendered as an itinerary timeline + map, and preferences as a closed versioned document, show the system's durable state directly. |
| Validation at every boundary | The D8 form layer mirrors the backend's Zod-at-the-boundary philosophy on the client: one schema is the source of a form's shape, enforced at input time — the same argument, both sides of the wire. |
| MCP-derived capability | The map and trip data ultimately trace to MCP-integrated tools (Mapbox MCP optional; travel-profile MCP), and the UI renders their durable outputs without assuming the agent can "see" a map. |

## Out of scope

- Deployment, hosting, production CORS/cookie-domain, CI/CD.
- Comprehensive/e2e test coverage; visual regression.
- i18n / RTL / localisation.
- Generated OpenAPI client.
- SSR/SSG/PWA/offline.
- Any new backend endpoint (the frontend consumes the existing 30 operations only).
- D8 field components without a Phase-4 consumer (`TextareaField`, `OtpField`, `DateTimeField` + `date-fns`).

## Phase-level Definition of Done

- [x] All six stages' DoDs met.
- [ ] **Pending the owner's pass.** A user can register/verify/login, chat with
      streaming responses, see agent steps and reasoning, hit a guardrail
      refusal, approve/decline a `save_trip` and an `update_preferences`, reload
      mid-approval and recover, browse trips with a working map, edit preferences
      and see them affect the next turn, and manage account/password — all
      against the live backend with in-memory-only access tokens and
      single-flight refresh. *Every one of these was verified per stage against
      the live backend (17 + 25 + 38 + 50 checks) and by the stage-2 browser
      pass; what is outstanding is the single end-to-end walk of the whole
      sequence in one sitting. There is no browser automation in this project, so
      this box is a person's to tick — the script is in stage 6's plan file.
      Budget ~8 chat turns plus 3 approval turns against a 20/day quota.*
- [x] Every form in the application is built from the D8 layer (`FormBase` +
      fields) over a feature Zod schema; no inline `Controller`s.
- [x] `docs/06-frontend-conventions.md` finalised and registered in
      `CLAUDE.md §2/§8`; Plan 04 registered in `CLAUDE.md §4`; the Phase-5
      handoff note written (**`§4.9`**, not `§4.8` — `§4.8` is this phase's own
      stage log, and the handoff is the §4.2/§4.7 category);
      `frontend/README.md` present.
- [x] Dependency table merged into `docs/02-tech-stack.md` (§7.1–§7.2.3); three
      agent skills registered in `docs/07-agent-skills.md` — in **§3 Installed**,
      not §5, which correctly reads "nothing is currently pending".
- [x] Smoke tests pass; comprehensive FE testing explicitly recorded as deferred
      (`06-frontend-conventions.md` §12).
