FROM node:22-alpine AS builder
RUN npm install -g pnpm@10.24.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/runtime/package.json ./packages/runtime/
COPY services/gateway-service/package.json ./services/gateway-service/
COPY services/email-service/package.json ./services/email-service/
COPY services/push-service/package.json ./services/push-service/
COPY services/template-service/package.json ./services/template-service/
COPY services/webhook-service/package.json ./services/webhook-service/
# Use the verified cache first; allow downloads when the cache is cold.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store,sharing=locked CI=true pnpm install --offline --frozen-lockfile || CI=true pnpm install --frozen-lockfile
COPY scripts/finalize-package.mjs ./scripts/finalize-package.mjs
COPY packages ./packages
COPY services/template-service ./services/template-service
RUN pnpm build:packages && pnpm --filter template-service build

FROM node:22-alpine AS runtime
RUN npm install -g pnpm@10.24.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/runtime/package.json ./packages/runtime/
COPY services/gateway-service/package.json ./services/gateway-service/
COPY services/email-service/package.json ./services/email-service/
COPY services/push-service/package.json ./services/push-service/
COPY services/template-service/package.json ./services/template-service/
COPY services/webhook-service/package.json ./services/webhook-service/
RUN npm pkg delete scripts.prepare
# Use the verified cache first; allow downloads when the cache is cold.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store,sharing=locked CI=true pnpm install --offline --prod --frozen-lockfile --filter template-service... || CI=true pnpm install --prod --frozen-lockfile --filter template-service...
COPY --from=builder /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder /app/packages/contracts/dist-cjs ./packages/contracts/dist-cjs
COPY --from=builder /app/packages/runtime/dist ./packages/runtime/dist
COPY --from=builder /app/packages/runtime/dist-cjs ./packages/runtime/dist-cjs
COPY --from=builder /app/services/template-service/dist ./services/template-service/dist
EXPOSE 3004
CMD ["node","services/template-service/dist/main.js"]
