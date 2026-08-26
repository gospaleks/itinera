# Itinera frontend

A Vite 8 + React 19 + TypeScript single-page application: the chat surface, the
approval cards, the trips and the profile screens for Itinera's agent. See the
repository [`README.md`](../README.md) for what Itinera is.

It is an **independent npm project**. There is no root `package.json`, and
`backend/` and `frontend/` share nothing but the wire contract in
[`docs/04-api-contract.md`](../docs/04-api-contract.md). Every command below runs
from this directory.

Phase 4 is complete. The frontend adds **no backend endpoint** — it consumes the
existing 23 paths / 30 operations.

## Running

The backend must be up, and it needs its own infrastructure:

```bash
# repository root
docker compose up -d

# backend/
npm run start:dev          # http://localhost:3000/api/v1

# frontend/
cp .env.example .env
npm ci
npm run dev                # http://localhost:5173
```

The dev server proxies `/api/v1` to `:3000`, and **that proxy is load-bearing
rather than convenient** — the reason is `X-Thread-Id`, not the refresh cookie.
Read the comment at the top of [`vite.config.ts`](vite.config.ts) before
changing it.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Vite dev server on 5173, with the `/api/v1` proxy |
| `npm run build` | `tsc -b` then `vite build` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | `tsc -b` — **not** `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run test` | The Vitest smoke suite (~4 s) |
| `npm run test:watch` | The same, in watch mode |
| `npm run format` | Prettier over `**/*.{ts,tsx}` |
| `npm run format:check` | The same glob, read-only — what the pre-commit hook runs |

Two traps worth repeating, both of which fail *quietly*:

- **`typecheck` is `tsc -b`.** The scaffold shipped `tsc --noEmit`, which
  resolves `tsconfig.json` — a solution-style file with `"files": []` — and so
  compiled nothing while exiting 0. A green typecheck from before this was fixed
  proves nothing.
- **`npx shadcn@latest add <component>` must run inside `frontend/`.** From the
  repository root it finds no `components.json`, reports an empty project with no
  error, and every later instruction reads from nothing.

## Configuration

`.env` is copied from `.env.example` and is separate from the backend's. Only
`VITE_`-prefixed variables reach the browser, **every one of them is public** —
Vite inlines them into the shipped bundle — and
[`src/config/env.ts`](src/config/env.ts) is the only module allowed to read them.

| Variable | Required | Purpose |
|---|---|---|
| `VITE_API_URL` | yes | Base URL for every API call. Relative (`/api/v1`) so the dev proxy makes it same-origin |
| `VITE_MAPBOX_TOKEN` | no | Public Mapbox token (`pk.*`) for the itinerary map. Absent, the trip screen renders its timeline in one column and does not fail. Unrelated to the backend's `MAPBOX_ACCESS_TOKEN` |

## Developing the chat without spending model quota

The chat model's free tier is **5 requests a minute and 20 a day**, and several
states this UI must handle cannot be produced against a healthy backend at all.
So `?stream=<scenario>` on `/chat` replaces the transport with a scripted stream:

```
http://localhost:5173/chat?stream=approval
http://localhost:5173/chat?stream=multi-step
```

The second one is the slow one on purpose: a turn of three model calls with its
mid-turn pauses left in, which is the only way to watch the activity indicator
walk `Thinking… → Gathering data… → Analysing the results… → Still analysing…`
without waiting for a bad day upstream.

Scenarios are listed in
[`src/features/chat/transport/scriptedTransport.ts`](src/features/chat/transport/scriptedTransport.ts),
whose fixtures are copied from live wire output. It is **development only** —
guarded by `import.meta.env.DEV`, and verified absent from the production bundle.

`?stream=selection` covers the option cards, and the selection fixture is not
hand-written: `backend/test/selection-wire.e2e-spec.ts` records it from the real
tool through the real stream under `RECORD_WIRE=1`, and its assertions run on
every backend suite. So a change to the wire reddens a spec instead of rotting a
fixture — which is what a hand-written approval fixture did in phase 4, where it
had never worked because nothing compared it to reality.

**There is deliberately no `?stream=booking`.** `create_booking` renders through
the same `ApprovalCard` as every other gated write, so `?stream=approval` already
exercises the component with a different tool name in an identical shape. A third
fixture for a covered component is one nobody opens.

## Bookings

`/bookings` lists what the agent reserved, grouped `Active` / `Past`, with cancel
behind a `ConfirmationDialog`; the rows also appear on the trip they belong to.
The nav entry is filtered on `capabilities.supply` from `GET /agent/status`,
while **the route stays registered whatever the capability says** — a 404 would
turn a bookmark into a dead link, and the page degrades correctly on its own.

The one moving part is a **hold counting down**, and it never relabels itself.
Expiry is the server's to declare — it settles a lapsed hold as it answers a read
— so past the deadline the client invalidates the list and renders whatever comes
back. A client that decided expiry itself would show an expired badge on a hold
that is still live whenever a browser clock ran fast.

## Testing

`npm run test` runs a deliberately partial suite: the application boots, the
token holder, the query-key law, the D8 form layer, the chat's activity-phase
derivation, and two static scans that enforce the `import.meta.env` and
path-literal boundaries. Expect the **first** run to be far slower than the
warm ~4 s — building the jsdom environment dominates it, and the spec that loses
that race is `app.test.tsx`'s boot gate. Re-run once before investigating a
failure. Comprehensive
frontend testing is **recorded as deferred**, not overlooked — the thesis
contribution is the agentic architecture, which the backend's 687 specs carry.

**There is no browser automation.** Routing beyond the boot redirect, scrolling,
streaming, approvals and the map are verified by a person. See
[`docs/06-frontend-conventions.md`](../docs/06-frontend-conventions.md) §12 for
what that leaves uncovered and why.

## Where the rules are

| Question | Document |
|---|---|
| How is this project written? | [`docs/06-frontend-conventions.md`](../docs/06-frontend-conventions.md) — folder and naming law, the data layer, the D8 form law, the layout law, the chat law |
| What does the API do? | [`docs/04-api-contract.md`](../docs/04-api-contract.md), and `backend/openapi.json` |
| Why is it built this way? | [`docs/plans/04-frontend.md`](../docs/plans/04-frontend.md) — decisions D1–D8 with their rationale. Read its stage departure blocks: several stages correct the plan rather than the code |
| Which dependency, and why that one? | [`docs/02-tech-stack.md`](../docs/02-tech-stack.md) §7 |

## Adding a shadcn component

The CLI owns `src/components/ui/` **and** `src/hooks/`. Run it from here:

```bash
npx shadcn@latest add <component>
npx shadcn@latest info          # the project context the shadcn skill reads
```

The primitive base is **Base UI**, not Radix: a custom trigger uses the `render`
prop, never `asChild`, and most shadcn examples found by searching are the Radix
generation and will not compile. Two generated files carry a `LOCAL EDIT`
comment naming what `--overwrite` would lose — check for one before overwriting.
