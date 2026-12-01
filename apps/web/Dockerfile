# syntax=docker/dockerfile:1.7
# TanStack Start SSR frontend. Build context: repository root (`docker build -f apps/web/Dockerfile .`).
#
# Targets:
#   dev      – full workspace install; source bind-mounted by docker-compose.dev.yml (Vite HMR)
#   runtime  – minimal production image served by srvx (default)

ARG NODE_IMAGE=node:24.23.0-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    TURBO_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.22.0 --activate
WORKDIR /app

FROM base AS fetch
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

FROM fetch AS dev
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --offline --frozen-lockfile
EXPOSE 3000
CMD ["pnpm", "turbo", "run", "dev", "--filter=@board/web..."]

FROM dev AS build
RUN pnpm turbo run build --filter=@board/web...
# The SSR bundle includes all dependencies (vite.config.ts `ssr.noExternal`), so the runtime needs only
# the build output and the srvx server, pinned to the version declared in apps/web/package.json.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    mkdir -p /out && cp -r apps/web/dist /out/dist \
    && cd /out \
    && echo '{"name":"board-web-runtime","private":true,"type":"module"}' > package.json \
    && npm install --omit=dev --no-audit --no-fund \
         "srvx@$(node -p "require('/app/apps/web/package.json').dependencies.srvx")"

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/srvx", "--prod", "-s", "../client", "dist/server/server.js"]
