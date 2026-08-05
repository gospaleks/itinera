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
RUN npm ci

COPY . .
RUN npm run build

# ─── dependencies ────────────────────────────────────────────────────────────
# A second, independent install with devDependencies omitted. Pruning the build
# stage's tree in place would work too, but a clean `npm ci --omit=dev` is the
# one that provably matches the lockfile.
FROM node:24-bookworm AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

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

EXPOSE 3000

# Migrations are deliberately **not** part of the entrypoint. A restarting
# replica would race every other replica through the same migration, and a failed
# migration would turn into a crash loop that hides its own cause. Run
# `node dist/scripts/migrate.js` as a separate one-off before rolling the image
# out — the script exists precisely so this needs no devDependencies.
CMD ["node", "dist/main"]
