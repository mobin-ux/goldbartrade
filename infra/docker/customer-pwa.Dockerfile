FROM node:26.13.1-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm tokens:build \
 && pnpm --filter @sharghi/design-tokens build \
 && pnpm --filter @sharghi/i18n build \
 && pnpm --filter @sharghi/contracts build \
 && pnpm --filter @sharghi/ui build \
 && pnpm --filter @sharghi/customer-pwa build

FROM nginx:1.29-alpine AS runner
COPY --from=build /app/apps/customer-pwa/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
