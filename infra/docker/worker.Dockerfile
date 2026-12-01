# Pin base digest in a later hardening pass.
# Node >= 25 no longer bundles corepack: pnpm (package.json `packageManager`) is installed with npm.
FROM node:26.13.1-bookworm-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@12.21.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/worker/package.json apps/worker/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/money/package.json packages/money/
COPY packages/testing/package.json packages/testing/
RUN pnpm install --frozen-lockfile --filter "@sharghi/worker..."

FROM deps AS build
COPY . .
# The worker runs the API's compiled modules (`@sharghi/api/worker`): build the whole
# dependency chain in topological order.
RUN pnpm --filter "@sharghi/worker..." build

FROM node:26.13.1-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN npm install -g pnpm@12.21.0
COPY --from=build /app /app
CMD ["pnpm", "--filter", "@sharghi/worker", "start"]
