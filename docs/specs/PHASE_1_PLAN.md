# Phase 1 plan — Platform and money core

Status: **awaiting owner approval** — do not implement until approved.

Scope from brief §19: identity/sessions (customers + staff), roles/permissions, audit, settings (`effective_from`), approvals, outbox, jobs, ledger, instruments, pricing (fake + manual + one real-shaped feed). Admin UI: sign-in, staff/roles, audit, approvals, pricing.

Exit: ledger invariants §7 under concurrent randomised load; golden sell journal (order 48217); maker cannot approve own request.

Out of scope (later phases): customer PWA login/OTP/KYC screens (Phase 2 UI; OTP APIs exist in Phase 1 for session plumbing); OMS/desk/quotes consumption (Phase 3); wallet deposits/withdrawals (Phase 2); inventory pieces (Phase 4).

---

## 1. Architecture slices

```mermaid
flowchart TB
  subgraph platform [Layer 1 Platform]
    identity[identity-access]
    audit[audit]
    config[config-instruments]
    approvals[approvals]
    outbox[outbox]
    jobs[jobs]
  end
  subgraph moneyCore [Layer 2 Money core]
    ledger[ledger]
    pricing[pricing]
  end
  identity --> audit
  approvals --> audit
  approvals --> outbox
  config --> approvals
  pricing --> config
  pricing --> approvals
  pricing --> outbox
  ledger --> outbox
  jobs --> outbox
```

Modules live under `apps/api/src/modules/{platform,money-core}/…` with `domain/`, `application/`, `infra/`, `http/`. Worker shares domain/application and runs outbox dispatcher + pg-boss + price feed poller.

---

## 2. Data model and migrations

Forward-only SQL in `db/migrations/`. Separate roles: `sharghi_migrator` (DDL) and `sharghi_app` (DML with least privilege). Migration runner: small Kysely/`node-pg-migrate`-style script invoked by CI and Compose.

### 2.1 Platform tables

| Table | Purpose |
|---|---|
| `customers` | id (UUIDv7), mobile_e164 (unique), status, created_at |
| `staff_users` | id, username (unique), password_hash (Argon2id), display_name, role_id, totp_secret_enc, totp_enabled, status, failed_login_count, locked_until, created_at |
| `roles` | id, code (`GENERAL_MANAGER`…`COMPLIANCE`), name_fa |
| `permissions` | id, code (string), description |
| `role_permissions` | role_id, permission_code — seed from brief §13 matrix |
| `sessions` | id, actor_type (`customer`\|`staff`), actor_id, token_hash, device_binding, ip, user_agent, expires_at, rotated_from, revoked_at |
| `customer_otp_challenges` | id, mobile_e164, code_hash, expires_at, attempts, consumed_at, ip, device_id |
| `staff_ip_allowlist` | cidr or exact IP, label, enabled |
| `audit_events` | id, seq (bigserial), prev_hash, row_hash, actor_type, actor_id, action, entity_type, entity_id, before_json, after_json, ip, user_agent, created_at — append-only + hash chain |
| `settings` | id, key, value_json, value_type, effective_from, created_by, created_at — versioned; current = latest `effective_from <= now()` |
| `approval_requests` | id, type, state, payload_json (exact command), maker_id, checker_id null, outcome null, created_at, decided_at — CHECK maker_id <> checker_id when decided |
| `idempotency_keys` | key (UUIDv7), actor_type, actor_id, request_hash, response_status, response_body, created_at — unique (actor, key) |
| `outbox_events` | id, type, payload_json, created_at, published_at null, attempts |
| `instruments` | code (`GOLD_750`, `EMAMI_COIN`), unit, price_step_toman, min_order, enabled |

### 2.2 Ledger tables (brief §7)

| Table | Notes |
|---|---|
| `ledger_accounts` | id, owner_type (`customer`\|`company`), owner_id null for company, kind (`available`, `reserved_order`, … company kinds), unit (`IRR`\|`XAU750_MG`\|`EMAMI_PC`), can_go_negative bool |
| `ledger_journals` | id UUIDv7, human_number, type, idempotency_key unique, causation_type, causation_id, actor_type, actor_id, reverses_journal_id null, created_at |
| `ledger_entries` | id, journal_id, account_id, unit, side (`debit`\|`credit`), amount_positive BIGINT |
| `ledger_account_balances` | account_id PK, balance BIGINT, CHECK (balance >= 0 OR account allows negative) — updated in same tx as entries |

**DB enforcement:**

- Triggers: reject `UPDATE`/`DELETE` on journals and entries for all roles.
- Deferred constraint trigger: each journal balances **per unit** at commit.
- App role: `INSERT, SELECT` only on journals/entries; `SELECT, UPDATE` on balances; full CRUD elsewhere as needed.
- Company chart of accounts seeded (customer-funds bank, vault gold/coin, trading positions, fee revenue, trading result, suspense, rounding, …).

### 2.3 Pricing tables

| Table | Notes |
|---|---|
| `price_sources` | code (`PRIMARY`, `BACKUP`, `MANUAL`), adapter_key, enabled, priority |
| `price_ticks` | id, instrument_code, source_code, mid_toman BIGINT, observed_at, ingested_at |
| `published_prices` | id, instrument_code, mid_toman, buy_spread_ppm, sell_spread_ppm, fee_ppm, customer_buy_toman, customer_sell_toman, source_code, published_at, expires_at null |
| `manual_prices` | id, instrument_code, mid_toman, approved_by, effective_until, approval_request_id |

### 2.4 Seed settings (brief §17 + AdminPricing samples)

Commission 0.5% (5000 ppm), price steps, quote validity 30s, staleness 60s, spike 1.5%/min, staff lockout 5, idle logout 30 min, single-approver cap 300M Toman, desk window 120s (unused until Phase 3).

---

## 3. State machines

### 3.1 `ApprovalRequest`

| From | Event | To | Guards |
|---|---|---|---|
| — | submit | `PENDING` | maker authenticated; type allowed; payload schema valid |
| `PENDING` | approve | `APPROVED` | checker ≠ maker; checker has `second_approval_money_price`; executes stored command in same tx |
| `PENDING` | reject | `REJECTED` | checker ≠ maker; notifies maker via outbox |

Illegal transitions throw and are unit-tested. Every transition → audit event.

**Command types (Phase 1):** `UPDATE_SPREAD_FEE`, `SET_MANUAL_PRICE`, `CREATE_STAFF`, `CHANGE_STAFF_ROLE`, `UPDATE_SETTING_MONEY`, `REVERSE_JOURNAL` (framework + reverse journal execution; deposit/withdrawal commands registered as types but handlers land in Phase 2).

### 3.2 `ManualPrice`

`PENDING_APPROVAL → ACTIVE → EXPIRED` (job) | `CANCELLED`. While `ACTIVE`, pricing prefers manual mid over feeds until `effective_until`.

### 3.3 Session / OTP (procedural, not full SM tables)

- Customer OTP: create → verify (consume) | expire | lockout by attempts.
- Staff: password+TOTP → session; lock after 5 failures; idle expiry from settings.

### 3.4 Ledger (not a SM)

Operations: `postJournal`, `transferHold` (available ↔ reserved_*), `releaseHold`, `reverseJournal` (via approval). Account kinds for customer IRR/gold/coin created on customer provision.

---

## 4. API contract (`packages/contracts`)

Namespaces:

- **Customer** (`/v1/...`, cookie `sg_customer_session`):  
  `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/logout`, `GET /me` (minimal).
- **Staff** (`/v1/staff/...`, cookie `sg_staff_session`, separate CORS origin):  
  `POST /auth/login` (username, password, totp), `POST /auth/logout`, `GET /me`,  
  Staff CRUD (create/role change → approval),  
  `GET /audit` (filter/paginate/export),  
  `GET|POST /approvals`, `POST /approvals/:id/approve|reject`,  
  `GET /pricing`, `POST /pricing/preview`, `POST /pricing/submit` (→ approval), `POST /pricing/manual`,  
  `GET /settings` (effective),  
  `GET /instruments`, `GET /prices/published`.

Cross-cutting:

- Mutating routes require `Idempotency-Key` (UUIDv7) + custom header `X-Requested-With` / origin check.
- Errors: `packages/contracts` codes + Persian messages in `packages/i18n`.
- OpenAPI 3.1 generated; typed client for admin (and stub for customer).

---

## 5. Screens and states (admin)

Built from designs; add loading / empty / error / offline even where artboards omit them.

| Screen | Route | States to implement |
|---|---|---|
| AdminLogin | `/login` | form; invalid credentials; locked (5 fails); success → dashboard shell |
| AdminStaff | `/staff` | list; 2FA on/off badge; add staff → pending approval toast; edit role → approval; security switches (m2fa, ipal, idle, lockout) as settings |
| AdminAudit | `/audit` | filters (actor, module, day); paginated rows; export; empty |
| AdminApprovals | `/approvals` | pending cards `open` / `ok` / `rej`; self-approve blocked (server + UI disable); recent decisions |
| AdminPricing | `/pricing` | gold + coin cards; live mid from published; spread/fee inputs → preview; submit for second approval; sources table; history; halt link stub to `/market` (Phase 3) |

Customer Login/OTP **UI** deferred to Phase 2; APIs exist and are integration-tested with FakeSms.

Header price strip + Approvals badge wired to published prices / pending count (polling in Phase 1; SSE later).

---

## 6. Pricing behaviour

- `customerBuyPrice = roundToStep(mid × (1 + buySpreadPpm/1e6))`, sell with minus; fee separate (ppm).
- Integer-only math in `@sharghi/money` (extend package).
- Feeds: `FakePriceFeed` (dev/test), `HttpPriceFeed` real-shaped adapter (deterministic fixture HTTP in tests; config URL in staging), `ManualPrice` override via approvals.
- Staleness / spike from settings; on stale → stop publishing new quotes flag `pricing_halted` (customer buttons later).
- Every tick + published row stored for audit/charts.

---

## 7. Test list

### Exit tests (brief §19 / §7) — must pass

1. **Invariant 1:** sum of entries per unit = 0 after concurrent random journals.
2. **Invariant 2:** no customer account balance < 0.
3. **Invariant 3:** `account_balances` equals sum(entries) always.
4. **Invariant 4:** replay same idempotency key → no new journal.
5. **Invariant 5 (Phase 1 subset):** concurrent hold → complete vs hold → release leave exactly one terminal money outcome (no double release / double complete).
6. **Invariant 6 (Phase 1 subset):** with seeded vault + liabilities, coverage check rejects journal that would push coverage &lt; 100%.
7. **Golden test:** sell 8.000 g @ 24,593,000 Toman/g; commission 0.5%; journal lines match brief §7 exactly; each unit balances.
8. **Maker-checker:** maker cannot approve own `ApprovalRequest` (service + DB constraint).

### Additional Phase 1 tests

- Approval SM: all legal/illegal transitions.
- Staff login: success, bad password, bad TOTP, lockout at 5, IP allow-list deny, audit on success/fail.
- Customer OTP: send (fake SMS), verify, expire, attempt limit; session cookie flags.
- Settings: effective_from selection; money/price setting change creates approval not direct write.
- Pricing: preview math; submit creates approval; approve publishes; manual price expiry job; failover primary→backup on adapter failure (injected).
- Audit: hash chain verifies; UPDATE/DELETE on audit table rejected.
- Ledger triggers: UPDATE/DELETE journal/entry fail; unbalanced journal fails at commit.
- Permission deny-by-default on staff endpoints (matrix seed).
- Contract/OpenAPI match for new routes.
- Migration forward-only check in CI.
- Admin Playwright smoke + visual snapshots for the five screens (loading/error where applicable).
- Testcontainers Postgres for all integration/property tests; CI service container.

---

## 8. Vertical build order (after approval)

1. DB roles + migration runner + platform skeleton tables (settings, idempotency, outbox).
2. Audit module (hash chain) + tests.
3. Identity-access: staff + customer sessions, OTP, TOTP, permissions seed.
4. Approvals module + maker≠checker constraint + staff create/role via approval.
5. Ledger schema + triggers + `postJournal` / holds + property tests + golden test.
6. Instruments + settings seed (§17).
7. Pricing domain + feeds + publish via approval + worker poller/jobs.
8. Outbox dispatcher in worker + pg-boss schedules (manual price expiry, balance reconcile job stub).
9. Admin screens one-by-one (Login → Staff → Approvals → Pricing → Audit), contracts/client, full check suite after each.
10. Threat-model stubs `docs/threat-model/{identity,ledger,approvals,pricing}.md`; update OPEN_QUESTIONS; ADR for migration runner / session cookies.

After **each** slice: `pnpm typecheck && pnpm lint && pnpm test` (and integration job when DB tests exist).

---

## 9. Open questions

### Must confirm before Phase 1 exit

| ID | Question | Interim default if unanswered |
|---|---|---|
| P1-1 | Confirm staff permission matrix (brief §13 / AdminStaff) | Seed design matrix as-is; document mismatches (Finance submitting fees, Support on deposits) as design bugs not code |
| P1-2 | Who may **read** audit log? | All roles with `view_dashboard_reports` |
| P1-3 | Price rounding mode for `mid × (1±spread)` — nearest (design `Math.round`) vs banker's? | Round half away from zero to step via `@sharghi/money` |
| P1-4 | Real-shaped primary feed: which HTTP JSON shape to emulate? | Internal fixture schema `{ instrument, midToman, observedAt }` until provider chosen (OPEN Q7/Q8) |

### Carried from brief / Phase 0 (non-blocking with defaults)

- Commission 0.5%; fee display round up to whole Toman; 750 mg floor; KYC tiers from admin settings; staleness 60s / spike 1.5%/min / quote 30s from AdminPricing samples as settings seeds.
- FIDO2/passkeys: TOTP only in Phase 1; WebAuthn port stubbed.
- Customer Login/OTP **screens**: Phase 2 (APIs in Phase 1).

### Design inconsistencies logged (not invented away)

- Bahram 2FA off vs “login impossible without 2FA”.
- Approvals samples vs permission matrix (Kaveh fee change; Parisa deposit).
- Audit deposit 77208 amount 90M vs Approvals 350M — sample data only.

---

## 10. Explicit non-goals this phase

- No OMS/desk/order expiry sweeper (beyond ledger hold helpers).
- No deposit/withdrawal/KYC review UI or flows.
- No SSE fan-out (polling OK).
- No edits under `design/`.
- No trusting client money fields.
