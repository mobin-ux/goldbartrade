# ADR 0009 — Quality gates: database suites cannot skip in CI; layer boundaries actually enforced

## Status

Accepted — post-Phase 4 hardening (before Phase 5)

## Context

A review after Phase 4 found two gates that passed without checking anything:

1. **Database suites skipped silently.** `resolveTestDatabase()` returns `null` when PostgreSQL is
   unreachable and each suite skips itself. CI had no PostgreSQL service, so the ledger property
   tests, the approve-vs-expire race and the Phase 3/4 exit tests (160 of 296 API tests) never ran,
   while CI stayed green. Turbo's strict env mode would also have stripped any flag set in CI, and
   test results were cached without hashing `db/migrations`.
2. **The module-boundary lint rule was inert.** `eslint-plugin-boundaries` resolves imports with
   `eslint-import-resolver-node`, which cannot map the ESM `./x.js` specifiers to `x.ts`. Every
   relative import was unresolved and therefore allowed, hiding eight upward dependencies
   (trading → company ×6, money-core → customer-access ×2), against brief §6.1.

## Decision

- `REQUIRE_TEST_DB=1` makes `resolveTestDatabase()` throw instead of returning `null`. CI runs a
  `postgres:18.7` service and sets `REQUIRE_TEST_DB=1` and `DATABASE_URL` on `pnpm test`. Local runs
  without a database still skip (with the existing warning).
- `turbo.json` declares `DATABASE_URL`, `REQUIRE_TEST_DB`, `USE_TESTCONTAINERS` and `MIGRATIONS_DIR`
  as `test` env (passed through and part of the cache hash) and adds `db/migrations/**` to the test
  inputs.
- A local resolver `tools/eslint/ts-js-resolver.cjs` (eslint-module-utils interface v2, ~50 lines)
  maps `.js` → `.ts` and falls back to Node resolution. Chosen over adding
  `eslint-import-resolver-typescript` to avoid a new dependency for a lint-only concern (brief §14).
- Upward dependencies removed:
  - Trading owns `CompanyRiskPort` (`trading/oms/application/company-risk.port.ts`: open count
    difference, exposure status). The company layer implements it in `company/risk/` and binds
    `COMPANY_RISK_PORT` from a `@Global()` `CompanyRiskModule` imported by `AppModule`. OMS, desk
    and dashboard inject the port; `OmsModule` / `DeskModule` no longer import `HedgingModule`.
  - The idempotent HTTP helpers moved from `customer-access/common/http-helpers.ts` to
    `platform/idempotency/http-helpers.ts` (they depend only on platform code).

## Consequences

- CI fails when the database is unreachable, so it can only pass after running every money suite.
- New upward imports fail lint. Future cross-layer needs (e.g. Phase 5 treasury signals for OMS)
  follow the same port pattern: the lower layer defines the interface, the higher layer binds it.
- Behaviour is unchanged: `CompanyRiskAdapter.exposureStatus` uses the same `HedgeService.overview`
  that `isBreached` used.
