# Step 2 plan — Worker (outbox, jobs, ledger verification, sweeper)

Status: **implemented** — slices 1–4 done on `feat/worker` (approved 2026-11-29). Database tests run in CI only (see PR); assumptions W-7…W-9 in `docs/OPEN_QUESTIONS.md`. Post-Phase 4 platform debt (brief §5, §6.2, §7, §9), to be done before Phase 5, which adds many scheduled jobs (nightly reconciliation, day close, statement import).

**Prerequisite:** PR #1 (quality gates) green — this work is only verifiable with the real-PostgreSQL suites. Branch `feat/worker` is cut from `chore/quality-gates` and rebased on `master` once PR #1 merges.

## Why

`apps/worker` is still the Phase 0 idle stub. As a result:

| Gap | Effect today | Brief |
|---|---|---|
| No outbox dispatcher | `outbox_events.published_at` is never set; the unpublished index grows forever. Customer notifications are created only when the customer opens `GET /v1/notifications` (a GET that writes). | §6.2 transactional outbox, dispatched by the worker at-least-once |
| No scheduled jobs | Invariant 3 ("cached balance = sum of entries, verified nightly by a job that alerts") is unchecked in production. | §4 pg-boss, §7 |
| Expiry sweeper in the API | Runs on every API instance via `setInterval` (P3-39). Safe (`SKIP LOCKED`) but tied to HTTP scaling and deploys. | §5 worker owns the sweeper |
| Price feed never polled | Ticks and customer prices change only when staff call `/pricing/ingest` or `/publish`. Prices go stale after `pricing.staleness_seconds` (60 s) and trading stops. | §8 primary source, automatic failover, spike filter |
| Dockerfiles use `corepack enable` | Image builds fail on Node 26 (corepack no longer bundled), as CI did. | §4 |

## Architecture

- **Same codebase (brief §5):** a `WorkerModule` lives in `apps/api/src/worker/` and imports only the modules the jobs need (no HTTP controllers are registered: the worker uses `NestFactory.createApplicationContext`). `apps/api` exports `bootstrapWorker()` through a package `exports` entry; `apps/worker/src/main.ts` calls it and handles signals. The worker reuses the same services, transactions and ledger code as the API — no duplicated money logic.
- **Two kinds of job, as the brief splits them:**
  - **Dedicated loops** for sub-minute work: order-expiry sweeper (1 s), outbox dispatcher (~0.5 s), price feed poller (setting). Each loop never overlaps itself and is safe with several worker instances (`FOR UPDATE SKIP LOCKED` / advisory lock).
  - **pg-boss 12** (already pinned as `pg-boss@12.39.0` in `apps/api`, so no new dependency) for cron and retried jobs: the nightly ledger verification now; Phase 5 jobs later. pg-boss keeps its own `pgboss` schema in the same database.
- **Graceful shutdown:** on SIGTERM, loops stop taking new work, the in-flight transaction finishes, pg-boss stops, then the pool closes.
- **Layering:** the worker module is a composition root (like `AppModule`), not a boundary element; jobs stay inside their owning modules (sweeper in trading/desk, verification in money-core/ledger, dispatcher in platform/outbox).

## Slices (each: migration → domain → use case → wiring → tests → docs)

### Slice 1 — Worker runtime and sweeper move
- `WorkerModule`, `bootstrapWorker()`, `apps/worker` boots it; structured pino logs with redaction; a liveness heartbeat log line per loop.
- `OrderExpiryScheduler` moves to the worker. The API no longer schedules it (`ORDER_EXPIRY_SWEEP_MS` keeps working in the worker; `0` disables).
- Fix both Dockerfiles: `npm install -g pnpm@12.21.0` instead of corepack.

### Slice 2 — Outbox dispatcher (migration 013)
- Loop: claim up to N due events (`published_at IS NULL AND available_at <= now()`, ordered, `FOR UPDATE SKIP LOCKED`); each event runs in **its own transaction** with its consumers, then sets `published_at`.
- Consumers are registered per event type and receive the transaction handle (DB-only work, no external calls inside it). First consumer: customer notifications (already idempotent through the unique `source_event_id`). Types with no consumer (e.g. `price.published`, `approval.*`, `order.queued`) are marked published as no-ops.
- Failure: `attempts + 1`, `last_error` (no PII; message only), `available_at = now() + backoff`; after `outbox.max_attempts` the event is **parked** (stays unpublished, excluded from claiming) and logged at error for staff follow-up.
- `GET /v1/notifications` becomes read-only (the drain call is removed).
- The SSE relay is unchanged: it stays in the API, which owns the SSE connections, and reads committed rows.

### Slice 3 — pg-boss + nightly ledger verification
- Start pg-boss in the worker; schedule `ledger.verify` from setting `jobs.ledger_verify_cron` (default `0 3 * * *`, tz `Asia/Tehran`).
- The job checks invariant 1 (`ledger_unit_sums()` = 0 per unit), invariant 3 (`ledger_verify_balances()` empty) and invariant 6 (customer gold / coin liabilities ≤ vault). It records a run row and, per finding, an OPEN reconciliation item, plus an audit event and an error-level log.
- Migration 014: `ledger_check_runs` (id, trigger, started/finished, outcome, counts) and `ledger_check_findings` (`LEDGER_BALANCE_DIFF` with the account, `LEDGER_UNIT_IMBALANCE`, `COVERAGE_SHORTFALL`; OPEN / WAIVED / RESOLVED; figures immutable by trigger; at most one OPEN finding per problem). **Changed during build:** findings live in the ledger module's own table instead of the inventory module's `reconciliation_items` (no module writes another's tables, and that table's unique key would block reopening a problem after it was resolved). Phase 5 reconciliation reads both.
- While any ledger item is OPEN, auto-approval is off (new risk flag `LEDGER_DIFF`, same mechanism as `COUNT_DIFF`, P4-4). See W-1.
- Manual trigger for staff: `POST /v1/staff/ledger/verify` (`second_approval_money_price`, idempotent) — useful for the Phase 5 day close.

### Slice 4 — Price feed poller (migration 015; ships off, W-4)
- Loop every `pricing.feed_poll_seconds`: fetch each instrument from the feed adapter (outside any transaction), record the tick, then publish through the existing `publishNow` path (active manual price still wins).
- **Spike filter (brief §8):** a tick that moves more than `pricing.spike_ppm_per_minute` against the last accepted mid is stored as rejected, **not published**, and alerted (log + audit). The previous price then goes stale and trading stops — the safe default. This closes P3-16.
- Backup source / failover stays out of scope until a real provider exists (P3-20, Q7).

## Tests (real PostgreSQL; written first for money paths)

1. Dispatcher: N events × 3 concurrent dispatchers → each event published exactly once, exactly one notification per customer event; a consumer that throws → retried with backoff, then parked at `max_attempts`; crash between claim and commit → re-claimed (nothing half-applied).
2. Sweeper in the worker: overdue orders expire and their holds are released; the approve-vs-expire race test still passes (unchanged code, new host).
3. Ledger verification: clean ledger → run OK, no items; a balance row tampered directly as superuser → `LEDGER_BALANCE_DIFF` item + auto-approval off (order goes to the desk with `LEDGER_DIFF`); resolving the item re-enables it; re-running the same night does not duplicate items.
4. Price poller: normal tick → published; spike tick → not published, alert recorded, prices go stale and quotes are refused; manual price active → feed not used for publishing.
5. Worker boot: `bootstrapWorker()` resolves its DI graph; SIGTERM stops cleanly mid-loop.
6. Existing suites stay green (`GET /v1/notifications` tests updated for read-only behaviour: they dispatch first).

## Open questions (→ `OPEN_QUESTIONS.md` as W-1 … W-6 when coding)

| # | Question | Proposed safe default |
|---|---|---|
| W-1 | Should an open ledger difference stop auto-approval? | **Yes** (desk only), like `COUNT_DIFF`, until resolved by a correcting journal (Phase 5) or waived by a general manager. |
| W-2 | Who is alerted, and how? No alerting stack or on-duty SMS exists yet. | Error log + audit event + open reconciliation item (shown on the dashboard in Phase 5). SMS to the on-duty manager later. |
| W-3 | Nightly verification time. | 03:00 Tehran (`jobs.ledger_verify_cron`). |
| W-4 | Feed poll frequency and whether prices auto-publish (brief Q7). | Ship slice 4 with `pricing.feed_poll_seconds` = **0 (off)** until you set a frequency; staff publishing keeps working. |
| W-5 | Outbox retry policy. | `outbox.max_attempts` = 10, backoff 2ⁿ s capped at 5 min. |
| W-6 | SMS / push for customer notifications (P2-16). | Still out of scope: needs approved Persian copy and an SMS provider. The dispatcher makes it a new consumer later. |

## Explicit non-goals
- SMS / push delivery, Web Push (W-6).
- Phase 5 reconciliation UI, correcting journals, day close.
- Moving the SSE relay or adding Valkey fan-out (ADR 0008 stands).
- Backup price source / failover (needs a real provider).
