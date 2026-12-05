# ----------------------------------------
# Stage 1: Builder
# ----------------------------------------
FROM node:22-alpine AS builder

# Install pnpm specific version
RUN npm install -g pnpm@10.20.0

WORKDIR /app

# Copy Workspace Configs
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json ./

# Copy Manifests (package.json) ONLY
# This allows Docker to cache the 'install' step if dependencies haven't changed
COPY services/gateway-service/package.json ./services/gateway-service/
COPY shared/package.json ./shared/

# Install Dependencies with CACHING
# --mount saves downloaded packages to your disk so re-builds are instant
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Copy Source Code (After install, so code changes don't re-trigger install)
COPY services/gateway-service ./services/gateway-service
COPY shared ./shared

# Re-link workspace dependencies after copying source
# This ensures pnpm workspace symlinks point to actual copied files
RUN pnpm install --offline --frozen-lockfile

# Build Shared Library FIRST
RUN pnpm --filter @dns/shared run build

# Build Gateway Service
RUN pnpm --filter gateway-service run build


# ----------------------------------------
# Stage 2: Production Runner
# ----------------------------------------
FROM node:22-alpine

RUN npm install -g pnpm@10.20.0

WORKDIR /app

# Copy Workspace Configs & Manifests
COPY pnpm-workspace.yaml ./
COPY package.json ./
COPY pnpm-lock.yaml ./
COPY services/gateway-service/package.json ./services/gateway-service/
COPY shared/package.json ./shared/

# Surgically remove the 'prepare' script
# This stops Husky from crashing the build, allowing us to remove --ignore-scripts
RUN npm pkg delete scripts.prepare

# Install ONLY Production Dependencies with CACHING
# --ignore-scripts is REMOVED so symlinks are created!
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile --filter gateway-service...

# Copy Built Code
COPY --from=builder /app/services/gateway-service/dist ./services/gateway-service/dist
COPY --from=builder /app/shared/dist ./shared/dist

COPY scripts/application.mjs ./scripts/application.mjs

EXPOSE 3005

CMD ["node", "shared/dist/workers/webhook-server.js"]