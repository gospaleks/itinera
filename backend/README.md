# Itinera backend

NestJS 11 API on the Express platform. See the repository [`README.md`](../README.md)
for what Itinera is, and [`docs/`](../docs/) for architecture, conventions and the
active plan.

> Expanded in stage 8 of `docs/plans/01-bootstrap-and-auth.md` with the full flow
> documentation. What is here is accurate for the current state.

## Running

Infrastructure must be up first (`docker compose up -d` from the repository root).

```bash
cp .env.example .env    # then generate the two JWT secrets, see below
npm ci
npm run start:dev       # http://localhost:3000/api/v1
```

Generate each secret separately — they must differ, and the process refuses to
start if they do not:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

## Scripts

| Script | Purpose |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build` | Compile to `dist/` |
| `npm run lint` | ESLint with `--fix` |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests |
| `npm run openapi:export` | Rebuild and write `openapi.json` |

Regenerating `openapi.json` is part of the definition of done for any endpoint
change — it is committed, so a contract change shows up as a diff in review.

## Configuration

Every variable is declared in [`src/config/env.schema.ts`](src/config/env.schema.ts)
and validated at startup; a missing or malformed value crashes the process with
the variable named. `.env.example` mirrors that schema exactly — when one
changes, both change.

The schema enforces security floors, not just types: JWT secrets of at least 32
characters that must differ from each other, argon2 parameters at or above the
OWASP baseline, and no wildcard CORS origin in production. Lowering a value in
`.env` cannot quietly weaken authentication.

## Endpoints

| URL | |
|---|---|
| <http://localhost:3000/api/v1> | API |
| <http://localhost:3000/api/docs> | Swagger UI |
| <http://localhost:3000/api/docs-json> | OpenAPI document |
| <http://localhost:8025> | Mailpit, captured email |
