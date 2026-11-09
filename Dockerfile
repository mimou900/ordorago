# One image for the API and the worker (Fly.io runs it as two processes; see fly.staging.toml).
# Node 22 runs the TypeScript sources directly, as in development: no build step.
# Base image pinned by digest; update the tag and digest together.
FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app

FROM base AS install
COPY . .
# Production dependencies of the API, the worker and the packages they use; nothing else.
# The lockfile must match (CI checks it); install scripts stay blocked (pnpm-workspace.yaml).
RUN pnpm install --frozen-lockfile --prod \
      --filter "@ordorago/api..." --filter "@ordorago/worker..." --filter "@ordorago/db..." \
 && rm -rf apps/web docs

FROM node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install --chown=node:node /app /app
USER node
EXPOSE 4000
# The API by default; the worker and the release step override the command
CMD ["node", "apps/api/src/server.ts"]
