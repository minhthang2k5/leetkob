# syntax=docker/dockerfile:1
FROM node:20-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY sandbox/package.json sandbox/package.json
COPY checker/package.json checker/package.json
COPY worker/package.json worker/package.json
COPY backend/package.json backend/package.json
RUN npm ci --ignore-scripts
COPY shared/ shared/
COPY sandbox/ sandbox/
COPY checker/ checker/
COPY worker/ worker/
COPY backend/ backend/
COPY deploy/smoke.mjs deploy/restart-check.mjs deploy/verification-client.mjs deploy/
COPY deploy/pa4-health.mjs deploy/pa4-health-core.mjs deploy/
RUN npm run prisma:generate -w backend && npm run build:libs \
    && npm run build -w backend && npm run build -w @leetkob/worker \
    && node node_modules/typescript/bin/tsc --target ES2022 --module commonjs \
       --esModuleInterop --skipLibCheck --rootDir backend --outDir backend/seed-dist backend/prisma/accounts.ts

FROM build AS tools
USER node
CMD ["npm", "run", "db:migrate", "-w", "backend"]

FROM build AS production-deps
RUN npm prune --omit=dev --ignore-scripts

FROM node:20-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/shared/package.json ./shared/package.json
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/sandbox/package.json ./sandbox/package.json
COPY --from=build /app/sandbox/dist ./sandbox/dist
COPY --from=build /app/checker/package.json ./checker/package.json
COPY --from=build /app/checker/dist ./checker/dist
COPY --from=build /app/worker/package.json ./worker/package.json
COPY --from=build /app/worker/dist ./worker/dist
COPY --from=build /app/backend/package.json ./backend/package.json
COPY --from=build /app/backend/dist ./backend/dist
USER node

FROM runtime AS backend
EXPOSE 3000
CMD ["node", "backend/dist/server.js"]

FROM docker:28-cli AS docker-cli
FROM runtime AS worker
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
CMD ["node", "worker/dist/main.js"]

FROM node:20-bookworm-slim AS frontend-build
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY frontend/ ./
RUN npm run build

FROM caddy:2-alpine AS web
RUN mkdir -p /config/caddy /data/caddy && chown -R 10001:10001 /config /data
COPY --from=frontend-build /frontend/dist /srv
COPY --chmod=644 deploy/Caddyfile /etc/caddy/Caddyfile
USER 10001:10001
