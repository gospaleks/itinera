# Production image for the Itinera API.
#
# Not used for daily development — that runs `npm run start:dev` on the host
# against the containers in docker-compose.yml (docs/01-architecture.md §7). This
# exists so the thesis can claim the application is deployable, and so the claim
# is checked rather than asserted.
#
#   docker build -t itinera-api ./backend
#
# `docker run --env-file` is **not** dotenv: it keeps everything after `=`,
# trailing `#` comments included. `.env.example` documents each variable with one,
# so passing `.env` straight in yields `FRONTEND_URL=http://localhost:5173  #
# target of emailed links` and the startup validation rejects it — correctly, and
# confusingly. Strip the comments first:
#
#   sed -E 's/[[:space:]]*#.*$//' backend/.env > backend/.env.docker
#
# Then, against the compose stack — inside that network the database and SMTP are
# `db` and `mailpit`, not `localhost`:
#
#   docker run --rm --network itinera_default --env-file backend/.env.docker \
#     -e DATABASE_URL=postgresql://itinera:itinera@db:5432/itinera \
#     -e MAIL_HOST=mailpit itinera-api node dist/scripts/migrate.js
#
#   docker run --rm --network itinera_default -p 3000:3000 \
#     --env-file backend/.env.docker -e NODE_ENV=production \
#     -e DATABASE_URL=postgresql://itinera:itinera@db:5432/itinera \
#     -e MAIL_HOST=mailpit itinera-api
#
# `.env.docker` is git-ignored by the `.env.*` rule; it holds the same secrets.

# ─── build ───────────────────────────────────────────────────────────────────
# The full image, not slim: `nest build` needs devDependencies, and this layer is
# discarded anyway.
FROM node:24-bookworm AS build
WORKDIR /app

# Copied before the sources so a change to application code does not invalidate
# the dependency layer — the slowest step in the build.
COPY package.json package-lock.json ./
# `--ignore-scripts` is REQUIRED, not an optimisation. Without it `npm ci` runs
# this package's own `prepare`, which is `git config core.hooksPath .githooks` —
# and there is no git repository here, because `.dockerignore` excludes `.git`
# and should. `git config` then exits 128 and takes the whole build with it. The
# failure is not subtle once seen, but it arrived with the pre-commit hook long
# after this file was last built, which is why `ci.yml` now builds the image on
# every pull request.
#
# It costs nothing else: the flag also skips dependency install scripts, which
# is already what happens on the development machine — npm 12 blocks those by
# default and nothing in this tree needs one (CLAUDE.md §4.4). `argon2`, the one
# native dependency, resolves its prebuilt binary at require time rather than at
# install time.
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

# ─── dependencies ────────────────────────────────────────────────────────────
# A second, independent install with devDependencies omitted. Pruning the build
# stage's tree in place would work too, but a clean `npm ci --omit=dev` is the
# one that provably matches the lockfile.
FROM node:24-bookworm AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# `--ignore-scripts` for the same reason as the build stage above.
RUN npm ci --omit=dev --ignore-scripts

# ─── runtime ─────────────────────────────────────────────────────────────────
# Debian rather than Alpine. `argon2` ships prebuilt binaries for both glibc and
# musl, so Alpine would work and would be smaller — but the one native dependency
# in the tree is the one that authenticates every request, and a demo image is
# the wrong place to spend that risk to save 100 MB.
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# `type` and `engines` are read at runtime; `scripts` are not — the image invokes
# `node` directly, never `npm run`, so nothing here depends on devDependencies.
COPY --chown=node:node package.json ./

# The base image ships this user. Running as root inside a container is a habit
# worth not forming, and nothing here writes to the filesystem.
USER node

# ─── warm the npx cache for the Mapbox MCP server ────────────────────────────
# `mcp.config.ts` spawns the server as `npx -y @mapbox/mcp-server@0.14.0`, which
# on a cold machine downloads the package before the first tool call can run —
# minutes, paid by whoever sends the first chat turn that needs a map
# (CLAUDE.md §4.6.15). A container starts cold every time it is replaced, so
# without this the cost is paid again after every deploy and every restart.
#
# `--package=… -- node -e "0"` rather than running the server itself: the server
# speaks MCP over stdio and would sit waiting on stdin, hanging the build. npx
# keys its cache on the sorted package set, so this populates exactly the entry
# `npx -y @mapbox/mcp-server@0.14.0` looks up later.
#
# The version is duplicated from `MAPBOX_PACKAGE` in `src/mcp/mcp.constants.ts`
# and must be changed with it — a stale pin here is not a failure, only a cold
# cache, which is the quiet kind. `mcp-config.spec.ts` asserts the constant is
# pinned; nothing can assert this line agrees with it, because a Dockerfile is
# not on any spec's path.
#
# Run as `node` so the cache lands in that user's HOME, which is the one the
# process reads at runtime.
RUN npx --yes --package=@mapbox/mcp-server@0.14.0 -- node -e "0"

# ─── the release this image is ───────────────────────────────────────────────
# Passed by `release.yml` as `--build-arg APP_VERSION=v1.4.0` and reported by
# `GET /health/live`, which is how the deploy workflow tells the new container
# from the old one still answering (docs/08-deployment.md §13). Baked in as ENV
# rather than set on the host, so a rolled-back image reports its own version.
#
# Declared this late on purpose: every RUN after an ARG sees it, so a changing
# version would otherwise invalidate the npx cache layer above on every release.
# A build without the argument — `ci.yml`, or by hand — is `dev`.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

EXPOSE 3000

# Migrations are deliberately **not** part of the entrypoint. A restarting
# replica would race every other replica through the same migration, and a failed
# migration would turn into a crash loop that hides its own cause. Run
# `node dist/scripts/migrate.js` as a separate one-off before rolling the image
# out — the script exists precisely so this needs no devDependencies.
CMD ["node", "dist/main"]
