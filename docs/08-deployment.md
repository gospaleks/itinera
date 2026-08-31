# 08 — Deployment

> How Itinera is deployed, why it is deployed that way, and the exact steps to
> stand it up from nothing.
>
> Status: living document. Last updated 2026-08-31.
>
> Read [`adr/0007`](adr/0007-one-registrable-domain-for-the-deployed-system.md)
> first if you are changing a hostname. The domain layout is not cosmetic — it is
> what keeps the refresh cookie working, and getting it wrong breaks
> authentication silently rather than loudly.

---

## 1. Topology

| Piece | Where | Why there |
|---|---|---|
| SPA (`frontend/`) | Vercel, `itinera.gospaleks.rs` | Static build, global CDN, preview deployments per pull request, free |
| API (`backend/`) | Azure App Service for Containers, Linux, **B1**, `itinera-api.gospaleks.rs` | Runs the committed `Dockerfile` unchanged; Always On keeps a warm process, which matters for a live demo |
| PostgreSQL | Neon, `?sslmode=verify-full` | Managed, supports both `postgis` and `vector`, free tier |
| Image registry | `ghcr.io/gospaleks/itinera/api` | Free and private; no Azure Container Registry to pay for |
| SMTP | `gospaleks.rs` webmail, account `itinera@gospaleks.rs` | Nodemailer speaks plain SMTP; no provider SDK enters the tree |

Branches: **`dev` is where work happens and never deploys. `main` deploys.**
A merge into `main` triggers `deploy-backend.yml` for the API and Vercel's own
Git integration for the SPA.

### 1.1 The one rule

Both hostnames are subdomains of **`gospaleks.rs`**. That is the whole reason
authentication survives the split: the browser's call from the SPA to the API is
cross-**origin** (so CORS applies) but same-**site** (so the
`sameSite: 'strict'` refresh cookie is still sent). Move either half to a
different registrable domain — `*.vercel.app`, `*.azurewebsites.net`, a second
domain — and every session dies fifteen minutes after sign-in with nothing in
any log to say why. ADR-0007 has the full reasoning and the two rejected
alternatives.

---

## 2. DNS

Records on `gospaleks.rs`, in Cloudflare. **Both must be "DNS only" — the grey
cloud, not the orange one.**

| Type | Name | Value | Proxy |
|---|---|---|---|
| `CNAME` | `itinera` | *(the value **Vercel** shows for this project, see §7)* | DNS only |
| `CNAME` | `itinera-api` | `<app-name>.azurewebsites.net` | DNS only |
| `TXT` | `asuid.itinera-api` | *(Azure's `customDomainVerificationId`, see §5.4)* | — |

**Two of the three values cannot be written down in advance, and one of them
used to be guessable.** Vercel now issues a **per-project** CNAME target — a
value like `d1d4fc829fe7bc7c.vercel-dns-017.com`, not the universal
`cname.vercel-dns.com` that older guides give — so it is read out of the Vercel
project after the domain is added there, and copied exactly, trailing dot
included. Azure's `asuid` value likewise exists only once the Web App does.
That is why the walkthrough in §9 adds each record at the point its value is
known rather than in one DNS step at the start.

Proxying breaks three things at once, and only the first is obvious:

1. **Certificates.** Azure and Vercel both validate ownership by resolving the
   record, then issue their own managed certificate. Behind a proxy the record
   resolves to Cloudflare's addresses and validation fails. You would then have
   to upload a Cloudflare Origin certificate to App Service by hand and renew it
   yourself.
2. **Streaming.** `POST /agent/chat` holds a response open for the length of a
   model turn. Cloudflare's free tier caps an origin response at 100 seconds and
   may buffer a chunked body — a proxy that waits for a complete body turns the
   streaming chat into a long pause followed by the whole answer at once.
3. **`X-Forwarded-For`.** One extra hop, so `TRUST_PROXY` becomes `2` and
   getting it wrong silently disables rate limiting. See §4.

---

## 3. Neon

Create one project, one database, one role. Copy the connection string and
**edit it**:

```
postgresql://<user>:<password>@<endpoint>.<region>.aws.neon.tech/itinera?sslmode=verify-full
```

- **`?sslmode=verify-full`**, not Neon's default `?sslmode=require&channel_binding=require`.
  `channel_binding` is a libpq parameter that `pg-connection-string` does not
  implement, and on `pg@8.22` a bare `sslmode=require` prints a deprecation
  warning on every boot. `verify-full` gives full certificate verification
  against Node's bundled roots, which Neon's public certificate satisfies. No
  code change is needed for any of this — the string is parsed identically by
  the Drizzle pool and by Mastra's `PostgresStore`, which both call
  `new Pool({ connectionString })`.
- **One string, two pools.** `drizzle.provider.ts` opens one and
  `storage.config.ts` opens another (`max: 10` and Mastra's default), which is
  well inside Neon's connection limit.
- **No `DATABASE_URL_TEST` in production.** It is required only under
  `NODE_ENV=test`.

### 3.1 Extensions

Migration `0000_enable_extensions.sql` runs `CREATE EXTENSION postgis` and
`CREATE EXTENSION vector`. Neon supports both, so the migration applies with no
change. Nothing in the schema uses either yet — they are enabled early on
purpose, because adding an extension to a database that already holds data is a
change to live infrastructure (`01-architecture.md` §7).

### 3.2 The compute allowance, and the trap

Neon's free plan gives **100 CU-hours per project per month** and suspends the
compute after **5 minutes** of inactivity. At the default size that is roughly
400 hours a month against 744 hours in a month — so the database is expected to
sleep, and an idle app is what pays for the demo.

**Anything that touches the database on a timer defeats this.** A monitor
polling `GET /api/v1/health/ready` every 30 seconds keeps the compute awake
around the clock and exhausts the month's allowance in about seventeen days,
after which the project's compute is suspended until the next billing period.
That is why the App Service health probe points at `/health/live`, which checks
nothing — see §6.

---

## 4. `TRUST_PROXY`

App Service terminates TLS and forwards the request, so the socket address
Express sees is the platform's, not the caller's. Left alone:

- `ThrottlerGuard` buckets on `req.ip`, so **every caller shares one bucket** —
  the global limit of 100/min becomes a limit on the whole application;
- the `ip` audit column on `refresh_tokens` records the load balancer for every
  session.

Set too eagerly it is just as bad: with `trust proxy` on and nothing actually in
front, a client dictates its own `X-Forwarded-For` and resets its own rate-limit
bucket on every request.

So it is a **hop count** from configuration, default `0`:

| Topology | `TRUST_PROXY` |
|---|---|
| Local development, CI, the e2e suite | `0` |
| Azure App Service, DNS-only records | `1` |
| Azure App Service behind a proxying CDN | `2` |

`main.ts` installs `forwardedForNormaliser()` alongside it and only alongside
it. Some Azure front ends append the client's *source port* to
`X-Forwarded-For` (`1.2.3.4:52134`), which Express does not strip — `req.ip`
would then be unique per TCP connection and the rate limits would stop existing
with no error anywhere. Stripping is a no-op when there is no port, so the
middleware is correct whether or not the platform does it, which is deliberate:
this is somebody else's proxy and no test here can pin its behaviour.

---

## 5. Azure App Service — one-off setup

Everything below is run once, by hand. The workflow does not create
infrastructure; it deploys to infrastructure that exists.

### 5.0 Portal or CLI

The `az` commands below are the record of *what* must be true; the portal does
the same things and is easier to follow the first time. Four portal-specific
traps are worth knowing before starting, because each one is silent:

1. **Pick Basic B1 explicitly.** The create form defaults to a Premium plan.
   B1 is the cheapest tier that offers Always On and managed certificates, and
   the free tier offers neither.
2. **"Advanced edit" on the environment variables replaces the entire list.**
   Creating the Web App from a private registry writes three
   `DOCKER_REGISTRY_SERVER_*` settings and `WEBSITES_PORT` for you; pasting a
   JSON array over them deletes them, and the app then cannot pull its own
   image. Append to what is there rather than replacing it.
3. **"Download publish profile" is unavailable until SCM basic authentication
   is switched on**, so do that first (§5.5). The button either greys out or
   returns an error that does not mention basic auth.
4. **Adding a custom domain in the portal creates and binds the managed
   certificate in the same step**, which is nicer than the CLI's three
   commands — but only if the DNS records are already in place and resolving.
   The panel shows the `CNAME` and `asuid` `TXT` values to add.

Expect the app to answer **503** from creation until the first deploy: it is
configured to run an image that does not exist in the registry yet. That is the
correct intermediate state, not a mistake.

Set these first:

```bash
RG=itinera-rg
APP=itinera-api            # must be globally unique
LOCATION=westeurope
PLAN=itinera-plan
IMAGE=ghcr.io/gospaleks/itinera/api:latest
```

### 5.1 Plan and Web App

```bash
az group create --name $RG --location $LOCATION

# B1 rather than F1: the free tier does not offer Always On, and without it the
# app unloads after 20 minutes idle and cold-starts the next visitor.
az appservice plan create --name $PLAN --resource-group $RG \
  --location $LOCATION --is-linux --sku B1

az webapp create --name $APP --resource-group $RG --plan $PLAN \
  --deployment-container-image-name $IMAGE

az webapp update --name $APP --resource-group $RG --https-only true
az webapp config set --name $APP --resource-group $RG --always-on true
```

### 5.2 Pulling from a private GHCR package

The image is private, so App Service needs credentials. Create a GitHub personal
access token (classic) with **`read:packages` only** — it needs nothing else.

```bash
az webapp config appsettings set --name $APP --resource-group $RG --settings \
  DOCKER_REGISTRY_SERVER_URL=https://ghcr.io \
  DOCKER_REGISTRY_SERVER_USERNAME=gospaleks \
  DOCKER_REGISTRY_SERVER_PASSWORD='<read:packages PAT>' \
  WEBSITES_PORT=3000
```

`WEBSITES_PORT=3000` tells the platform which port the container listens on. It
must match `PORT`, which the application reads from its own configuration.

### 5.3 Application settings

Everything in `backend/.env.example`, with production values. Set them in one
call so a partial update cannot leave the app booting against half a
configuration — `env.schema.ts` validates at startup and the process refuses to
start rather than running degraded, which is the behaviour you want but does
mean a typo here is a failed deployment.

```bash
az webapp config appsettings set --name $APP --resource-group $RG --settings \
  NODE_ENV=production \
  PORT=3000 \
  TRUST_PROXY=1 \
  API_URL=https://itinera-api.gospaleks.rs \
  FRONTEND_URL=https://itinera.gospaleks.rs \
  CORS_ORIGINS=https://itinera.gospaleks.rs \
  DATABASE_URL='<the Neon string from §3>' \
  JWT_ACCESS_SECRET='<48 random bytes, base64>' \
  JWT_REFRESH_SECRET='<48 different random bytes, base64>' \
  JWT_ACCESS_TTL=15m \
  JWT_REFRESH_TTL=7d \
  ARGON2_MEMORY_COST=19456 \
  ARGON2_TIME_COST=2 \
  ARGON2_PARALLELISM=1 \
  EMAIL_VERIFICATION_TTL_HOURS=24 \
  PASSWORD_RESET_TTL_MINUTES=30 \
  MAIL_HOST=mail.gospaleks.rs \
  MAIL_PORT=465 \
  MAIL_SECURE=true \
  MAIL_USER='itinera@gospaleks.rs' \
  MAIL_PASSWORD='<mailbox password>' \
  MAIL_FROM_NAME=Itinera \
  MAIL_FROM_ADDRESS='itinera@gospaleks.rs' \
  AGENT_MODEL=google/gemini-3.6-flash \
  AGENT_MODEL_LITE=google/gemini-3.5-flash-lite \
  GOOGLE_GENERATIVE_AI_API_KEY='<key>' \
  MAPBOX_ACCESS_TOKEN='<pk.… token>' \
  SUPPLY_PROVIDER=simulated \
  SEED=42
```

Notes that are not obvious:

- **The two JWT secrets must differ.** A `superRefine` rejects equal ones, and
  the process will not boot.
- **`CORS_ORIGINS` must not be `*`** in production — rejected for the same
  reason `credentials: true` is set: a wildcard with credentials would expose
  the refresh cookie to any site that asks.
- **`MAIL_SECURE=true` goes with port 465**; a host offering STARTTLS on 587
  wants `MAIL_SECURE=false`. Most shared-hosting webmail requires `MAIL_USER` to
  be the full address rather than the local part.
- **`MAPBOX_ACCESS_TOKEN` is optional.** Without it the agent honestly reports
  that it cannot see maps, and the deployment still works — that degraded mode
  is the one every spec in the suite runs in. The `Dockerfile` warms the npx
  cache for `@mapbox/mcp-server@0.14.0` so the first chat turn needing a map
  does not wait on a registry download.
- **`VITE_MAPBOX_TOKEN` is a different credential** for a different purpose (the
  trip-detail map, rendered in the browser) and lives in the Vercel project.

### 5.4 Custom domain and certificate

DNS from §2 must resolve before this. The verification id:

```bash
az webapp show --name $APP --resource-group $RG \
  --query customDomainVerificationId -o tsv
```

Put that value in the `TXT` record at `asuid.itinera-api`, wait for propagation, then:

```bash
az webapp config hostname add --webapp-name $APP --resource-group $RG \
  --hostname itinera-api.gospaleks.rs

az webapp config ssl create --name $APP --resource-group $RG \
  --hostname itinera-api.gospaleks.rs

# Bind the managed certificate the previous command created.
THUMB=$(az webapp config ssl list --resource-group $RG \
  --query "[?subjectName=='itinera-api.gospaleks.rs'].thumbprint" -o tsv)

az webapp config ssl bind --name $APP --resource-group $RG \
  --certificate-thumbprint "$THUMB" --ssl-type SNI
```

### 5.5 The publish profile — and the setting that blocks it

`azure/webapps-deploy` authenticates with a publish profile rather than a
service principal, because an Azure for Students subscription usually lives in a
university tenant where a student cannot register an AAD application. A publish
profile needs no directory permission at all.

**Azure disables SCM basic authentication by default on new App Services, and
the publish profile does not work without it.** This is the single most common
reason the deploy step fails with a 401 that names nothing useful:

```bash
az resource update --resource-group $RG --namespace Microsoft.Web \
  --resource-type basicPublishingCredentialsPolicies \
  --name scm --parent sites/$APP --set properties.allow=true

az webapp config appsettings set --name $APP --resource-group $RG \
  --settings WEBSITE_WEBDEPLOY_USE_SCM=true
```

Then download the profile and store it as a repository secret:

```bash
az webapp deployment list-publishing-profiles --name $APP \
  --resource-group $RG --xml
```

---

## 6. Health probes

```bash
az webapp config set --name $APP --resource-group $RG \
  --generic-configurations '{"healthCheckPath": "/api/v1/health/live"}'
```

**`/health/live`, deliberately, and not `/health/ready`.** The two are different
questions and this is the one place the difference is expensive:

- `/health/live` checks nothing. It answers as soon as the process is listening,
  which is exactly what a restart decision should be based on — a liveness probe
  that fails because the database is down invites a restart that cannot fix
  anything.
- `/health/ready` opens a connection to PostgreSQL **and** to SMTP. Polled on a
  schedule it keeps the Neon compute awake permanently and exhausts the monthly
  allowance (§3.2), and it hands the mail host the power to take the API out of
  rotation.

`/health/ready` is still the right check to run **once** after a deploy, which is
what the last step of `deploy-backend.yml` does, and by hand when something looks
wrong. Both probes skip the throttler, so neither can be rate-limited into
looking unhealthy.

---

## 7. Vercel

The SPA deploys through Vercel's own Git integration — no workflow file. That
buys preview deployments on every pull request, which a GitHub Actions build
would not.

Project settings:

| Setting | Value |
|---|---|
| Root Directory | `frontend` |
| Framework Preset | Vite |
| Production Branch | `main` |
| Build / Output | from `frontend/vercel.json` |

Environment variables, **Production** scope:

```
VITE_API_URL=https://itinera-api.gospaleks.rs/api/v1
VITE_MAPBOX_TOKEN=pk.…
```

`frontend/vercel.json` carries the SPA fallback (`/(.*)` → `/index.html`, applied
after the filesystem check, so real assets are still served), immutable caching
for the content-hashed `assets/` output, and the response headers a static site
should send.

**Preview deployments point at the production API.** They are served from
`*.vercel.app`, which is a different site, so the refresh cookie does not travel
and a preview cannot hold a session past the access token's fifteen minutes
(§1.1). Previews are for looking at a screen, not for testing authentication —
that is what `npm run dev` against a local backend is for.

### 7.1 The domain

In the Vercel project: **Settings → Domains → Add**, enter
`itinera.gospaleks.rs`. Vercel then shows the **CNAME target for this project**
— a per-project hostname, not the universal `cname.vercel-dns.com` that older
guides give. Copy it exactly, trailing dot included, into the Cloudflare
`CNAME` record for `itinera` (grey cloud). Vercel issues and renews the
certificate once the record resolves.

---

## 8. GitHub configuration

Repository **secrets**:

| Name | Value |
|---|---|
| `AZURE_WEBAPP_PUBLISH_PROFILE` | the whole XML from §5.5 |
| `DATABASE_URL` | the Neon string from §3 |

Repository **variables**:

| Name | Value |
|---|---|
| `AZURE_WEBAPP_NAME` | the App Service name |

`GITHUB_TOKEN` is supplied by Actions and is what pushes to `ghcr.io`; the
workflow requests `packages: write` for it. Nothing else is needed — the
`read:packages` PAT from §5.2 lives in App Service, not here.

The workflow uses a `production` environment. Adding a required reviewer to it
in the repository settings turns every merge to `main` into a manual approval,
which is worth doing before the defence and not before that.

---

## 9. First deployment, step by step

The sections above are reference — what each piece is and why. This is the
order to do them in, once, from nothing.

**The order is not arbitrary.** Three things constrain it, and each one is a
step that cannot be moved earlier:

- The **certificate** cannot be created until the custom domain is bound, and
  the domain cannot be bound until Azure has issued a verification id — which
  exists only once the Web App does.
- The **health check** at the end of the deploy workflow calls
  `https://itinera-api.gospaleks.rs`, so DNS *and* the certificate must already be in
  place the first time the workflow runs, or the deploy succeeds and the
  workflow still fails on its last step.
- The **Vercel CNAME value** is per project and only exists after the domain is
  added there, so that record is written last.

Nothing here is a subdomain-reachability problem: Azure's "the app must be
reachable from the internet" requirement applies to **root** domains, and
`itinera-api.gospaleks.rs` is a subdomain. The certificate can therefore be issued
before anything is deployed.

### Step 1 — Neon

1. Create an account and a project. One project, one database named `itinera`.
2. Copy the connection string and edit it per §3: replace the trailing
   `?sslmode=require&channel_binding=require` with **`?sslmode=verify-full`**.
3. Keep it. Steps 3 and 4 both need it.

Nothing else — the extensions and every table are created by the migration in
step 7.

### Step 2 — The mailbox

1. Create `itinera@gospaleks.rs` in the hosting control panel.
2. Note the SMTP **host**, **port**, and whether it is implicit TLS (usually
   465) or STARTTLS (usually 587). Port 465 means `MAIL_SECURE=true`; 587 means
   `false`. Getting this pair wrong is the most common mail misconfiguration and
   it surfaces only when the first verification email fails to send.
3. `MAIL_USER` is almost always the **full address**, not the local part.

### Step 3 — GitHub

In the repository, **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Secret | `DATABASE_URL` | the string from step 1 |
| Variable | `AZURE_WEBAPP_NAME` | the App Service name you are about to create |

`AZURE_WEBAPP_PUBLISH_PROFILE` is added in step 5, once it exists.

Until all three are set, the deploy workflow stops at its first step and says
which are missing — it will not build or migrate against a half-configured
repository.

> The GitHub Actions extension in VS Code marks every `secrets.*` and `vars.*`
> reference with *"Context access might be invalid"* until the value exists
> here. Those are warnings about repository settings, not errors in the
> workflow, and they clear once this step is done.

### Step 4 — Azure, part one: the app

Run §5.1 (resource group, B1 Linux plan, Web App, HTTPS-only, Always On), then
§5.2 (GHCR pull credentials and `WEBSITES_PORT`), then §5.3 (every application
setting).

At this point the app exists and answers **503** — there is no image in the
registry yet. That is expected and does not block anything below.

Two values in §5.3 to get right rather than fast:

- the two **JWT secrets must differ from each other**, or the process refuses to
  boot;
- `CORS_ORIGINS` is `https://itinera.gospaleks.rs` — the SPA's origin, not the
  API's.

### Step 5 — Azure, part two: publishing credentials

Run §5.5: enable SCM basic authentication, set `WEBSITE_WEBDEPLOY_USE_SCM`,
download the publish profile, and store the whole XML as the
`AZURE_WEBAPP_PUBLISH_PROFILE` secret.

**Do this even though it looks optional.** Azure disables SCM basic auth by
default on new App Services and the publish profile silently does not work
without it; the symptom is a 401 in the deploy step that names nothing.

Then set the health check path (§6) — `/api/v1/health/live`, not `/health/ready`.

### Step 6 — DNS and the certificate

1. Get the verification id:
   ```bash
   az webapp show --name $APP --resource-group $RG \
     --query customDomainVerificationId -o tsv
   ```
2. In Cloudflare, add **both** records, **grey cloud (DNS only)**:
   - `CNAME` `itinera-api` → `<app-name>.azurewebsites.net`
   - `TXT` `asuid.itinera-api` → the value from step 1
3. Wait until they resolve (`nslookup itinera-api.gospaleks.rs`), then bind the hostname
   and create and bind the managed certificate — the three commands in §5.4.

`https://itinera-api.gospaleks.rs` now answers 503 over a valid certificate. That is
exactly the state the first deploy expects.

### Step 7 — Deploy the API

Merge `dev` into `main`, or run **Deploy backend** manually from the Actions tab.

The workflow checks its configuration, builds the image, **runs the migrations
with that same image**, deploys it, then waits for `/health/live` and finally
asserts `/health/ready`. When it goes green the API is live and the database has
its schema, `postgis` and `vector` included.

If it fails, read §10 — the failure is almost always one of four things.

### Step 8 — Vercel

1. **Add New → Project**, import the repository.
2. Set **Root Directory** to `frontend`. Framework is detected as Vite; the
   build and output settings come from `frontend/vercel.json`.
3. Set **Production Branch** to `main`.
4. Add the two Production environment variables from §7:
   `VITE_API_URL=https://itinera-api.gospaleks.rs/api/v1` and `VITE_MAPBOX_TOKEN`.
5. Deploy once.
6. **Settings → Domains → Add** `itinera.gospaleks.rs`, read the per-project
   CNAME target Vercel shows, and add it in Cloudflare as `CNAME` `itinera`,
   grey cloud (§7.1).

### Step 9 — Prove it works

Open `https://itinera.gospaleks.rs` and, in this order:

1. **Register an account.** This is the first thing that exercises SMTP for
   real; the verification email should arrive within a few seconds.
2. **Reload the page while signed in.** If you are still signed in, the refresh
   cookie is travelling and the domain layout is right. If you are bounced to
   `/login`, stop and re-read §1.1 — something is on the wrong registrable
   domain.
3. **Send one chat message.** That spends 1 of the day's 20 model requests and
   proves the agent, the database and the model key together.

There is no production seed. `npm run db:seed` creates development accounts with
known passwords and has no business running against a deployed database.

---

## 10. When the first deploy fails

Four causes account for almost everything, and each has a distinctive symptom.

| Symptom | Cause | Fix |
|---|---|---|
| Deploy step fails with **401** and no useful message | SCM basic auth disabled | §5.5 — the two commands, then download the publish profile **again** |
| Workflow stops immediately, naming a secret or variable | Step 3 incomplete | Add it; nothing was built or migrated |
| Health check loops 30 times on **503**, then fails | The container is not starting | `az webapp log tail --name $APP --resource-group $RG`. Usually a missing or invalid application setting — the process validates its whole environment at boot and exits rather than running degraded |
| Health check fails on TLS or DNS, deploy step green | Step 6 not finished, or the record is proxied | Grey cloud, and confirm the certificate is bound |

Two more that show up later rather than at deploy time:

- **`/health/ready` reports `smtp` down.** The port and `MAIL_SECURE` disagree
  (465 → `true`, 587 → `false`), or `MAIL_USER` is the local part rather than
  the full address.
- **Sessions end a few minutes after sign-in.** The refresh cookie is not being
  sent. Check that both hostnames are under `gospaleks.rs` — see §1.1 and
  ADR-0007. This is the one failure that produces no error anywhere.

---

## 11. What is deliberately not automated

- **Infrastructure.** No Terraform, no Bicep. One Web App, one plan, one Neon
  project, created once; a description of them in a language nobody on this
  project will run twice is more code to keep true than it saves.
- **Rollback.** Every image is tagged with its commit SHA, so rolling back is
  re-running `deploy-backend.yml` from an earlier commit, or setting the image
  by hand. A migration is not rolled back — the Drizzle migrations here are
  additive, and a down-migration nobody has ever run is worse than an honest
  forward fix.
- **Secret rotation.** Changing a JWT secret invalidates every live session,
  which is the intended effect and is a decision, not a maintenance task.
- **The frontend's own workflow.** Vercel's Git integration already does it.

## 12. Cost

| Piece | Cost |
|---|---|
| App Service B1 Linux | ~$13/month, against the $100 Azure for Students credit |
| Neon | free tier: 100 CU-hours and 0.5 GB per month |
| Vercel | free (Hobby) |
| GHCR | free |
| Google Gemini | free tier: chat 5 req/min and **20/day**, lite 15/min |

The binding constraint on a live demo is not money, it is the **20 chat requests
per day** (CLAUDE.md §4.11.3). Plan a defence around that number, and use
`?stream=<scenario>` on `/chat` — the scripted transport, dev-only and absent
from the production bundle — for anything that is about the interface rather
than about the model.
