FROM node:26.13.1-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/worker/package.json apps/worker/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/money/package.json packages/money/
RUN pnpm install --frozen-lockfile --filter @sharghi/worker...

FROM deps AS build
COPY . .
RUN pnpm --filter @sharghi/contracts build \
 && pnpm --filter @sharghi/money build \
 && pnpm --filter @sharghi/api build \
 && pnpm --filter @sharghi/worker build

FROM node:26.13.1-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
COPY --from=build /app /app
CMD ["pnpm", "--filter", "@sharghi/worker", "start"]
