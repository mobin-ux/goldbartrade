# Sharghi Gold (شرقی گلد)

Platform for buying and selling melted 18-karat gold and Emami coins against the company, plus the admin panel.

## Prerequisites

- Node.js **26.13.1** LTS (see `.nvmrc`)
- pnpm **12.21.0** (`corepack enable && corepack prepare pnpm@12.21.0 --activate`)
- Docker (for Postgres 18.7 and Valkey 9.2.0)

## Setup

```bash
pnpm install
pnpm tokens:build
docker compose -f infra/docker-compose.yml up -d
pnpm --filter @sharghi/api dev   # http://localhost:3001/health
pnpm --filter @sharghi/customer-pwa dev
pnpm --filter @sharghi/admin dev
```

Default API port is **3001** (override with `PORT`). Set `VITE_API_URL=http://localhost:3001` for the apps.


## Commands

| Command | Purpose |
|---|---|
| `pnpm typecheck` | Type-check all packages |
| `pnpm lint` | ESLint (boundaries, no-float, no-raw-colour) |
| `pnpm test` | Unit tests |
| `pnpm build` | Build all packages and apps |
| `pnpm ci` | Full local CI suite |

## Docs

- [Master brief](docs/MASTER_BRIEF.md)
- [Open questions](docs/OPEN_QUESTIONS.md)
- [ADRs](docs/adr/)
- Agent guide: [AGENTS.md](AGENTS.md)

`design/` is read-only source of truth for UI.
