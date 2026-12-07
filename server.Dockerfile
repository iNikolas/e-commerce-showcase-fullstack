# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app

# 1. Install build dependencies for shared + server workspaces
FROM base AS builder
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/
COPY packages/e2e/package.json ./packages/e2e/

RUN npm ci --workspace=packages/shared --workspace=packages/server

COPY packages/shared ./packages/shared
COPY packages/server ./packages/server

RUN npm run build -w packages/shared && npm run build -w packages/server

# 2. Ephemeral migrator target (schema push + idempotent seed)
FROM base AS migrator

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/
COPY packages/e2e/package.json ./packages/e2e/

RUN npm ci --workspace=packages/shared

COPY --from=builder /app/packages/shared ./packages/shared

ENV NODE_ENV=production
USER node
CMD ["sh", "-eu", "-c", "npm run db:push -w packages/shared -- --force --verbose && npm run db:seed -w packages/shared"]

# 3. Lean production runtime shared by API and BullMQ worker
FROM base AS runner
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/
COPY packages/e2e/package.json ./packages/e2e/

RUN npm ci --omit=dev --workspace=packages/shared --workspace=packages/server && npm cache clean --force

COPY --from=builder --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=node:node /app/packages/server/dist ./packages/server/dist

USER node
WORKDIR /app/packages/server
EXPOSE 4000

CMD ["node", "dist/main.js"]
