# 08 — Deployment

> How Itinera is deployed, why it is deployed that way, and the exact steps to
> stand it up from nothing.
>
> Status: living document. Last updated 2026-12-06.
>
> Read [`adr/0007`](adr/0007-one-registrable-domain-for-the-deployed-system.md)
> first if you are changing a hostname. The domain layout is not cosmetic — it is
> what keeps the refresh cookie working, and getting it wrong breaks
> authentication silently rather than loudly.
>
> **To ship a change, read §13.** Production is reached through one workflow,
> run from `dev` — never by merging into `main`
> ([`adr/0008`](adr/0008-release-from-dev-with-one-workflow.md)).
>
> **The API moved from App Service B1 to Azure Container Apps on 2026-12-06**
> and now scales to zero
> ([`adr/0009`](adr/0009-scale-the-api-to-zero-on-container-apps.md)). A visitor
> who finds it asleep waits ~25 s for the first response.

---

## 1. Topology

| Piece | Where | Why there |
|---|---|---|
| SPA (`frontend/`) | Vercel, `itinera.gospaleks.rs` | Static build, global CDN, preview deployments per pull request, free |
| API (`backend/`) | Azure Container Apps, Consumption profile, **scales to zero**, `itinera-api.gospaleks.rs` | Runs the committed `Dockerfile` unchanged; costs nothing while idle, which a portfolio deployment almost always is. The price is a ~25 s cold start (ADR-0009) |
| PostgreSQL | Neon, `?sslmode=verify-full` | Managed, supports both `postgis` and `vector`, free tier |
| Image registry | `ghcr.io/gospaleks/itinera/api` | Free and private; no Azure Container Registry to pay for |
| SMTP | `gospaleks.rs` webmail, account `itinera@gospaleks.rs` | Nodemailer speaks plain SMTP; no provider SDK enters the tree |

Branches: **`dev` is where work happens and never deploys. `main` is what is
deployed, and only `release.yml` moves it** — after the API is serving the new
version, by fast-forwarding `main` to the released commit. That push is what
Vercel's Git integration deploys the SPA from. The whole flow is §13.

### 1.1 The one rule

Both hostnames are subdomains of **`gospaleks.rs`**. That is the whole reason
authentication survives the split: the browser's call from the SPA to the API is
cross-**origin** (so CORS applies) but same-**site** (so the
`sameSite: 'strict'` refresh cookie is still sent). Move either half to a
different registrable domain — `*.vercel.app`, `*.azurecontainerapps.io`, a second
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
| `CNAME` | `itinera-api` | the Container App's FQDN, `itinera-api.<env-domain>.westeurope.azurecontainerapps.io` | DNS only |
| `TXT` | `asuid.itinera-api` | *(the environment's `customDomainVerificationId`, see §5.4)* | — |

**Two of the three values cannot be written down in advance, and one of them
used to be guessable.** Vercel now issues a **per-project** CNAME target — a
value like `d1d4fc829fe7bc7c.vercel-dns-017.com`, not the universal
`cname.vercel-dns.com` that older guides give — so it is read out of the Vercel
project after the domain is added there, and copied exactly, trailing dot
included. Azure's `asuid` value likewise exists only once the Container Apps
environment does, and it belongs to the **environment**, not to the app — a new
environment means a new value.
That is why the walkthrough in §9 adds each record at the point its value is
known rather than in one DNS step at the start.

Proxying breaks three things at once, and only the first is obvious:

1. **Certificates.** Azure and Vercel both validate ownership by resolving the
   record, then issue their own managed certificate. Behind a proxy the record
   resolves to Cloudflare's addresses and validation fails. You would then have
   to upload a Cloudflare Origin certificate to Azure by hand and renew it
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
That is why no platform probe touches `/health/ready` — see §6. Since the API
itself scales to zero (ADR-0009) the two now sleep together: a visitor after a
quiet spell wakes the container, and the container's first query wakes Neon.

---

## 4. `TRUST_PROXY`

The platform's ingress terminates TLS and forwards the request, so the socket
address Express sees is the platform's, not the caller's. Left alone:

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
| Azure Container Apps, DNS-only records — **the deployed topology** | `1` |
| Azure App Service, DNS-only records — until 2026-12-06 | `1` |
| Either, behind a proxying CDN | `2` |

**The Container Apps value is measured, not assumed** (2026-12-06), with a
throwaway `traefik/whoami` app in the same environment echoing what it received:
30 of 30 requests arrived with `X-Forwarded-For` holding exactly the client's
address, no port, and a client-supplied value was kept to the left of the real
address rather than replacing it — so with `1`, `req.ip` is the caller and a
forged header is ignored. **One request is the exception: the one that wakes a
replica from zero** carried a second, internal entry
(`<client>, 100.100.0.96`), most likely the platform's activator. With `1`,
that single request is attributed to the internal address — it shares a
rate-limit bucket with other wake-ups, and if it is the SPA's boot-time
`POST /auth/refresh`, that session's `refresh_tokens.ip` records the platform.
Accepted as a cost of scaling to zero; no hop count is right for both shapes.
To re-measure, deploy the same probe, read it with and without
`-H "X-Forwarded-For: 6.6.6.6"`, and delete it.

`main.ts` installs `forwardedForNormaliser()` alongside it and only alongside
it. Some Azure front ends append the client's *source port* to
`X-Forwarded-For` (`1.2.3.4:52134`), which Express does not strip — `req.ip`
would then be unique per TCP connection and the rate limits would stop existing
with no error anywhere. Stripping is a no-op when there is no port, so the
middleware is correct whether or not the platform does it, which is deliberate:
this is somebody else's proxy and no test here can pin its behaviour.

---

## 5. Azure Container Apps — one-off setup

Everything below is run once, by hand. The workflow does not create
infrastructure; it deploys to infrastructure that exists. Done with the CLI on
2026-12-06, when the API moved here from App Service (ADR-0009); §5.6 records
what that migration found.

### 5.0 Traps, before starting

Each of these is silent, and each one cost a retry during the migration:

1. **`az containerapp env create` makes an *Express* environment unless told
   otherwise**, with `containerapp` extension 1.3.x. Express environments do
   **not support custom domains** — and without `itinera-api.gospaleks.rs` the
   refresh cookie stops travelling (§1.1). Nothing fails at creation; it fails
   at §5.4. Always pass `--environment-mode WorkloadProfiles`, and check
   `properties.environmentMode` afterwards.
2. **A standard environment takes several minutes to create.** The CLI shows a
   spinner the whole time; it has not hung. Express was ready in 25 s, which is
   part of why trap 1 is easy to walk into.
3. **Git Bash rewrites Azure resource ids**, which start with `/subscriptions/…`,
   into Windows paths. `export MSYS_NO_PATHCONV=1` before any command that takes
   one — and then `curl -o /dev/null` breaks instead (exit 23), because the
   Windows `curl` receives `/dev/null` literally.
4. **`az` on Windows ends `-o tsv` output with CRLF**, so `$(az … -o tsv)` keeps
   a trailing `\r`. A credential captured that way is one character too long and
   is rejected with a 403 that names nothing. Pipe through `tr -d '\r'`.
5. **The subscription allows exactly one Container Apps environment — in total,
   not per region.** Measured 2026-12-06: a second environment was refused in
   West Europe, Germany West Central and North Europe
   (`MaxNumberOfGlobalEnvironmentsInSubExceeded`). So **`itinera-env` is shared**:
   since 2026-12-06 it also hosts `kanbify-api` (resource group `kanbify-rg`,
   repository `gospaleks/kanbify`, `kanbify-api.gospaleks.rs`), whose managed
   certificate is a child of this environment. **Deleting `itinera-env` or
   `itinera-rg` takes Kanbify's API down as well** — retiring Itinera means
   deleting `itinera-api` and leaving the environment. An environment-wide
   setting (logs destination, workload profiles, networking) changes for both.
   Nothing else is shared: each app has its own secrets, scaling, deploy
   identity and role, scoped to that one app.

Set these first:

```bash
RG=itinera-rg
LOCATION=westeurope
ENVNAME=itinera-env
APP=itinera-api
IMAGE=ghcr.io/gospaleks/itinera/api:v1.0.0   # any existing release tag
```

### 5.1 Environment and app

```bash
az provider register --namespace Microsoft.App --wait
az extension add --name containerapp

# WorkloadProfiles with only the Consumption profile: custom domains and
# managed certificates, no base charge. --logs-destination none: a Log
# Analytics workspace would be the only thing here that bills while idle.
az containerapp env create --name $ENVNAME --resource-group $RG \
  --location $LOCATION --environment-mode WorkloadProfiles \
  --logs-destination none

az containerapp create --name $APP --resource-group $RG \
  --environment $ENVNAME --image $IMAGE \
  --ingress external --target-port 3000 --transport auto \
  --cpu 0.5 --memory 1.0Gi \
  --min-replicas 0 --max-replicas 1 \
  --revisions-mode single \
  --registry-server ghcr.io --registry-username gospaleks \
  --registry-password '<read:packages PAT, §5.2>' \
  --secrets <§5.3> --env-vars <§5.3>
```

The sizing and scaling are decisions, not defaults:

- **0.5 vCPU / 1 GiB.** The process peaked at **269 MB** and idled at ~140 MB
  over the 30 days before the migration (App Service `MemoryWorkingSet`), so a
  gigabyte is headroom for the Mapbox MCP subprocess, not a guess.
- **`--min-replicas 0`** is the whole point (ADR-0009). An idle replica scales
  away after ~5 minutes without a request.
- **`--max-replicas 1`**, not more. The throttler keeps its counters in process
  memory, so two replicas would each grant a caller the full limit, and a
  request would land in whichever bucket the load balancer chose. One replica
  also keeps the agent's per-turn state where one process can see it. Traffic
  here never needs a second.
- **No custom probes.** With ingress enabled the platform installs TCP probes on
  the target port, and Nest opens that port only once boot has finished — so a
  TCP probe already means "ready", and it touches no database (§6).
- **`APP_VERSION` is deliberately not an environment variable**, and must stay
  absent. It is baked into the image by the release (§13). A variable of that
  name would override the baked value, every image would then report the same
  version, and the deploy workflow — which waits for `/health/live` to report
  the version it just deployed — would wait out its five minutes and fail on a
  deployment that worked.

### 5.2 Pulling from a private GHCR package

The image is private, so the app needs credentials: a GitHub personal access
token (classic) with **`read:packages` only**. It is stored on the Container
App as a registry secret and used for every revision. To replace it:

```bash
az containerapp registry set --name $APP --resource-group $RG \
  --server ghcr.io --username gospaleks --password '<new PAT>'
```

**Check a token before handing it over** — a rejected pull surfaces only as a
failed revision whose `provisioningError` says "403 Forbidden":

```bash
curl -s -u gospaleks:<PAT> \
  "https://ghcr.io/token?scope=repository:gospaleks/itinera/api:pull&service=ghcr.io" \
  -w '\n%{http_code}\n' | tail -1          # 200 means it can pull
```

### 5.3 Secrets and environment variables

Everything in `backend/.env.example`, with production values. A Container App
has two stores, and the split is deliberate: **six values are secrets**, held
by the app and referenced from an environment variable with `secretref:`, so
they never appear in `az containerapp show` or the portal; everything else is a
plain environment variable.

```bash
# secrets — names are lower-case, `-` for `_`
--secrets \
  database-url='<the Neon string from §3>' \
  jwt-access-secret='<48 random bytes, base64>' \
  jwt-refresh-secret='<48 different random bytes, base64>' \
  mail-password='<mailbox password>' \
  google-generative-ai-api-key='<key>' \
  mapbox-access-token='<pk.… token>'

--env-vars \
  NODE_ENV=production PORT=3000 TRUST_PROXY=1 \
  API_URL=https://itinera-api.gospaleks.rs \
  FRONTEND_URL=https://itinera.gospaleks.rs \
  CORS_ORIGINS=https://itinera.gospaleks.rs \
  DATABASE_URL=secretref:database-url \
  JWT_ACCESS_SECRET=secretref:jwt-access-secret \
  JWT_REFRESH_SECRET=secretref:jwt-refresh-secret \
  JWT_ACCESS_TTL=15m JWT_REFRESH_TTL=7d \
  ARGON2_MEMORY_COST=19456 ARGON2_TIME_COST=2 ARGON2_PARALLELISM=1 \
  EMAIL_VERIFICATION_TTL_HOURS=24 PASSWORD_RESET_TTL_MINUTES=30 \
  MAIL_HOST=mail.gospaleks.rs MAIL_PORT=465 MAIL_SECURE=true \
  MAIL_USER='itinera@gospaleks.rs' MAIL_PASSWORD=secretref:mail-password \
  MAIL_FROM_NAME=Itinera MAIL_FROM_ADDRESS='itinera@gospaleks.rs' \
  AGENT_MODEL=google/gemini-3.6-flash \
  AGENT_MODEL_LITE=google/gemini-3.5-flash-lite \
  GOOGLE_GENERATIVE_AI_API_KEY=secretref:google-generative-ai-api-key \
  MAPBOX_ACCESS_TOKEN=secretref:mapbox-access-token \
  SUPPLY_PROVIDER=simulated SEED=42
```

`env.schema.ts` validates the whole environment at startup and the process
refuses to start rather than running degraded — the behaviour you want, but a
typo here is a revision that never becomes ready. Notes that are not obvious:

- **The two JWT secrets must differ.** A `superRefine` rejects equal ones, and
  the process will not boot.
- **`CORS_ORIGINS` must not be `*`** in production — rejected for the same
  reason `credentials: true` is set: a wildcard with credentials would expose
  the refresh cookie to any site that asks.
- **`MAIL_SECURE=true` goes with port 465**; a host offering STARTTLS on 587
  wants `MAIL_SECURE=false`. Most shared-hosting webmail requires `MAIL_USER` to
  be the full address rather than the local part.
- **The chat model is a lite model, not the pair the thesis measured.** Since
  2026-12-06 production runs `gemini-3.5-flash-lite` for chat with
  `gemini-3.1-flash-lite` as fallback, because on the free tier that day
  `gemini-3.6-flash` and `3.8-flash` **hung with no bytes at all**, `3.7-flash`
  answered 503 *high demand*, and `2.5-flash` answered 404 to a new key — while
  both lite models made correct two-tool calls in 0.6–2.5 s. **A hang does not
  trigger the fallback** — Mastra fails over on an error, and a request that
  never answers is not one — so a hanging primary blocks a chat turn
  indefinitely, which is what the user saw. Probe the candidates directly
  against the Gemini API before changing this, and see `CLAUDE.md` §4.12.14 for
  why the thesis figures no longer describe what is deployed.
- **`MAPBOX_ACCESS_TOKEN` is optional.** Without it the agent honestly reports
  that it cannot see maps, and the deployment still works — that degraded mode
  is the one every spec in the suite runs in. The `Dockerfile` warms the npx
  cache for `@mapbox/mcp-server@0.14.0` so the first chat turn needing a map
  does not wait on a registry download.
- **`VITE_MAPBOX_TOKEN` should be a different credential** for a different
  purpose (the trip-detail map, rendered in the browser) and lives in the
  Vercel project. It is public by construction — it ships in the JavaScript
  bundle whether or not the repository is — so the defence is a **URL
  restriction** to `https://itinera.gospaleks.rs` on that token
  (account.mapbox.com → Tokens). That only works if the two tokens really are
  two: a restriction is checked against the `Referer` header, which the backend's
  MCP subprocess does not send, so restricting a token the API also uses breaks
  every map tool with nothing in the UI to say why. Mapbox also refuses a URL
  restriction on the account's *default* public token, so the browser token has
  to be a newly created one. Development used one token for both as of
  2026-12-01.

### 5.4 Custom domain and certificate

The verification id belongs to the environment:

```bash
az containerapp env show --name $ENVNAME --resource-group $RG \
  --query properties.customDomainConfiguration.customDomainVerificationId -o tsv
```

Put it in the `TXT` record at `asuid.itinera-api`, and point the `CNAME` at the
app's FQDN (`az containerapp show … --query properties.configuration.ingress.fqdn`).
Then add the hostname and let Azure issue and bind a free managed certificate:

```bash
az containerapp hostname add --name $APP --resource-group $RG \
  --hostname itinera-api.gospaleks.rs
az containerapp hostname bind --name $APP --resource-group $RG \
  --hostname itinera-api.gospaleks.rs --environment $ENVNAME \
  --validation-method CNAME
```

### 5.5 The deploy identity — OIDC, no stored credential

The workflow logs in with **GitHub's OIDC token against a user-assigned managed
identity**. That replaces App Service's publish profile, which was a downloaded
file holding a password; nothing equivalent exists any more.

A service principal was never an option — an Azure for Students subscription
sits in a university tenant where a student cannot register an AAD application.
A managed identity sidesteps that: it is an ordinary Azure resource, and a
federated credential on it needs no directory permission.

```bash
az identity create --name itinera-deploy-id --resource-group $RG --location $LOCATION

# Trusts one subject only: jobs in this repository's `production` environment,
# which accepts deployments from `dev` only (§8). A pull request from a fork,
# another branch or another workflow cannot obtain a token this accepts.
# The subject carries GitHub's immutable owner and repository ids, not just the
# names — see step 5 for why, and for how to read the ids.
az identity federated-credential create --identity-name itinera-deploy-id \
  --resource-group $RG --name github-production \
  --issuer https://token.actions.githubusercontent.com \
  --subject 'repo:gospaleks@151999326/itinera@1319172949:environment:production' \
  --audiences api://AzureADTokenExchange

# Contributor on the ONE Container App, nothing wider: it cannot touch the
# environment, DNS, the database or anything else in the subscription.
az role assignment create \
  --assignee-object-id "$(az identity show -n itinera-deploy-id -g $RG --query principalId -o tsv)" \
  --assignee-principal-type ServicePrincipal --role Contributor \
  --scope "$(az containerapp show -n $APP -g $RG --query id -o tsv)"
```

The three ids the workflow needs — the identity's `clientId`, the tenant id and
the subscription id — go to GitHub as secrets (§8). None of them is a
credential: without the federated trust above they grant nothing. They are
secrets anyway because the repository and its workflow logs are public.

### 5.6 What the migration from App Service found

Recorded once, on 2026-12-06, because the old Web App is deleted once the
migration is verified, and these are facts about reading its configuration that
will not be rediscoverable afterwards:

- **`az webapp config appsettings list` masks `DOCKER_REGISTRY_SERVER_PASSWORD`
  as `None`** while returning every other value in clear. The real value comes
  from the ARM list action:
  `az rest --method post --url https://management.azure.com<site id>/config/appsettings/list?api-version=2023-12-01`.
  Copying the settings with the first command gives the new app a registry
  password of the four letters `None`.
- **The settings were copied without ever being printed**, by a script that
  read them into memory and passed them as arguments, so no secret reached a
  terminal, a log or this repository.
- **App Service-only settings were dropped**: `WEBSITES_PORT`,
  `WEBSITES_ENABLE_APP_SERVICE_STORAGE`, `WEBSITE_HEALTHCHECK_MAXPINGFAILURES`
  and the three `DOCKER_REGISTRY_SERVER_*`, which became the registry
  credential of §5.2.

---

## 6. Health probes

The Container App runs the platform's default **TCP** probes on port 3000 —
none is configured (§5.1). Nest opens the port only when boot has finished, so
"the port accepts a connection" is already "the process is ready", and a TCP
probe opens no database connection. On App Service the probe was an HTTP one
pointed at `/api/v1/health/live`; that path still exists, and the rule below
still governs any probe or monitor anybody adds.

**`/health/live`, deliberately, and never `/health/ready`.** The two are
different questions and this is the one place the difference is expensive:

- `/health/live` checks nothing. It answers as soon as the process is listening,
  which is exactly what a restart decision should be based on — a liveness probe
  that fails because the database is down invites a restart that cannot fix
  anything.
- `/health/ready` opens a connection to PostgreSQL **and** to SMTP. Polled on a
  schedule it keeps the Neon compute awake permanently and exhausts the monthly
  allowance (§3.2), and it hands the mail host the power to take the API out of
  rotation.
- **And now a third cost: an external monitor polling *anything* keeps the API
  itself awake**, because every request counts as traffic. A replica stays up
  for ~5 minutes after the last request, so a poll every 5 minutes or faster
  turns the scale-to-zero deployment back into an always-on one and spends the
  monthly free grant on nothing (ADR-0009). Platform probes do not count — they
  run only against a replica that already exists.

`/health/ready` is still the right check to run **once** after a deploy, which is
what the last step of `deploy-backend.yml` does, and by hand when something looks
wrong. Both probes skip the throttler, so neither can be rate-limited into
looking unhealthy.

`/health/live` also reports **which release is running** — `"version": "v1.4.0"`
beside `status` — and the deploy workflow waits for that value rather than for a
`200` (§13). A quick way to see what production is:

```bash
curl -s https://itinera-api.gospaleks.rs/api/v1/health/live
```

That request wakes the API if it is asleep, so expect it to take ~25 s the
first time (measured 2026-12-06: 25.2 s cold, 0.16 s warm). It is the only way
to ask which version is deployed, and it is cheap — just not instant.

---

## 7. Vercel

The SPA deploys through Vercel's own Git integration — no workflow file. That
buys preview deployments on every pull request, which a GitHub Actions build
would not.

Production deploys when `main` moves, and `main` moves only at the end of a
release (§13) — after the API is already serving the new version, so the SPA can
never go live ahead of the backend it calls. That push is made by the workflow
with `GITHUB_TOKEN`. GitHub does not start *workflows* for such a push, but
Vercel is not a workflow: its GitHub App receives the push like any other, and
the commits it carries are the author's own. **Confirm a production deployment
appears in Vercel after the first release**; if one ever does not, ADR-0008
names the fallback.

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

Repository **secret**:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Neon string from §3, for the migration step |

**`production` environment secrets** — the three ids from §5.5, readable only
by a job running in that environment:

| Name | Value |
|---|---|
| `AZURE_CLIENT_ID` | `clientId` of `itinera-deploy-id` |
| `AZURE_TENANT_ID` | the tenant id |
| `AZURE_SUBSCRIPTION_ID` | the subscription id |

There are **no variables**. The resource group and app name are literals in
`deploy-backend.yml`, beside the hostnames, because they name the topology and
grant nothing on their own.

`GITHUB_TOKEN` is supplied by Actions and is what pushes to `ghcr.io`; the
workflow requests `packages: write` for it, and **`id-token: write`** for the
OIDC login — in `deploy-backend.yml` *and* in `release.yml`, because a called
workflow gets at most what its caller grants. The `read:packages` PAT from §5.2
lives on the Container App, not here.

The deploy job uses a `production` environment (created as `Production`;
GitHub matches environment names without regard to case). Adding a required
reviewer to it turns every backend deploy into a second, explicit approval.
With one person both pressing **Release** and approving, that is a confirmation
dialog rather than a review, so it is not configured.

`release.yml` needs no secret of its own. It asks for `contents: write` to push
`main` and the tag, and passes the repository's secrets on to
`deploy-backend.yml` with `secrets: inherit`; the environment's secrets reach
the deploy job because that job declares `environment: production`.

One repository **ruleset** protects `main` — *"main: no deletion, no force
push"*, created 2026-11-19. Repository settings are not in git, so this is the
command that recreates it:

```bash
gh api repos/gospaleks/itinera/rulesets --method POST --input - <<'EOF'
{
  "name": "main: no deletion, no force push",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main"], "exclude": [] } },
  "rules": [ { "type": "deletion" }, { "type": "non_fast_forward" } ],
  "bypass_actors": []
}
EOF
```

It deliberately does **not** restrict who may update `main` — why is §13.5.

The `production` environment accepts deployments **from `dev` only** (set
2026-12-01). Every legitimate path already runs there — `release.yml` is
dispatched with `--ref dev` and calls `deploy-backend.yml` on that ref, and a
rollback is `gh workflow run deploy-backend.yml --ref dev`. So the policy changes
nothing for them and refuses the environment to a run from any other branch —
which, since 2026-12-06, also means refusing it the OIDC token the Azure
identity trusts (§5.5). Recreate it with:

```bash
gh api -X PUT repos/gospaleks/itinera/environments/production --input - <<'EOF'
{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
EOF
gh api -X POST repos/gospaleks/itinera/environments/production/deployment-branch-policies \
  -f name=dev -f type=branch
```

**Dependabot alerts are on; Dependabot security *updates* are deliberately
off.** An alert is information. An automatic pull request is a version bump, and
several pins here are exact on purpose: `@mastra/mcp@1.15.0` is the last release
on the MCP v1 SDK line (`02-tech-stack.md` §2.3), so a bot "fixing" it would
cross hard rule 5 and fail `mcp-sdk-boundary.spec.ts`. Every bump goes through
a person, the same as an added dependency.

The repository is **public since 2026-12-01**, which unlocked two settings
GitHub offers only for a public repository. Both are on, and the first scan of
the full history raised no secret-scanning alert:

- *Settings → Code security* → **secret scanning** and **push protection**. A
  private repository answers `422 Secret scanning is not available`.
- *Settings → Actions → General* → fork pull request workflows → **require
  approval for all outside collaborators**. `ci.yml` triggers on
  `pull_request`, never `pull_request_target`, so a fork's run gets no secrets
  and a read-only token either way. The approval stops strangers from running
  arbitrary code on Actions runners.

---

## 9. First deployment, step by step

The sections above are reference — what each piece is and why. This is the
order to do them in, once, from nothing.

**The order is not arbitrary.** Three things constrain it, and each one is a
step that cannot be moved earlier:

- The **certificate** cannot be created until the custom domain is bound, and
  the domain cannot be bound until Azure has issued a verification id — which
  exists only once the Container Apps environment does.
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

### Step 3 — GitHub, part one

In the repository, **Settings → Secrets and variables → Actions**, add the
repository secret `DATABASE_URL` — the string from step 1. The three Azure ids
come in step 5, once the identity exists.

Until all four are set, the deploy workflow stops at its first step and says
which are missing — it will not build or migrate against a half-configured
repository.

> The GitHub Actions extension in VS Code marks every `secrets.*` reference
> with *"Context access might be invalid"* until the value exists here. Those
> are warnings about repository settings, not errors in the workflow, and they
> clear once the values are set.

### Step 4 — Azure, part one: the app

Read §5.0 first — all four traps are live. Then run §5.1 (provider, extension,
a **`WorkloadProfiles`** environment, the app) with the GHCR credential from
§5.2 and the secrets and variables from §5.3 in the same `create` call.

The image in that call must already exist in GHCR. On a repository with no
release yet there is none, so the app's first revision fails to pull — the
correct intermediate state; step 7 deploys a real one.

Two values in §5.3 to get right rather than fast:

- the two **JWT secrets must differ from each other**, or the process refuses to
  boot;
- `CORS_ORIGINS` is `https://itinera.gospaleks.rs` — the SPA's origin, not the
  API's.

### Step 5 — Azure, part two: the deploy identity

Run §5.5: the managed identity, its federated credential for the `production`
environment, and Contributor on the app. Then add the three ids as
**`production` environment secrets** (§8) — `AZURE_CLIENT_ID`,
`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`.

The federated credential's subject must be exactly what GitHub presents, and
for this repository that is **not** the shape most documentation shows. It
carries the owner's and the repository's immutable numeric ids beside their
names:

```
repo:gospaleks@151999326/itinera@1319172949:environment:production
```

— a GitHub hardening so that a repository deleted and recreated under the same
name cannot inherit the old one's cloud trust. The ids are public (`gh api
repos/gospaleks/itinera --jq '.owner.id, .id'`). The first release on this
setup was written for `repo:gospaleks/itinera:environment:production` and
failed with `AADSTS700213: No matching federated identity record found`; the
error names the subject GitHub actually sent, so copy it from there. And a job
that declares an environment presents the environment *instead of* the branch,
so a credential written for `ref:refs/heads/dev` would never match either.

### Step 6 — DNS and the certificate

1. Get the environment's verification id and the app's FQDN (§5.4).
2. In Cloudflare, add **both** records, **grey cloud (DNS only)**:
   - `CNAME` `itinera-api` → the app's FQDN
   - `TXT` `asuid.itinera-api` → the verification id
3. Wait until they resolve (`nslookup itinera-api.gospaleks.rs`), then add the
   hostname and bind the managed certificate — the two commands in §5.4.

`https://itinera-api.gospaleks.rs` now has a valid certificate, whatever the
app behind it is or is not serving. That is exactly the state the first deploy
expects.

### Step 7 — Deploy the API

Run **Release** from `dev` (§13) — Actions → Release → Run workflow, or
`gh workflow run release.yml --ref dev`. With no tag in the repository yet it cuts
`v1.0.0`.

The release runs CI, then the backend deploy: it checks its configuration,
builds the image, **runs the migrations with that same image**, deploys it,
waits until `/health/live` reports `v1.0.0`, and finally asserts
`/health/ready`. When that goes green the API is live and the database has its
schema, `postgis` and `vector` included. Then `main` moves and the tag is
pushed.

Do steps 1–6 first: the release refuses to build anything until the four
values from steps 3 and 5 exist, but Vercel (step 8) is only connected
afterwards, so the first release's frontend half has nowhere to go yet. That is
harmless — step 8's first deploy picks up `main` as the release left it.

If it fails, read §10 — each likely failure has its own symptom there.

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

A handful of causes account for almost everything, and each has a distinctive symptom.

| Symptom | Cause | Fix |
|---|---|---|
| Workflow stops immediately, naming a secret | Step 3 or 5 incomplete | Add it; nothing was built or migrated |
| `azure/login` fails: *"Unable to get ACTIONS_ID_TOKEN_REQUEST_URL"* | `id-token: write` missing — in `release.yml`'s `backend` job, not only in `deploy-backend.yml` | §8 |
| `azure/login` fails with `AADSTS700213` | The federated credential's subject is not exactly the one GitHub sent — which the error message quotes. For this repository it carries numeric ids: `repo:gospaleks@151999326/itinera@1319172949:environment:production` | Step 5 |
| `az containerapp update` answers `AuthorizationFailed` | The role assignment is missing or scoped to something else | §5.5 — Contributor on the app |
| Wait step loops 30 times on `unreachable`, then fails | The new revision never became ready | `az containerapp revision list -n $APP -g $RG -o table`, then `az containerapp logs show -n $APP -g $RG --type console`. A `provisioningError` mentioning **403** is the GHCR credential (§5.2); otherwise usually a missing or invalid variable — the process validates its whole environment at boot and exits rather than running degraded |
| Wait step loops 30 times on the **previous** version (or one that never changes) | Either the new revision is not starting and the old one is still serving, or an `APP_VERSION` variable is overriding the baked one | Logs as above; and the app's `--env-vars` must not contain `APP_VERSION` (§5.1) |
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

- **Infrastructure.** No Terraform, no Bicep. One Container Apps environment,
  one app, one identity, one Neon project, created once; a description of them in a language nobody on this
  project will run twice is more code to keep true than it saves.
- **Choosing to roll back.** Doing it is one command (§13.4) — every image is
  tagged with its release version and nothing is rebuilt. Deciding when is a
  person's call; nothing watches the deployment and reverts it. A migration is
  not rolled back — the Drizzle migrations here are additive, and a
  down-migration nobody has ever run is worse than an honest forward fix.
- **Secret rotation.** Changing a JWT secret invalidates every live session,
  which is the intended effect and is a decision, not a maintenance task.
- **The frontend's own workflow.** Vercel's Git integration already does it.

## 12. Cost

| Piece | Cost |
|---|---|
| Azure Container Apps | **~$0** — billed per second only while a replica runs, inside a monthly free grant of 180 000 vCPU-s and 360 000 GiB-s (~100 hours at 0.5 vCPU / 1 GiB). Until 2026-12-06 the API ran on App Service B1 at ~$13/month whether or not anybody used it (ADR-0009) |
| Neon | free tier: 100 CU-hours and 0.5 GB per month |
| Vercel | free (Hobby) |
| GHCR | free |
| Google Gemini | free tier: chat 5 req/min and **20/day**, lite 15/min |

Both Azure pieces draw on the $100-a-year Azure for Students credit, so "cost"
here means credit, not a card. The environment was created with
`--logs-destination none` precisely so that no Log Analytics workspace bills
for ingestion while the app sleeps.

The binding constraint on using the deployed system is not money, it is the
**20 chat requests per day** (CLAUDE.md §4.11.3). Use `?stream=<scenario>` on
`/chat` — the scripted transport, dev-only and absent from the production
bundle — for anything that is about the interface rather than about the model.

---

## 13. Releases and versions

Added 2026-11-19, after the thesis was defended, so that a change can be shipped
safely by whoever maintains the project next. The decision and the alternatives
are [ADR-0008](adr/0008-release-from-dev-with-one-workflow.md).

### 13.1 Shipping a change

Work lands on `dev` as before. When `dev` should go to production:

```bash
gh workflow run release.yml --ref dev     # or: Actions → Release → Run workflow
gh run watch                              # follow it
```

There is no pull request into `main`, and there must not be one: `main` is moved
only by this workflow. It does, in order:

| Job | What it does | Refuses when |
|---|---|---|
| `plan` | Pins the commit (the head of `dev` when the button was pressed), computes the version, asks the API which version it is running | not run from `dev`; nothing new since the last tag; `main` holds a commit `dev` does not |
| `ci` | `ci.yml` against exactly that commit | any check fails |
| `backend` | `deploy-backend.yml`: build `:vX.Y.Z`, migrate with that image, deploy, wait for `/health/live` to report `vX.Y.Z`, then `/health/ready` | the image does not build, the migration fails, the version never answers |
| `publish` | One atomic push: `main` fast-forwarded to the commit **and** the tag. Vercel deploys the SPA from it. Then the GitHub Release with notes | the push is not a fast-forward |

`backend` is **skipped** when nothing under `backend/` (or the deploy workflow)
changed since the version that is *running* — read from `/health/live`, not from
the previous tag, so a rollback is accounted for. An unreachable API, a `dev`
build or an unknown version all mean "deploy".

The plan job's summary page shows the version, the running version and the
notes before anything is deployed. To preview them without running anything:

```bash
.github/scripts/release-version.sh        # from the repository root; reads git only
```

### 13.2 How the version is decided

From the Conventional Commit subjects since the newest `vX.Y.Z` tag:

| Commits since the last tag | Next version |
|---|---|
| any `type!:` subject, or a `BREAKING CHANGE:` footer | major — `v1.4.2` → `v2.0.0` |
| otherwise any `feat:` | minor — `v1.4.2` → `v1.5.0` |
| otherwise anything — `fix`, `docs`, `refactor`, `ci`… | patch — `v1.4.2` → `v1.4.3` |
| no tag exists yet | `v1.0.0` |

A documentation-only release still gets a patch version, so `main` always points
at a tag. **One version covers the whole system**; the two projects share one
wire contract and are released together. `package.json` `version` fields are not
the release version and are not updated — writing them would mean committing to
`main` from the workflow, which breaks the fast-forward (ADR-0008).

**A squash-merge into `dev` must keep a Conventional title.** GitHub's default,
"Merge pull request #3 from …", is how the thesis branch arrived: it versions as
a patch and appears in the notes under *Other* as a line that says nothing. Edit
the title when squashing, or merge with a merge commit — whose individual
commits the script then reads.

### 13.3 Where the version lives

- **The git tag** — the source of truth.
- **The GitHub Release** — notes grouped as *Breaking changes / Features /
  Fixes / Other*, with a compare link. This is the changelog; there is no
  `CHANGELOG.md`.
- **The image** — `ghcr.io/gospaleks/itinera/api:vX.Y.Z`, beside `:<sha>` and
  `:latest`. Only releases that deployed the backend have one.
- **The running API** — `GET /health/live` answers `"version"`. The release
  passes it to `docker build` as `APP_VERSION` and the `Dockerfile` bakes it in
  as `ENV`, so an image always reports its own version — including after a
  rollback. That is also why it must never be an environment variable on the
  Container App (§5.1).

After a release that skipped the backend, `/health/live` still reports the
earlier version. That is accurate: it names the build that is running.

### 13.4 Rolling back

The API, to any version that has an image:

```bash
gh workflow run deploy-backend.yml --ref dev -f version=v1.2.0
```

Nothing is built and nothing is migrated (§11). The workflow checks the image
exists first — a release that did not touch `backend/` built none, and the
message then says so — and waits for `/health/live` to report the version, as a
release does.

The SPA: Vercel → Deployments → the previous production deployment →
**Instant Rollback**.

Neither moves `main` or a tag. The fix then ships as the next release, which
compares against what is running and therefore redeploys the backend.

### 13.5 What protects `main`, and what does not

**Enforced** by the ruleset in §8: `main` cannot be deleted, and nothing can
force-push it. So `main` can only ever move *forward* — the history of releases
cannot be rewritten, by a person or by a workflow.

**Not enforced:** *who* moves it. A hand-made fast-forward push to `main`, or a
pull request merged into it, is still accepted — the frontend would then deploy
from an unreleased commit with no tag and no backend deploy behind it. What
catches it is the next release, whose `plan` job refuses when `main` holds a
commit `dev` lacks; it is detected, not prevented. So the rule stays a working
agreement: **never push to `main`, never open a pull request into it.**

Restricting updates to the release workflow was tried first and **GitHub
refuses it on a repository owned by a personal account**: the GitHub Actions
app (id 15368) cannot be a bypass actor there — *"Actor GitHub Actions
integration must be part of the ruleset source or owner organization"* (422) —
and without a bypass the release's own `GITHUB_TOKEN` push would be blocked,
*after* the backend had already deployed. The two ways to get it, if it is ever
wanted:

- **A deploy key with write access** as the only bypass actor
  (`actor_type: DeployKey`), its private half in a secret the `publish` job
  checks out with (`actions/checkout` `ssh-key:`). Then nobody but the release
  can move `main`. The cost is a long-lived credential that can push to *any*
  branch and bypasses the ruleset — declined on 2026-11-19 for a
  single-maintainer repository.
- **Moving the repository into an organization**, where the GitHub Actions app
  can bypass and no new credential is needed.

**Pull requests into `dev`** run CI. Pushing straight to `dev` does not, so a
broken `dev` is found by the next release, which refuses before building
anything.
