# syntax=docker/dockerfile:1
#
# One runtime image for every stage (Dev, Beta, Pro). Nothing is configured at build time:
# all configuration comes from runtime env vars. The image is public, so it must never contain secrets.
#
#   docker build --platform linux/amd64 -t uniform-administration .
#   docker build --platform linux/amd64 --build-arg APP_VERSION=2.8.2-a1b2c3d-snapshot -t uniform-administration .
#
# The image contains:
#   /app          the prebuilt Next.js app (standalone output), started by the default CMD
#   /app/migrate  Prisma CLI, schema, migrations and the bundled seed (see docs/image-and-chart.md)

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
# openssl: Prisma detects the OpenSSL version to pick the matching schema engine.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app

# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------------------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Full published version (e.g. 2.8.2-a1b2c3d-snapshot), written into package.json before the build, so
# /api/version shows exactly what runs. Empty (local builds) = package.json stays as it is.
ARG APP_VERSION=""
RUN if [ -n "$APP_VERSION" ]; then npm pkg set version="$APP_VERSION"; fi \
    && npx prisma generate \
    && npm run build \
    # Seed as one plain ESM file, so the image needs neither tsx nor tests/.
    # bcrypt is native and stays external; it is installed with the migrate tools.
    && npx esbuild prisma/seed.ts \
        --bundle --platform=node --format=esm --target=node24 \
        --external:bcrypt \
        --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" \
        --outfile=/out/seed.mjs \
    && node docker/migrate-package.mjs . > /out/package.json

# ---------------------------------------------------------------------------
# Prisma CLI (+ bcrypt for the seed), installed on its own so it does not mix with the
# traced node_modules of the standalone app.
FROM base AS migrate-tools
WORKDIR /app/migrate
COPY --from=builder /out/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund --no-package-lock \
    && npm cache clean --force

# ---------------------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PATH=/app/migrate/node_modules/.bin:$PATH

# App files stay owned by root (read-only for the app); only the Next.js cache is writable.
COPY --from=builder /app/build/standalone ./
COPY --from=builder /app/build/static ./build/static
COPY --from=builder /app/public ./public
RUN mkdir -p build/cache && chown node:node build/cache

COPY --from=migrate-tools /app/migrate ./migrate
COPY docker/prisma.config.ts ./migrate/prisma.config.ts
COPY prisma/schema.prisma ./migrate/prisma/schema.prisma
COPY prisma/migrations ./migrate/prisma/migrations
COPY --from=builder /out/seed.mjs ./migrate/prisma/seed.mjs

USER node
EXPOSE 3000
CMD ["node", "server.js"]
