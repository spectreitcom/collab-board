# syntax=docker/dockerfile:1.7
# NestJS API. Build context: repository root (`docker build -f apps/api/Dockerfile .`).
#
# Targets:
#   dev      – full workspace install; source bind-mounted by docker-compose.dev.yml (hot reload)
#   migrate  – Prisma CLI running `prisma migrate deploy`
#   runtime  – minimal production image (default)

ARG NODE_IMAGE=node:24.23.0-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.22.0 --activate
WORKDIR /app

# Package download depends only on the lockfile, so this layer stays cached across source changes.
FROM base AS fetch
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

FROM fetch AS dev
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --offline --frozen-lockfile
EXPOSE 4000
# API + shared packages in watch mode (turbo.json `dev`).
CMD ["pnpm", "turbo", "run", "dev", "--filter=@board/api..."]

FROM dev AS build
RUN pnpm turbo run build --filter=@board/api...
# Self-contained bundle: dist + production node_modules with workspace packages copied in.
# --no-optional: @prisma/client resolves its optional `prisma` peer (the CLI, ~300 MB with Studio and
# TypeScript) as an optional dependency; the runtime only needs the generated client.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm deploy --filter=@board/api --prod --no-optional --legacy --ignore-scripts /out

FROM build AS migrate
WORKDIR /app/apps/api
CMD ["pnpm", "db:migrate:deploy"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    API_PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://localhost:'+process.env.API_PORT+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
