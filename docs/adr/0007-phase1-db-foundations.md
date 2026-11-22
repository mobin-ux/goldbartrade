# ADR 0007 — Phase 1 database foundations

Status: accepted (Phase 1 prerequisite infrastructure)

## Decisions

1. **Migration runner**: `db/migrate.ts` (run with `tsx`, `pnpm db:migrate`) applies `db/migrations/*.sql` in lexical order, one transaction per file, tracked in `schema_migrations`, serialised by an advisory lock. Forward-only; no down migrations. Files already applied are never re-run, so an edited migration only takes effect on a fresh database — pre-release only.
2. **Roles**: `sharghi_migrator` (DDL) and `sharghi_app` (DML) are created `NOLOGIN` when the migrating user may create roles; grants go through the `app_grant()` helper and become no-ops when the role does not exist (local development uses the `sharghi` superuser). Append-only **triggers** apply to every role regardless.
3. **UUIDv7 and hashing in the database**: PostgreSQL 18 `uuidv7()` and `sha256()` are used (no extensions).
4. **Ledger balance convention**: each account has a `normal_side`; `balance = normal-side entries − other-side entries`. Balances are maintained by a `SECURITY DEFINER` trigger on `ledger_entries` so they cannot diverge from entries; the app role cannot update a balance (it only holds column-level `UPDATE (updated_at)` so `SELECT … FOR UPDATE` works). Journals balance per unit through deferred constraint triggers.
5. **Audit hash chain in the database**: `seq`, `prev_hash` and `row_hash` are assigned by a `BEFORE INSERT` trigger under an advisory lock, hashing a `jsonb_build_array(...)` of the row (unambiguous). `audit_verify_chain()` verifies it.
6. **Settings are append-only versions** (`effective_from <= now()`); money/price settings carry `affects_money` and change only through approvals.
7. **Idempotency**: key row + effect commit in one transaction; business failures are *returned* (not thrown) so failed-attempt counters and audit rows commit and are stored with the key.
8. **Sessions** are opaque server-side tokens in `HttpOnly; Secure; SameSite=Strict` cookies; only the SHA-256 is stored; cookies are parsed/serialised by a small in-repo helper (no extra dependency).
9. **Test databases**: `@sharghi/testing` creates an isolated migrated database per test file on the server at `DATABASE_URL` (default: docker-compose Postgres) or, with `USE_TESTCONTAINERS=1`, in a `postgres:18.7` container. When nothing is reachable DB suites skip with a console message.

## Consequences

- A fresh clone needs `docker compose -f infra/docker-compose.yml up -d postgres && pnpm db:migrate` before DB tests run for real.
- Audit writers serialise on one advisory lock (acceptable at current volume; measured in Phase 7).
