# syntax=docker/dockerfile:1

FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 1. Build shared package and Next.js standalone bundle
FROM base AS builder
ARG NEXT_PUBLIC_API_URL=/api
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/
COPY packages/e2e/package.json ./packages/e2e/

RUN npm ci --workspace=packages/shared --workspace=packages/client

COPY packages/shared ./packages/shared
COPY packages/client ./packages/client

RUN npm run build -w packages/shared \
  && npm run build -w packages/client \
  && mkdir -p packages/client/public

# 2. Minimal standalone runtime
FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder --chown=node:node /app/packages/client/.next/standalone ./
COPY --from=builder --chown=node:node /app/packages/client/.next/static ./packages/client/.next/static
COPY --from=builder --chown=node:node /app/packages/client/public ./packages/client/public

USER node
EXPOSE 3000

CMD ["node", "packages/client/server.js"]
