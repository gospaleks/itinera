# ADR-0009 — Run the API on Azure Container Apps and let it scale to zero

- **Status:** Accepted
- **Date:** 2026-12-06
- **Affects:** `docs/08-deployment.md` §1, §2, §4, §5, §6, §8–§12,
  `docs/01-architecture.md` §7, `.github/workflows/deploy-backend.yml`,
  `.github/workflows/release.yml`, `CLAUDE.md` §4.12

## Context

The API was deployed on 2026-08-31 to Azure App Service, Linux, plan **B1**,
chosen so that a warm process would serve the thesis demonstration
(`08-deployment.md` §1 as it stood). The thesis was defended on 2026-09-30 and
the project is in maintenance. The deployment's job is now to be opened from a
portfolio by somebody who has never seen it.

The deployment kept running as though a demo were scheduled. Measured from App
Service's own metrics over the 30 days before this decision:

- **Traffic:** between 1 and 13 requests on a typical day, with a few days in
  the hundreds — the days somebody actually used it.
- **Memory:** a peak of **269 MB** and a typical ~140 MB, against the 1.75 GB a
  B1 provides.
- **Cost:** a B1 plan is billed for every hour it exists, used or not —
  **~$9–13 a month**, drawn from a $100-a-year Azure for Students credit.
  Stopping the Web App does not stop the plan's billing; only deleting the plan
  does.

So the credit was paying for roughly 720 idle hours a month to serve perhaps one
or two active ones, and would run out before the year did.

Three constraints bound the replacement, and none of them is negotiable:

- **The custom domain must stay.** ADR-0007: the SPA and the API share the
  registrable domain `gospaleks.rs`, which is the only thing keeping the
  `sameSite: 'strict'` refresh cookie travelling. Any host that cannot serve
  `itinera-api.gospaleks.rs` with a certificate breaks every session fifteen
  minutes after sign-in, silently.
- **The `Dockerfile` must run unchanged** — including the Mapbox MCP subprocess
  it spawns over stdio, and the streaming chat response that holds a connection
  open for the length of a model turn.
- **The release flow of ADR-0008 must keep its shape**: build one image, migrate
  with that image, deploy it, wait until `/health/live` reports its version.

## Decision

**Run the API on Azure Container Apps, in a standard environment with only the
Consumption workload profile, with `minReplicas: 0` and `maxReplicas: 1`, and
deploy to it from GitHub Actions through OIDC against a user-assigned managed
identity.**

The API now costs nothing while idle. The first request after ~5 quiet minutes
starts a replica and waits for it: **25.2 s cold against 0.16 s warm**, measured
on 2026-12-06. That wait is the price, and it is paid by the first visitor after
a quiet spell — which, at this traffic, is most visitors.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| **Stay on App Service B1** | Nothing to build, no cold start — it is genuinely the better *experience*. Rejected on cost alone: ~$13 a month for a process that is idle more than 99 % of the time. |
| **App Service F1 (free)** | Free and the smallest change. But F1 does not support custom domains, and without `itinera-api.gospaleks.rs` the refresh cookie stops travelling (ADR-0007). Disqualified, not merely worse. |
| **Stop the Web App between demos** | Looks like it saves money and does not: a stopped Web App's plan is still billed. Saving anything means deleting and recreating the plan, the certificate and the bindings each time. |
| **Container Apps *Express* environment** | What `az containerapp env create` produced by default with extension 1.3.x, and quicker to create. But Express does not support custom domains — the same disqualification as F1, discovered only when the domain was about to be bound (`08-deployment.md` §5.0). |
| **Render / Koyeb free tiers** | Zero cost and scale-to-zero too. But 512 MB of memory is tight for Nest plus the Mapbox subprocess, a cold start nearer a minute is typical, and a second platform would add a second set of credentials and a second deploy integration — against staying on Azure, where the credit, the image-pull setup and the release flow already were. |
| **Google Cloud Run** | The closest technical equivalent: scale-to-zero, a comparable free tier. But its custom-domain mapping was still preview and regional, and moving clouds rewrites the deploy step, the identity and the runbook for no gain over Container Apps. |
| **Container Apps with `minReplicas: 1`** | No cold start, still cheaper than B1. But an always-present replica is billed at the idle rate around the clock, which brings back exactly the cost being removed. It remains the right setting **for a day** somebody is known to be looking — one `az containerapp update --min-replicas 1`, and back to `0` afterwards. |

## Consequences

**Easier:**

- **Idle costs nothing.** The monthly Container Apps free grant (180 000
  vCPU-seconds, 360 000 GiB-seconds) is ~100 replica-hours at the chosen size;
  the measured traffic uses a few.
- **No stored deploy credential.** App Service needed a publish profile — a
  downloaded file holding a password, which also needed SCM basic auth switched
  on. OIDC against a managed identity replaces it, and the federated credential
  trusts exactly one subject: this repository's `production` environment, which
  already accepts deployments from `dev` only. A fork's pull request cannot
  obtain a token it accepts. The identity is Contributor on the one Container
  App and nothing else.

**Harder, and accepted:**

- **The cold start is ~25 s.** A portfolio visitor who finds the API asleep
  waits that long for the first response. The frontend has no request timeout,
  so the request completes rather than failing. ~~But the boot gate shows a
  spinner with no explanation; saying *why* is owed as a separate frontend
  change.~~ **Paid the same day** (`06-frontend-conventions.md` §9.10): a
  visitor who never had a session sees sign-in at once while the API wakes
  behind it, and a returning one is told what the wait is.
- **The request that wakes a replica is attributed to the platform.** It
  arrives with one extra internal hop in `X-Forwarded-For`, so with
  `TRUST_PROXY=1` its `req.ip` is the activator's address. Every other request
  is attributed correctly — measured on 30 of 30. No hop count is right for
  both shapes (`08-deployment.md` §4).
- **Two workflows had to learn about sleep.** The release's "which version is
  running" question used `--max-time 15`, which a cold API cannot answer in
  time; it would have read every sleeping API as "unknown" and redeployed an
  unchanged backend on every release. It is now 60 s, and the deploy's wait
  loop allows 40 s per attempt.
- **Anything that polls keeps it awake.** An uptime monitor at five-minute
  intervals or faster returns the deployment to always-on and spends the free
  grant on nothing — the same family of trap as the Neon health-probe one
  (`08-deployment.md` §3.2, §6).
- **`maxReplicas: 1` is load-bearing.** The throttler's counters live in
  process memory, so a second replica would split every caller's limit
  between two buckets. Scaling out needs a shared throttler store first.

**Cost of reversing:** low. The image, the release flow and the database are
untouched. Going back to App Service — or forward to an always-warm replica —
is a re-pointed `CNAME`, a new certificate, and the deploy step swapped back.
The Web App's settings are not kept anywhere once it is deleted, but §5.3 of
the runbook lists every one of them.

## Thesis relevance

None directly — the thesis was defended before this change, and it describes
the system's architecture rather than where it is hosted. It is an operational
decision, recorded as an ADR because it reverses one: §1 of the deployment
runbook had argued for a warm B1 process "for a live demo", and the reason that
argument no longer holds belongs beside the change.
