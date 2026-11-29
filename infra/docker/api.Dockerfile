# Pin base digest in a later hardening pass.
FROM node:26.13.1-bookworm-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@12.21.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/money/package.json packages/money/
COPY packages/testing/package.json packages/testing/
RUN pnpm install --frozen-lockfile --filter @sharghi/api...

FROM deps AS build
COPY . .
RUN pnpm --filter @sharghi/contracts build \
 && pnpm --filter @sharghi/money build \
 && pnpm --filter @sharghi/api build

FROM node:26.13.1-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN npm install -g pnpm@12.21.0
COPY --from=build /app /app
EXPOSE 3001
ENV PORT=3001
CMD ["pnpm", "--filter", "@sharghi/api", "start"]
