# Phase 5 plan — Treasury, finance and control

Status: **approved** (2026-12-02); building slice by slice on `feat/phase5`. Decisions P5-0…P5-16 are locked in `docs/OPEN_QUESTIONS.md`.

Progress: **slice 1 merged** (PR #3, CI green with the database suites) (migration 016, `control/treasury`, payout guard, new free liquidity); its database tests run in CI only. Changed during build: (a) free liquidity needs no port: it is computed from ledger balances by `LedgerService.cashPosition()` and the pure `money-core/ledger/domain/cash-position.ts`, which the OMS already depends on; (b) a transfer's REQUESTED state is the PENDING `TREASURY_TRANSFER` approval, so the `treasury_transfers` row starts at APPROVED and a rejected request leaves no row.

**Slice 5 is split:**
- **5a:** migration 023 (`hedge_trades.reference_mid_toman`, set from the latest published mid when a hedge opens) and the finance read model `GET /v1/staff/finance?from&to`. It reports spread, commission, counterparty improvement and counterparty fees, expenses by category plus bank charges, net before tax, the gold equivalent at the period-end mid, gold acquired, and company-owned gold at both ends. It also adds the latest journals `GET /v1/staff/ledger/journals`. P5-28 records the details.
- **5b:** the WAC replay (P5-12).
- **5c:** AdminFinance, the profit-to-gold card (disabled, P5-13), treasury policies, and the accountant export.

Reports move to migration 024.

**Slice 6 is split:** **6a** the report analytics and AdminReports (`/reports`) without the ready-reports card; **6b** migration 024 `report_runs`, report files and on-demand export, the scheduled report jobs in the worker, and the ready-reports card. Open for 6b: the object-storage adapter is an in-memory fake per process, so a file the worker writes cannot be downloaded through the API in development; 6b needs a shared adapter (local disk in development) or another store.

**Slice 7 is split:** **7a** the complete dashboard; **7b** the simulated-month exit test, the threat models and locking the P5 decisions.

**Slice 7b built** (no migration): the Phase 5 exit. `control/control.exit.test.ts` simulates 26 business days (April 2024 dates) from a seeded generator through the real API: deposits through the deposit import, withdrawals with payout batches, gold and coin orders (the desk approves what it must see), BUY hedges paid in advance with the gold arriving the same or the next day, expenses, a capital injection, a daily sweep or top-up to a zero gap, a daily vault count and counterparty statements from each counterparty's own book. A fake bank books every company movement and sends one statement per account and day. Every other day the run must find nothing; each day closes through second approval with the ledger sound. Changed from §7.8: (a) the count difference is **waived** by the general manager, not corrected, because how pieces are corrected is still open (P5-18); a waive also clears the close, as the owner chose (P5-34, which amends P5-6); (b) a vault count carries the real date it was taken (immutable), so the simulated dates are marked `HOLIDAY` to keep the missing-count rule out; counts still run daily and their differences still block. Threat models: `docs/threat-model/{treasury,reconciliation}.md`. P5-17…P5-34 are locked as built; P5-18 and P5-27 stay open.

**Slice 7a built** (no migration): the dashboard read model moves to `control/dashboard` (route unchanged, `GET /v1/staff/dashboard`) and gains queue totals and ages, company-owned gold and coins, the open position against its band, today at a glance (orders, grams, coins, value, spread and commission, auto-approval, rejected and expired, average desk decision time), the gold price by hour with its source, and alerts read live from existing records. `FinanceService.income()` gives spread and commission counted as AdminFinance counts them. AdminDashboard follows the design: queues (delivery and support show 0 until Phase 6), six position figures, the volume chart (14, 30 or 90 days, shared with AdminReports), today's mid price, today at a glance, alerts with links, the latest orders and the day report export. Details in P5-33.

**Slice 6b built** (migration 024, `report_runs`): five report kinds built as CSV (daily trades, fees, inventory and coverage, deposits and withdrawals, staff activity), stored through the object-storage port and recorded with size and sha256. API: `POST /v1/staff/reports/:kind/export` (idempotent), `GET /v1/staff/reports/ready` (newest file per kind) and `GET /v1/staff/reports/runs/:id/download` (checked, audited). The worker's `reports` job runs at 23:30 Tehran. Changed during build: (a) a local-folder storage adapter (`OBJECT_STORAGE_DIR`) shared by the API and the worker, chosen by the owner; staging gets the folder through `bootstrap.sh` and `ReadWritePaths` in both units, so bootstrap must be run again before this release; (b) downloads go through the API instead of signed links, and the unused `signedGetUrl` left the storage port. Details in P5-32.

**Slice 6a built** (no migration): `GET /v1/staff/reports/{volume,rejections,top-customers,customer-growth}?from&to` (read-only, `view_dashboard_reports`, at most 400 days) in `control/accounting-reporting`, and AdminReports with the range select, the gold volume chart (daily, weekly, monthly), rejections by reason and side, top customers of the month and customer growth. Charts are plain CSS and SVG, no new dependency. What each figure counts is P5-31.

**Slice 5c built** (no migration): AdminFinance (`/finance`). It has the period switch (whole Jalali months), income and gold figures, income sources, the WAC card, the latest journals, the profit-to-gold card (disabled, P5-13), treasury policies, segregation and the accountant export. API: `GET/POST /v1/staff/treasury/policies` (a change becomes `UPDATE_SETTING_MONEY` approvals, P5-30) and `GET /v1/staff/finance/export?from&to` (CSV, audited). Changed during build: the profit-to-gold proposal endpoint is not built while it would always refuse; it comes with a tax rate.

**Slice 5b built** (no migration): the weighted average cost replay (P5-12, P5-29) in `GET /v1/staff/finance` as `wac`. Every journal before the period end that moves a company trading position, owners' metal or `trading_result` is replayed in journal order per unit (pure `control/accounting-reporting/domain/wac.ts`; rounding in `@sharghi/money`: `proRataRial`, `valueAtMidRial`, `averageCostToman`). It reports the position, basis, average cost, realised in the period and to date, and unrealised at the period-end mid. The replay runs on each request; snapshots come with reports if it gets slow.

**Slice 4d built**: AdminReconcile (`/reconciliation`).
- The screen has a day picker, the "n of 4 reconciled" header, close-day and re-run buttons, the four source cards (customer funds ↔ bank, gold and coins ↔ count, counterparties, with counterparty statement entry), the open cases with their actions (correcting journal, manual match, carry-forward, settle by transfer), past days with the checker, and bank statements per account with upload.
- API additions: the closer's name and live cases per source on each day; vault figures at the cutoff with the day's count; a subject (tracking number, journal type, counterparty) on each case; `GET cases/:id/match-candidates` for the manual-match picker.
- Fixed: a hedge cash leg settled without a tracking number can now be matched by hand (its movement lookup required an operating account).
- A statement period is whole Tehran business days (UTC+03:30, no daylight saving). Rial balances are typed in Toman.

**Slice 4c built** (migration 022): counterparty statements (P5-14, P5-26). Per-counterparty balances at the cutoff come from journals caused by that counterparty's hedge trades, and they are checked to add up to the company counterparty accounts. Finance enters stated balances per unit and day, in revisions. The nightly run opens `COUNTERPARTY_STATEMENT_MISSING` and `COUNTERPARTY_DIFF` cases. Differences may be carried forward, and they clear when a later day agrees. Also changed: a live case whose figure changes is replaced by a case with the new figure, so a stale amount never stays on a day. Finding P5-27: a settled assay discrepancy has no payment path yet.

**Slice 4b built** (migration 021, ADR 0011): manual match of a statement line to its movement; `CORRECTING_JOURNAL` for unmatched lines and bank balance differences (templates P5-25; the line is matched to the correction); segregation cases settled by a covering treasury transfer (P5-24); `CARRY_FORWARD_CASE` for bank timing items (P5-22: a carried case blocks only from its expected date, and later runs resolve it after its own day has closed); `CLOSE_BUSINESS_DAY` (P5-7; days close in order, P5-23; blockers re-checked at approval). Re-runs never reopen a case a person settled with the same figure. Changed during build: **counterparty statements (P5-14) move to slice 4c** (migration 022). Per-counterparty balances are not ledger accounts (company counterparty accounts are one per kind and unit), so they need their own design. **AdminReconcile becomes 4d**, and reports become migration 023.

**Slice 4a built** (migration 020, ADR 0010): business days with stored cutoff windows, balance snapshots at the cutoff (moved here from slice 5), the nightly `reconcile` job (00:30 Tehran, catches up earlier OPEN days) and on-demand runs, and cases for unmatched lines and journals, missing statements, the level-based bank proof, segregation and a missing vault count (P5-21). Slice 4 is split: **4a** reconciliation, **4b** resolutions (correcting journals, manual match, carry-forward, counterparty statements) and the close approval (migration 021), **4c** AdminReconcile. Reports become migration 022.

**Slice 3 merged** (PR #5) (migration 019, `control/reconciliation`: full statements of either company account with debits, opening and closing balance; line-by-line matching by bank tracking number (P5-20); tracking number on hedge cash legs, registered under P5-19). Changed during build: (a) **reconciliation cases move to slice 4**: slice 3 shows each unmatched line with its reason and each unmatched bank journal of the period on the statement; slice 4's nightly run turns them into `reconciliation_cases` for the business day, so cases are designed once, with the day; (b) statement lines are unique per account and tracking number (was per bank); (c) the hedge cash leg tracking number is optional so the existing admin action keeps working; (d) the statement closing balance is compared with the ledger in slice 4, which adds balance snapshots at the cutoff.

**Slice 2 merged** (PR #4) (migration 017, expenses and capital movements in `control/treasury`, one bank tracking number per company movement across transfers, expenses, capital and payouts, enforced by the database register of migration 018). Migration numbers from §2 shift by one from here: statements v2 = 019, reconciliation = 020, snapshots = 021, reports = 022. Changed during build: **correcting journals move to slice 4**. A `COUNT_DIFF` compares the count with the piece records, not the ledger, so a ledger-only correction would leave the pieces (and sell capacity) overstated; how pieces are corrected is an open question (P5-18). Slice 4 builds `CORRECTING_JOURNAL` together with the bank cases, whose templates are unambiguous.

**Prerequisites:** Phase 4 exit met; step 2 worker (PR #2) merged, because nightly reconciliation, snapshots and scheduled reports run as pg-boss jobs in the worker. Branch `feat/phase5` is cut from `feat/worker` and is rebased onto `master` once PR #2 merges.

## Scope (brief §12, §19 Phase 5)

Positions and policies, segregation of customer funds, finance, reports, nightly reconciliation and day close, and the complete dashboard. Admin screens: **AdminReconcile** (`/reconciliation`), **AdminFinance** (`/finance`), **AdminReports** (`/reports`), the complete **AdminDashboard** (`/dashboard`).

**Exit (brief §19):** a simulated month runs with zero unexplained differences.

---

## 0. The problem to settle first: customer funds vs the operating bank

Today two company Rial bank accounts exist in the ledger, and each kind of journal touches only one of them:

| Journal | Customer Rial liabilities | `customer_funds_bank` | `operating_bank` |
|---|---|---|---|
| Deposit approved | + amount | + amount | — |
| Withdrawal paid | − amount | − amount | — |
| Customer BUY completes | − total (value + fee) | — | — |
| Customer SELL completes | + net proceeds | — | — |
| Hedge cash leg (pay / receive) | — | — | − / + |

So the gap `customer_funds_bank − customer Rial liabilities` drifts with every trade: it equals the customer BUY totals minus the customer SELL proceeds. The ledger is still correct (every journal balances), but it does not match how the money really moves, and three things break:

1. **Withdrawals can fail.** `customer_funds_bank` cannot go negative. After a day of net customer selling, paying a withdrawal can hit the database check: the money is owed but sits in the operating account.
2. **Free liquidity is wrong.** SELL auto-approval uses `operating_bank` as free company cash (P3-31). It ignores that the operating account owes the customer-funds account the shortfall, or is owed the excess.
3. **The day can never close.** The brief requires daily proof that the customer-funds account equals customer Rial liabilities. With trades, the difference is never zero.

The money must really move between two bank accounts, so the ledger can only record a transfer that actually happened in the bank. An automatic "virtual" transfer per trade would make the ledger disagree with the bank statement.

**Proposed rule (P5-1):**

- The system always shows the **segregation gap** = `customer_funds_bank − customer Rial liabilities` (available + every reserved Rial account).
- **Treasury transfer** is a new record and journal between the two company bank accounts. It follows the saga rule: `REQUESTED → APPROVED → EXECUTED | CANCELLED`.
  - Maker (finance) requests it; a checker approves it (maker-checker, `TREASURY_TRANSFER` approval type).
  - Staff make the bank transfer, then record it with the bank tracking number; only then does the journal post.
  - Statement matching later confirms it on both bank statements.
- **Sweep out** (customer-funds → operating): allowed only up to the current excess. This is checked at request and at approval, inside the transaction that locks both bank balances. It can never take customer money.
- **Top up** (operating → customer-funds): always allowed, up to the operating balance.
- **Recording an executed transfer is never refused.** It reflects what the bank already did. If customers sold in between and the sweep now leaves a shortfall, a `SEGREGATION_SHORTFALL` reconciliation item opens and the dashboard turns red until a top-up is recorded.
- **Day close** requires a shortfall of zero. On excess, see P5-3.
- **Database guard:** a trigger allows journals that touch `customer_funds_bank` only for these types: `DEPOSIT`, `WITHDRAWAL_PAID`, `TREASURY_TRANSFER`, reversals of those, and approved `CORRECTING_JOURNAL` lines tied to a bank reconciliation item. This enforces "company purchases and expenses are blocked from the customer-funds account" (brief §10) in the database, not only in code.
- **Withdrawal payout guard:** if paying would leave `customer_funds_bank` negative, staff get a clear error `SEGREGATION_TOPUP_REQUIRED` with the shortfall, instead of a raw database failure. The withdrawal stays `READY`. *This changes Phase 2 money code; flagged for your review.*
- **Free liquidity (replaces P3-31):** `operating_bank + min(0, segregation gap) − open hedge cash payables`. The SELL gate becomes `free liquidity − order net ≥ treasury.floors.freeLiquidityToman`. *This changes the Phase 3 OMS gate.*

---

## Locked defaults proposed for approval (→ `OPEN_QUESTIONS.md`)

| ID | Topic | Proposed default |
|---|---|---|
| P5-1 | Customer-funds ↔ operating transfers | As in §0: real transfers only, maker-checker, sweep ≤ excess, top-up any time, shortfall blocks day close, DB guard on `customer_funds_bank`. |
| P5-2 | Which real bank accounts exist? | Every row in `company_receiving_accounts` (the accounts customers pay into) is a customer-funds account. Operating accounts are registered separately. A new column `ledger_kind ∈ {customer_funds_bank, operating_bank}` maps each real account to its ledger account, so a statement import knows which ledger account it checks. One ledger account may cover several real accounts of the same kind. |
| P5-3 | Excess left in the customer-funds account at close | Allowed up to `treasury.segregation_max_excess_toman`. The seed is **0**, which makes equality strict as the brief states. A shortfall always blocks the close. |
| P5-4 | Business day | Asia/Tehran calendar date. A day is closed **by cutoff timestamp**: the close covers everything committed before the cutoff, and the cutoff is Tehran midnight in production. Ledger rows are never backdated. Balances at each cutoff are snapshotted into `ledger_daily_balances` (derived and insert-only). See ADR 0010. |
| P5-5 | Nightly reconciliation time | 00:30 Asia/Tehran for the day just ended (`jobs.reconcile_cron`), after the design's 21:00 count and 23:10 statement upload. It can also be re-run on demand. |
| P5-6 | What blocks a day close | Every OPEN item from these sources blocks it: bank, segregation, vault / coin count, counterparty, and ledger verification (W-1). **Timing items** (a Paya transfer that will appear in the next cycle, as in the design) may be carried forward with an expected date and a note, through second approval. They are not resolved, and they reopen as blocking if that date passes. Every other item is resolved only by a correcting journal (brief §12) or a matching statement line. The existing general-manager *waive* for `COUNT_DIFF` and ledger findings stays for auto-approval only; a waived item still blocks the close until it is resolved. *Amended 2026-12-05 (P5-34): a waive also clears the close.* |
| P5-7 | Who closes the day | `CLOSE_BUSINESS_DAY` approval. Finance submits (`second_approval_money_price`) and a different checker approves. The design's "تأییدکننده" column shows the checker. |
| P5-8 | Correcting journals | New approval type `CORRECTING_JOURNAL`. It always references one reconciliation item. Its lines are built from a **template per item kind**, not typed freely: a count difference moves `vault_*` against `trading_position_*`; a bank difference moves the bank account against `suspense` or `expenses`; an assay difference keeps the Phase 4 `HEDGE_DISCREPANCY_SETTLE`. The server checks the balance per unit. A customer balance is never touched by this type (see P5-9). |
| P5-9 | Correcting a customer balance | Out of scope for Phase 5 unless you need it. If needed: a separate `ADJUST_CUSTOMER_BALANCE` approval with a fixed reason list and a customer notification. |
| P5-10 | Expenses and capital | Expense = Dr `expenses` / Cr `operating_bank`, with a category (salary, rent, insurance, SMS, other — from the design) and the bank tracking number. Every expense needs second approval, because volume is low. Capital injection or withdrawal = Dr/Cr `operating_bank` ↔ `capital` through second approval. Neither can touch `customer_funds_bank` (DB guard). |
| P5-11 | Finance figures | **Spread income** per completed order = `|customer price − reference mid| × quantity`. Orders already store the locked price and the mid. **Commission** = `fee_revenue`. **Counterparty price improvement** = `(reference mid − hedge price) × quantity` for a hedge BUY, mirrored for a SELL. This needs a new `reference_mid` column on hedge trades, set from the latest mid at creation. **Expenses** = `expenses` account. **Net result before tax** = spread + commission + improvement − expenses. **Gold-equivalent result** = net ÷ the period-end mid, labelled "measurement only" as designed. **Gold actually acquired** = company-purpose hedge BUY gold legs delivered in the period. |
| P5-12 | Weighted average cost and realised result | WAC of company-owned gold and coins is computed as a **read model**: a deterministic replay, in journal order, of company acquisitions and disposals. Nothing is posted to `trading_result` until your accountant confirms the method. |
| P5-13 | Tax reserve and VAT (brief Q5, still open) | Not computed. The figures stop at "net result before tax", and the design's `[نرخ مالیات]` stays a visible "awaiting rate" state. Because the profit-to-gold rule is "50% after tax reserve", the **profit-to-gold proposal is disabled until a tax rate is set** (no invented rate). |
| P5-14 | Counterparty statements | No file format is known. Finance enters each counterparty's stated balance per unit (cash IRR, gold mg, coins) for the day. Differences against `counterparty_*_receivable/payable` open items, as in the design row "۶۵٫۰۰۰ گرم طلب ↔ ۶۴٫۸۸۰ گرم". |
| P5-15 | Report export format | CSV in UTF-8 with BOM (opens correctly in Excel, Persian included), no new dependency. Real `.xlsx` needs a spreadsheet library: ask before adding one. Scheduled reports (design): daily trades 23:30, fees/VAT monthly (fee part only, P5-13), inventory and coverage after the count, deposits and withdrawals daily, staff activity. They are stored through the object-storage port and listed for download. |
| P5-16 | A day left unclosed | Nothing automatic stops trading. The dashboard shows an alert from the first unclosed day after tomorrow 12:00. Stopping trading stays a human decision (kill switch). |

You can override any row before implementation.

---

## 1. Modules

Layer 6 (control) gets the new modules, each with `domain/ application/ infra/ http/`:

| Module | Owns |
|---|---|
| `control/treasury` | treasury transfers, segregation gap, free-liquidity read, expenses, capital, policy editing (settings via approvals), profit-to-gold proposal |
| `control/reconciliation` | business days, bank statements v2 and matching, counterparty statement entries, the unified item view, correcting journals, day close |
| `control/accounting-reporting` | daily balance snapshots, finance read model and WAC, reports and exports, scheduled report jobs |
| `control/dashboard` | the complete dashboard read model (moved from the Phase 3 `trading` dashboard service; the route is unchanged) |

Lower layers expose read ports; nothing in control writes another module's tables:

- `customer-access/payments`: the withdrawal payout guard and statement-line lookups by tracking number.
- `trading/oms`: the free-liquidity port, through dependency inversion like `COMPANY_RISK_PORT`.
- `company/*`: exposure and positions.
- `money-core/ledger`: findings.

`reconciliation_items` (inventory) and `ledger_check_findings` (ledger) stay where they are. Reconciliation adds its own `reconciliation_cases` for bank, segregation and counterparty differences, and shows all three sources in one list.

---

## 2. Data model (forward-only migrations 016–021)

| Migration | Tables / changes |
|---|---|
| 016 treasury | `company_receiving_accounts.ledger_kind` (default `customer_funds_bank`); `company_operating_accounts` (same shape); `treasury_transfers` (direction, amount, state, maker / checker / executor, bank tracking numbers out / in, journal id, version); seeded `expenses` IRR account; `customer_funds_bank` journal-type guard trigger; setting `treasury.segregation_max_excess_toman` = 0. |
| 017 expenses | `expenses` (category, amount, paid_at, bank tracking, journal id, approval id); `capital_movements`. |
| 018 statements v2 | `bank_statements` (one per import: real account, period from / to, opening and closing balance, sha256 of the file); `bank_statement_rows` gains `direction` (`CREDIT` default for existing rows \| `DEBIT`), `statement_id` and `matched_kind / matched_id`. Rows stay immutable apart from the single match columns, set once. |
| 019 reconciliation | `business_days` (date, cutoff_from, cutoff_to, state `OPEN → RECONCILED → CLOSE_REQUESTED → CLOSED`, closed_by, approval id); `reconciliation_runs`; `reconciliation_cases` (kind `BANK_UNMATCHED_LINE`, `BANK_UNMATCHED_JOURNAL`, `BANK_BALANCE_DIFF`, `SEGREGATION_SHORTFALL`, `SEGREGATION_EXCESS`, `COUNTERPARTY_DIFF`; state `OPEN`, `CARRIED_FORWARD`, `RESOLVED`; signed amount and unit; immutable figures by trigger; at most one OPEN per problem); `counterparty_statement_entries`. |
| 020 snapshots | `ledger_daily_balances` (day, account, balance; insert-only); `hedge_trades.reference_mid_toman` (nullable for old rows). |
| 021 reports | `report_runs` (kind, period, requested_by or schedule, file object key, sha256, row count). |

All money columns are `bigint`. Every new table gets least-privilege grants, guard triggers where rows are immutable, and no truncate.

---

## 3. State machines (in code, every transition audited and tested legal / illegal)

- **Treasury transfer:** `REQUESTED → APPROVED → EXECUTED`; `REQUESTED | APPROVED → CANCELLED`. `EXECUTED` posts the journal; the tracking number must be unique per bank.
- **Business day:** `OPEN → RECONCILED` (the run found nothing that blocks) or stays `OPEN` with items; `RECONCILED → CLOSE_REQUESTED` (maker) `→ CLOSED` (checker). A new item for that day moves `RECONCILED | CLOSE_REQUESTED` back to `OPEN`. `CLOSED` is final, and later corrections belong to the day they are posted.
- **Reconciliation case:** `OPEN → RESOLVED` (a matched line or an approved correcting journal); `OPEN → CARRIED_FORWARD` (timing item, approved) `→ RESOLVED | OPEN` (past its expected date).

---

## 4. Nightly reconciliation (worker job `reconcile`, P5-5)

For the business day `D` with cutoff `C`:

1. **Snapshot:** for every account, the balance as of `C` (sum of entries created before `C`) goes to `ledger_daily_balances`. It must equal the live balance minus the entries after `C`, which is a self-check.
2. **Ledger:** reuse the W slice 3 verification (invariants 1, 3 and 6).
3. **Banks:** for each real account with a statement covering `D`:
   - the closing balance must equal the ledger snapshot of its ledger account (summed per ledger kind);
   - every statement line must match exactly one journal, and every bank journal must match one line.

   Match keys: deposit (existing), withdrawal (`paid_tracking_number`), hedge cash leg (needs a tracking number on the leg, added in slice 3), treasury transfer, expense. What is left opens cases.
4. **Segregation:** the gap at `C` gives `SEGREGATION_SHORTFALL` if it is below zero, or `SEGREGATION_EXCESS` if it is above the allowed excess.
5. **Vault and coins:** the latest completed count of `D` against the snapshot. Existing `COUNT_DIFF` items are reused; if no count happened on a business day, that is a blocking case.
6. **Counterparties:** the entered statements against receivable / payable snapshots.
7. Result: the day becomes `RECONCILED` or stays `OPEN`, with an audit event and an error log if anything opened. The run can be repeated and never duplicates cases.

---

## 5. API (staff; idempotency keys on every POST)

- **Treasury**:
  - `GET /v1/staff/treasury/segregation` — the gap and both banks;
  - `POST /v1/staff/treasury/transfers` (submits the approval), then `POST …/:id/execute` (records the tracking numbers) or `…/:id/cancel`;
  - `GET/POST /v1/staff/expenses`;
  - `POST /v1/staff/capital-movements`.
- **Reconciliation**:
  - `GET /v1/staff/reconciliation/days?from&to` and `GET …/days/:date` — sources, cases, history;
  - `POST …/days/:date/run`, `POST …/days/:date/close` (submits the approval);
  - `POST /v1/staff/bank-statements` (import v2) and `GET` the latest per account;
  - `POST …/cases/:id/match` — manual match of a line to a journal, which still needs the amounts to agree;
  - `POST …/cases/:id/carry-forward` and `POST …/cases/:id/correct` (both submit approvals);
  - `POST /v1/staff/counterparty-statements`.
- **Finance**:
  - `GET /v1/staff/finance?period=` — income, expenses, gold figures, WAC;
  - `GET /v1/staff/ledger/journals?…` — latest journals, paginated;
  - `POST /v1/staff/finance/profit-to-gold/proposal` — creates a hedge proposal with the new purpose code `PROFIT_TO_GOLD` (disabled per P5-13).
- **Reports**:
  - `GET /v1/staff/reports/{volume,rejections,top-customers,customer-growth}?range=`;
  - `POST /v1/staff/reports/:kind/export`, `GET /v1/staff/reports/runs`, `GET …/runs/:id/download` (signed URL).
- **Dashboard**: `GET /v1/staff/dashboard` (extended).
- **Permissions** (brief §13): read uses `view_dashboard_reports`. Transfers, expenses, statements and close use `second_approval_money_price` (finance or GM) as makers, with a different checker. Correcting journals and carry-forward use the same.

New approval types: `TREASURY_TRANSFER`, `RECORD_EXPENSE`, `CAPITAL_MOVEMENT`, `CORRECTING_JOURNAL`, `CARRY_FORWARD_CASE`, `CLOSE_BUSINESS_DAY`.

---

## 6. Screens

| Screen | States |
|---|---|
| AdminReconcile | Day picker (yesterday and earlier); the "3 of 4 reconciled" header; source cards (customer funds ↔ bank, ledger gold ↔ count, ledger coins ↔ count, counterparties) each matched or showing its difference; open cases table with source, amount and action (correcting journal, manual match, carry forward); past days with checker; statement panel (last upload, rows matched / unmatched, upload); the close-day button with its "second approval" label; loading, empty, error. |
| AdminFinance | Period switch; income KPIs; tax as "awaiting rate" (P5-13); gold-equivalent and gold acquired; income sources; latest journals; profit-to-gold card (disabled state); treasury policies (edit via approval); segregation card ("buying company gold from the customer-funds account is blocked"); accountant export. |
| AdminReports | Volume chart (daily / weekly / monthly); rejections by reason × direction; top customers; customer growth; ready reports with their schedule and downloads. |
| AdminDashboard | The full design: action queues (delivery and support show 0 until Phase 6), position KPIs incl. free liquidity (new definition) and open exposure, volume and mid-price charts, today at a glance (count, value, income, auto-approval %, rejected / expired, average desk decision time), alerts list, day-report export. |

Charts follow the existing UI kit and tokens; no new chart dependency unless you approve one.

---

## 7. Tests (real PostgreSQL; failing test first for each money rule)

1. **Segregation:**
   - a sweep above the excess is refused, at request and again at approval;
   - concurrent sweep and customer SELL never leave a negative balance;
   - an executed transfer posts once (idempotent);
   - the DB guard rejects an expense journal against `customer_funds_bank`, even as a direct insert.
2. **Withdrawal guard:** a payout larger than `customer_funds_bank` returns `SEGREGATION_TOPUP_REQUIRED` and leaves the withdrawal `READY`; it succeeds after a top-up. The Phase 2 exit suite stays green.
3. **Free liquidity:** a SELL that fits `operating_bank` but not after the shortfall goes to the desk.
4. **Snapshot:** the balance at the cutoff equals the replayed entries, with entries both before and after the cutoff.
5. **Matching:** every bank journal type matches its statement line; duplicates, wrong amounts and missing lines open the right case kind. Re-running creates nothing new.
6. **Day close:**
   - blocked while any case is OPEN;
   - closes after a correcting journal is approved, where maker ≠ checker;
   - a carried-forward item past its date blocks again;
   - a new item reopens a `RECONCILED` day.
7. **Finance:** the golden order 48217 gives the expected commission, and spread against the stored mid; WAC replay on a fixed fixture; improvement sign for BUY and SELL hedges.
8. **Exit — simulated month:** 26 business days driven by a deterministic generator (seeded random). It runs deposits, withdrawals, buys and sells through the real services, plus hedges with both legs, transfers, expenses, counts and counterparty statements. A **fake bank** records every real money movement and produces the statements; day cutoffs are captured timestamps (P5-4).

   Injected faults:
   - a missing statement line, which becomes a carried-forward timing item and clears the next day;
   - a 0.120 g assay difference, cleared by `HEDGE_DISCREPANCY_SETTLE`;
   - a count difference, cleared by a correcting journal;
   - a shortfall after heavy selling, cleared by a top-up.

   Pass condition: every day ends `CLOSED`, ledger invariants hold at every cutoff, and zero cases are left.
9. Contract / OpenAPI, admin page tests for each screen's key states, boundaries lint, Phase 1–4 suites unchanged.

---

## 8. Build order (vertical slices; full suite after each, DB tests in CI)

1. **Segregation and treasury transfers:** migration 016, transfer saga + approval, DB guard, withdrawal payout guard, free-liquidity port in OMS, segregation API and card. Fixes the live defect first.
2. **Expenses and capital:** migration 017, `RECORD_EXPENSE` and `CAPITAL_MOVEMENT` approvals. (Correcting journals moved to slice 4, see P5-18.)
3. **Bank statements v2 and matching:** migration 019, import for both accounts with debits, a tracking number on hedge cash legs, matching engine with unmatched reasons. (Cases moved to slice 4.)
4. **Business day, nightly reconciliation, day close:**
   - migrations 019–020, snapshots, the worker job, counterparty statement entry;
   - carry-forward and the close approval;
   - AdminReconcile; ADR 0010 (cutoff-based day close).
5. **Finance:** read model, `reference_mid` on hedges, WAC replay, profit-to-gold proposal (disabled), policies, AdminFinance.
6. **Reports:** migration 021, read endpoints, CSV export, scheduled report jobs, AdminReports.
7. **Complete dashboard and exit:** dashboard module, charts and alerts, the simulated-month test, threat models `docs/threat-model/{treasury,reconciliation}.md`, lock P5-* in OPEN_QUESTIONS.

---

## Explicit non-goals

- Tax reserve, VAT, e-invoicing calculations (brief Q5 still open); no `trading_result` postings (P5-12).
- Real bank APIs, real counterparty statement files, `.xlsx` (P5-15).
- Physical delivery, support and broadcast (Phase 6); their dashboard queues show 0.
- Customer PWA changes (none in Phase 5).
- Customer balance adjustments (P5-9) unless requested.

## Also carried (small, existing debt)

- Checked 2026-12-02: `withdrawal.returned` / `withdrawal.cancelled` are already enqueued when a withdrawal's hold is released; the earlier "never enqueued" note was wrong and is corrected in P2-16.
