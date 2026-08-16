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
  app/            # providers.tsx, router.tsx                    (stage 1–2)
  features/
    auth/ chat/ threads/ trips/ profile/
                  # each: components/, hooks/, api/schemas.ts, *Page.tsx
  components/
    ui/           # shadcn/ui — CLI-owned, see §2.2
    forms/        # FormBase.tsx + fields/                        (stage 2)
    common/       # cross-feature shared components
    theme/        # ThemeProvider, ModeToggle
  lib/            # axios.ts, queryClient.ts, authToken.ts, errors.ts, utils.ts
  test/           # smoke tests + setup                           (stage 6)
  env.ts          # the only reader of import.meta.env — see §5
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

`src/env.ts` is the only module allowed to touch `import.meta.env`, mirroring the
backend's `process.env` boundary (`CLAUDE.md` §4.2.4) for the same reason: a
variable read inline where it is used is a variable nobody can enumerate.

Every `VITE_`-prefixed value is **public** — Vite inlines it into the shipped
bundle. No secret may ever be added. `.env.example` is committed and must stay in
sync with `src/env.ts`; `.env` is git-ignored by the repository root.

`VITE_MAPBOX_TOKEN` is optional and the UI must treat it as such: no token means
the trip screen renders its timeline without a map, not that it fails.

## 6. The dev proxy, and why it is not optional

`vite.config.ts` proxies `/api/v1` to `http://localhost:3000`, and `VITE_API_URL`
is the relative `/api/v1` rather than an absolute URL.

**Plan 04 stage 0 gives the wrong reason for this** ("so the refresh cookie is
same-origin"). The refresh cookie is `sameSite: 'strict'`, and a *site* is a
registrable domain — the port is not part of it — so `localhost:5173` and
`localhost:3000` are the same site and the cookie is sent either way. The backend
also already lists `http://localhost:5173` in `CORS_ORIGINS`.

The real reason is **`X-Thread-Id`**. Under CORS a script may read only the seven
safelisted response headers unless the server sends `Access-Control-Expose-Headers`,
and the backend's `enableCors()` sets no `exposedHeaders`. Cross-origin,
`res.headers.get('X-Thread-Id')` is therefore `null` — silently, with no error —
and the thread-capture contract (`CLAUDE.md` §4.7.1) breaks in a way that looks
like an application bug. Same-origin dev traffic is never subject to CORS, so the
header is simply readable.

This is a constraint on deployment, which phase 4 defers: serve both from one
origin, or add `exposedHeaders: ['X-Thread-Id']` to the backend's CORS options.

## 7. Where plan 04 is already known to be wrong

Recorded here rather than only in the plan, because this is the document a
frontend session reads first. Each row is a place following the plan literally
produces broken or non-idiomatic code.

| Plan 04 says | What is true |
|---|---|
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

## 9. Data layer (stage 1)

*To be written by plan 04 stage 1: the module token holder, the axios instance
and its single-flight refresh interceptor, the TanStack Query `defaultQueryFn`,
the query-key law, and the error-envelope helper.*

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
