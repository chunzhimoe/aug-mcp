FROM node:20-slim AS builder

RUN apt-get update && apt-get install -y git python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

# ── 1. Copy workspace-level config for dependency caching ──────
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./

# ── 2. Copy package.json for each needed workspace package ─────
COPY packages/core/package.json packages/core/
COPY packages/ace-index/package.json packages/ace-index/
COPY packages/admin-ui/package.json packages/admin-ui/

# ── 3. Install dependencies (cached unless lockfile changes) ───
RUN pnpm install --frozen-lockfile

# ── 4. Copy source code ───────────────────────────────────────
COPY packages/core/ packages/core/
COPY packages/ace-index/ packages/ace-index/
COPY packages/admin-ui/ packages/admin-ui/

# ── 5. Build everything ───────────────────────────────────────
#   core → ace-index (backend)
#   admin-ui (frontend, output to packages/admin-ui/dist/)
RUN pnpm --filter @zilliz/claude-context-core build \
    && pnpm --filter @anthropic/ace-admin-ui build \
    && pnpm --filter @anthropic/ace-index build

# ── Production image ──────────────────────────────────────────
FROM node:20-slim

RUN apt-get update && apt-get install -y git && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

# Copy workspace config + lockfile
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./
COPY packages/core/package.json packages/core/
COPY packages/ace-index/package.json packages/ace-index/
COPY packages/admin-ui/package.json packages/admin-ui/

# Install production deps only
RUN pnpm install --frozen-lockfile --prod

# Copy built artifacts from builder
COPY --from=builder /app/packages/core/dist/ packages/core/dist/
COPY --from=builder /app/packages/ace-index/dist/ packages/ace-index/dist/
COPY --from=builder /app/packages/admin-ui/dist/ packages/admin-ui/dist/

EXPOSE 3000
VOLUME ["/data/ace"]

ENV NODE_ENV=production
ENV ACE_DATA_DIR=/data/ace

CMD ["node", "packages/ace-index/dist/index.js"]
