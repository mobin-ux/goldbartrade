# AGENTS.md — Sharghi Gold

Lead engineer context for Cursor agents. Full rules: `docs/MASTER_BRIEF.md`.

## Priorities

1. Correctness of money and gold  
2. Security  
3. Fidelity to `design/`  
4. Operability  

Never invent business rules — record questions in `docs/OPEN_QUESTIONS.md`.

## Invariants (brief §§6–8)

- Modular monolith: one API + one worker, one PostgreSQL. No broker, no event sourcing for money.
- Double-entry ledger in IRR / XAU750_MG / EMAMI_PC. Balances derived from entries. Journals/entries append-only.
- Holds are ledger transfers (`available` ↔ `reserved_*`).
- State machines with guarded transitions; optimistic concurrency + row locks; DB clock for deadlines.
- Every mutating endpoint needs `Idempotency-Key` (UUIDv7).
- Transactional outbox; never call externals inside a money transaction.
- External systems only via ports/adapters (fake in dev/tests).
- No floating point for money, quantity, or price. Rounding only in `@sharghi/money`.
- Clients may preview amounts; server never trusts client-supplied money figures.

## Layout

```
apps/api | apps/worker | apps/customer-pwa | apps/admin
packages/contracts | money | ui | design-tokens | i18n | testing
db/migrations | infra | docs | design (read-only)
```

## Commands

```bash
pnpm install
pnpm tokens:build
pnpm typecheck && pnpm lint && pnpm test
pnpm --filter @sharghi/api dev          # http://localhost:3001/health
pnpm --filter @sharghi/customer-pwa dev # http://localhost:5173
pnpm --filter @sharghi/admin dev        # http://localhost:5174
docker compose -f infra/docker-compose.yml up -d
```

Set `VITE_API_URL=http://localhost:3001` if the apps need an explicit API base URL.


## Hard never-dos

Float money; UPDATE/DELETE ledger rows; skip idempotency; trust client amounts; hardcode business params; call externals outside adapters or inside money txs; log PII/secrets; `any` / `@ts-ignore` in money code; pre-release deps; CDN/runtime deps outside the deployment; edit `design/`.

## Pointers

- Money rules / phases: `docs/MASTER_BRIEF.md` §§7–9, 19  
- Tokens / screens: `design/project/ds/sharghi-gold/tokens.json`, `*.dc.html`, `canvas.json`  
- Decisions: `docs/adr/`  
- Open questions: `docs/OPEN_QUESTIONS.md`
