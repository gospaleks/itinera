# ADR-0008 — Release from `dev` with one workflow, and version every release from its commits

- **Status:** Accepted
- **Date:** 2026-11-19
- **Affects:** `docs/08-deployment.md` §1, §5.3, §7, §9, §11, §13,
  `docs/04-api-contract.md` §5, CLAUDE.md §4.12,
  `.github/workflows/release.yml`, `.github/workflows/deploy-backend.yml`,
  `.github/workflows/ci.yml`, `.github/scripts/release-version.sh`,
  `backend/Dockerfile`, `backend/src/config/`,
  `backend/src/modules/health/health.controller.ts`

## Context

The thesis has been defended. What remains is keeping the deployed system
maintainable if work on it continues, and the way changes reached production
was the weakest part of that.

The model set up on 2026-08-31 (CLAUDE.md §4.12.1) was: work happens on `dev`,
a pull request from `dev` into `main` is opened and merged by hand, and the push
to `main` starts two independent deployments — `deploy-backend.yml` for the API,
on a `backend/**` path filter, and Vercel's Git integration for the SPA. Four
things were true of it:

1. **The pull request was ceremony.** One author, no reviewer. Its only real
   function was to run CI before `main` moved, and CI can run without one.
2. **Nothing had a version.** No tag, no release, and `package.json` versions
   (`0.1.0`, `0.0.1`) that nothing read. "What is running in production" had no
   answer short of comparing image SHAs. On 2026-11-19 the honest answer was
   *the commit of 2026-08-31*: the only backend deploy ever made, with
   `fix(agent): tell the model what today's date is` (2026-09-07) sitting on
   `dev` and never released.
3. **The two halves deployed in parallel.** Vercel starts the moment `main`
   moves; the API starts after a four-minute image build and a migration. A
   frontend that calls a new endpoint could go live minutes before the backend
   that serves it.
4. **The post-deploy check could not tell old from new.** It waited for any
   `200` from `/health/live`, which returned `{ status: "ok" }` and nothing
   else. A previous container still answering during the swap satisfies that,
   so a green run did not prove the new code had served a request. The first
   deploy could not show this — there was no previous container — but every
   later one could have.

Commit messages were already Conventional Commits, strictly (CLAUDE.md §6), so
the information a version needs was already in the history: 74 of 77 commits
conformed on 2026-11-19, and the three that did not were GitHub's own merge
messages.

## Decision

**A single manually-run workflow, `release.yml`, run from `dev`, is the only
way anything reaches `main`.** It runs CI on the exact commit, derives the next
`vMAJOR.MINOR.PATCH` from the Conventional Commits since the last tag, deploys
the API if `backend/` differs from the version actually running, waits until
`/health/live` reports the new version, and only then moves `main` to that
commit and pushes the tag in one atomic push — which is what Vercel deploys the
frontend from. The GitHub Release is written last.

**Every release gets a version, documentation-only ones included**, so `main`
always points at a tag. One version covers the whole system, not one per
project.

## Alternatives considered

| Alternative | Why it was rejected |
|---|---|
| **Keep the pull request; automate around it** — open `dev → main` automatically, auto-merge on green CI, version on the push to `main` | Keeps a review surface, which would matter with a second contributor. But a pull request opened with `GITHUB_TOKEN` does not trigger `pull_request` workflows, so CI would never run on it without a PAT or a GitHub App; auto-merge needs branch protection; and a squash-merge collapses the history into one subject — "Deploy" — that no rule can version. More moving parts to reach the same state, and the parallel-deploy and old-container problems remain. |
| **Keep the manual pull request; only add versioning on push to `main`** | The smallest change, and it does answer "what is running". It leaves problems 3 and 4 above untouched, and a version would be cut before anything was known to have deployed. |
| **`semantic-release`** | The standard tool for exactly this versioning rule, and it writes better notes. Its model is "a push to the release branch publishes", which inverts this repository's order — here the deploy must succeed before a tag exists. It would also be the first dependency added for CI alone (hard rule 1). The rule it implements fits in one short shell script with no dependency, which can also be run locally to preview a release. |
| **`release-please`** | Maintains a standing "release PR" whose merge cuts the version. That is a second pull request per release where the goal was to remove the first. |
| **Write the version into `package.json` and a `CHANGELOG.md`** | The workflow would have to commit to `main`, giving `main` a commit `dev` does not have, and the next release's fast-forward would fail. The version lives in the tag and the notes in the GitHub Release; `package.json` versions are left as they are and mean nothing. |
| **Per-project versions** (`backend-v…`, `frontend-v…`) | The two projects share one wire contract and are released together. Two version lines invite the question of which frontend works with which backend, which one line does not. |
| **Move the frontend deploy into the workflow** (Vercel CLI, Git deploys off) | Would let both halves carry the version and remove the reliance on Vercel seeing a push made by `GITHUB_TOKEN`. Costs three Vercel secrets and reverses the decision in `08-deployment.md` §11. Not needed once `main` moves last: ordering is solved without it. Recorded here as the first thing to try if Vercel ever stops deploying release pushes. |

## Consequences

- **Releasing is one button**, and the button refuses before building anything
  when it should: not on `dev`, nothing new since the last tag, or `main`
  holding a commit `dev` does not.
- **A tag means "deployed and serving".** The deploy check waits for the
  *version*, so it can no longer be satisfied by the old container. That needed
  `APP_VERSION` baked into the image and `/health/live` reporting it — the only
  application change.
- **Rollback is a named version**, not a rebuild from an old commit:
  `deploy-backend.yml` run by hand with `version=v1.2.0` redeploys the existing
  image. Not every version has an image — a release that did not touch
  `backend/` built none — and the workflow says so rather than failing inside
  App Service.
- **`main` only moves forward along `dev`.** The publish push carries no
  `--force`, and a repository ruleset forbids deleting or force-pushing `main`
  for everyone. What it cannot do on a personal-account repository is restrict
  *who* moves `main`: GitHub refuses the GitHub Actions app as a bypass actor
  outside an organization (422), so restricting updates would block the
  release's own push. A hand-made push to `main` is therefore detected by the
  next release's `plan` job rather than prevented; the deploy-key alternative
  and its cost are in `08-deployment.md` §13.5.
- **Merge commits into `dev` must keep their content legible.** A feature branch
  squash-merged under GitHub's default title ("Merge pull request #3 from …",
  which is how the thesis branch arrived) is versioned as a patch and listed
  under *Other* with a meaningless line. Write the squash title as a
  Conventional Commit, or merge with a merge commit.
- **Reversing it** costs little: delete `release.yml`, restore the push trigger
  on `deploy-backend.yml`, and go back to merging pull requests. Tags already
  pushed stay valid.
