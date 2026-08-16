# Itinera — frontend

> **This file is still the shadcn scaffold's generic template below the fold.**
> Plan 04 stage 6 replaces it with a real README. Until then the authorities are
> [`docs/06-frontend-conventions.md`](../docs/06-frontend-conventions.md) for how
> this project is written, [`docs/plans/04-frontend.md`](../docs/plans/04-frontend.md)
> for what is being built, and `CLAUDE.md` §7 for the commands.
>
> Setup: `npm install`, `cp .env.example .env`, `npm run dev` (port 5173). The dev
> server proxies `/api/v1` to the backend on `:3000`, which must be running — see
> the comment in `vite.config.ts` for why that proxy is load-bearing.

---

The Vite + React + TypeScript + shadcn/ui template text follows.

## Adding components

To add components to your app, run the following command:

```bash
npx shadcn@latest add button
```

This will place the ui components in the `src/components` directory.

## Using components

To use the components in your app, import them as follows:

```tsx
import { Button } from "@/components/ui/button"
```
