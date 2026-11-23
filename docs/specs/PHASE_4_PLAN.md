# Phase 4 plan — Company side

Status: **implemented** — slices 1–6 done. Exit: inventory count fixture (`inventory.http.test.ts`) + exposure breach stops auto-approval (`company.exit.test.ts`). Threat models: `docs/threat-model/{inventory,hedging,counterparties}.md`. Assumptions P4-13…P4-40 in `docs/OPEN_QUESTIONS.md`.

**Prerequisite:** Phase 3 exit criteria met (trading exit suite + balances correct under races). Repo has OMS, desk, quotes, pricing, ledger vault balances as **minimal** sell capacity (no pieces).

## Scope (brief §19 Phase 4)

Piece-level inventory (own safe), dual-control safe access, daily vault/coin count, counterparties, hedge trades with cash/gold settlement legs, allocations to customer orders, exposure vs target/band, risk limits that stop auto-approval and turn the desk header red. Admin screens: **Treasury**, **Hedging**, **Counterparties**. Wire exposure/capacity into existing desk + dashboard (already read Phase 3 proxies).

**Exit (brief §19):**

1. Inventory reconciles to a **daily-count fixture** (piece sum ≡ count result; ledger vault ↔ count within policy).
2. A **breached exposure/risk limit** stops auto-approval (and surfaces on desk/dashboard).

**Out of scope**

- Nightly bank/counterparty statement reconcile + day close UI (`AdminReconcile`) — Phase 5 (consumes P4 count + CP open items).
- Full finance / WAC P&L / complete dashboard charts — Phase 5.
- Customer physical delivery end-to-end (slot, OTP hand-over, receipt) — Phase 6; P4 may set `RESERVED_DELIVERY` / bar matrix read-only stubs when a future delivery id exists.
- Real market/SMS providers; real counterparty APIs.

```mermaid
flowchart TB
  treasury[inventory + safe + count]
  cps[counterparties]
  hedge[hedge trades]
  legs[cash leg + gold leg]
  alloc[allocations]
  exposure[exposure + limits]
  oms[OMS auto-approval]
  ledger[ledger]
  treasury --> exposure
  treasury --> ledger
  cps --> hedge
  hedge --> legs
  hedge --> alloc
  alloc --> oms
  legs --> ledger
  exposure --> oms
```

Modules (layer 4/5 company): `apps/api/src/modules/company/{inventory,counterparties,hedging,exposure}/`. Reuse ledger, approvals, settings, OMS auto-approval hooks, desk/dashboard.

---

## Locked defaults proposed for approval (→ `OPEN_QUESTIONS.md` when coding)

| ID | Topic | Proposed default |
|---|---|---|
| P4-1 | Vault truth for sell capacity / coverage | **Assayed pieces** in `FREE` + `RESERVED_*` (and coin batches) define physical T; intake/outbound posts matching ledger `vault_*` journals so ledger ↔ pieces stay aligned. Sell capacity = piece-backed T − L − open-order/delivery reserves (same formula as brief; replace Phase 3 vault-balance-only source). |
| P4-2 | Assay rounding (brief Q10) | Keep `floor(weightMg × purityPpt / 750)` in `@sharghi/money` (`to750EquivalentMg`). Design sample that looks “nearest” is display-only noise. |
| P4-3 | Who may open safe / start count | Permission `open_the_safe` (Treasury role + GM). Second confirmer: any other active staff with `open_the_safe` **or** `second_approval_money_price` (Finance) — dual named, maker ≠ confirmer. |
| P4-4 | Count discrepancy | Opens a `reconciliation_items` row (`COUNT_DIFF`); does **not** auto-adjust ledger. Night close (P5) clears via correcting journal + second approval. Auto-approval: optional soft warn; hard stop only if coverage would go &lt; 100% after count (safest: flag `COUNT_OPEN_DIFF` stops auto-approve until cleared or waived by GM). |
| P4-5 | Hedge without allocation | Allowed with `purpose_code` ∈ fixed list: `BAND_REBALANCE`, `B2B_FILL`, `COIN_REBALANCE`, `OTHER`. |
| P4-6 | Back-to-back threshold | Setting already `hedging.policy.backToBackAboveMg = 50000`; proposal UI forces B2B split suggestion above threshold; manager may still net-trade with audit reason. |
| P4-7 | Limit breach effect | Any breached hedge limit (long/short g, IRR, max open hours) **or** open exposure outside target±band → `exposure.breached = true` → OMS auto-approval always false; desk/dashboard header red. Existing in-desk orders continue. |
| P4-8 | Suspend counterparty / credit change | Via approvals module (`SUSPEND_COUNTERPARTY`, `UPDATE_COUNTERPARTY_CREDIT`); maker ≠ checker; `trade_with_counterparties` to submit. |
| P4-9 | Assay/weight discrepancy on gold leg | Rial correcting journal through second approval (`REVERSE_JOURNAL` / new `HEDGE_DISCREPANCY_SETTLE`); gold leg → `DISCREPANCY_SETTLED`. |
| P4-10 | Piece codes | `P-` melted, `B-` delivery bar, `C-` coin batch, `H-` in-transit from hedge (design). Server allocates next sequence per prefix. |
| P4-11 | Delivery bars “order melt” | Stub: creates `CONVERT` request record; full convert workflow can complete in P4 as FREE P→B if time, else queue only. |
| P4-12 | Score formula | Weighted: fillRate×0.5 + (1−delayNorm)×0.3 + (1−assayDiffNorm)×0.2 → 0–100 integer; tunables in settings JSON. |

Owner may override any row before implementation.

---

## 1. Data model and migrations

Forward-only SQL, e.g. `009_inventory.sql`, `010_counterparties_hedging.sql` (or one `009_company_side.sql`).

### 1.1 Inventory and custody

| Table | Purpose |
|---|---|
| `inventory_pieces` | id, code (`P-/B-/C-/H-…` unique), kind (`MELTED`\|`DELIVERY_BAR`\|`COIN_BATCH`\|`HEDGE_IN_TRANSIT`), scale_weight_mg, purity_ppt null for coins, eq750_mg (computed/stored), assay_code null, lab null, seal_number null (coins), location, status (`IN_TRANSIT`\|`FREE`\|`RESERVED_DELIVERY`\|`DELIVERED`\|`CONVERTED`), reserved_for_delivery_id null, source_hedge_leg_id null, version, created_at |
| `inventory_piece_events` | append-only timeline (intake, assay, reserve, convert, deliver, adjust-note) |
| `safe_access_log` | id, opened_at, closed_at null, opener_id, confirmer_id, purpose (`COUNT`\|`INTAKE`\|`OUTBOUND`\|`INSPECT`), note, CHECK opener ≠ confirmer |
| `vault_counts` | id, scheduled_for (date), started_at, completed_at null, starter_id, confirmer_id null, state (`OPEN`\|`AWAITING_CONFIRM`\|`COMPLETED`\|`CANCELLED`), gold_mg_counted, coins_counted, gold_mg_system, coins_system, gold_diff_mg, coin_diff, note |
| `vault_count_lines` | optional per-piece tick marks for the count session |
| `reconciliation_items` | id, kind (`COUNT_DIFF`\|`ASSAY_DIFF`\|…), state (`OPEN`\|`WAIVED`\|`RESOLVED`), ref_type, ref_id, amount_mg null, amount_irr null, created_at — P5 consumes; P4 creates COUNT_DIFF / assay stubs |

**Backing rule:** only rows with assay (melted/bars) or sealed coin batches with status in (`FREE`,`RESERVED_DELIVERY`,`IN_TRANSIT`) count toward T as designed; `DELIVERED`/`CONVERTED` excluded. `eq750_mg = floor(scale_weight_mg × purity_ppt / 750)`.

Ledger: intake FREE piece → debit vault / credit capital or payable; outbound / convert posts balancing journals. Idempotency on every money path.

### 1.2 Counterparties

| Table | Purpose |
|---|---|
| `counterparties` | id, name, type (`WHOLESALE`\|`MELT_ASSAY`\|`COIN`), settlement_terms_json, min_lot, max_lot, unit, credit_limit_irr, credit_used_irr, weight_tolerance_mg_per_100g, status (`ACTIVE`\|`LIMITED`\|`SUSPENDED`), score, metrics_json, version |
| `counterparty_events` | audit-ish status/credit changes |

Credit usage updated when cash leg opens/settles.

### 1.3 Hedging

| Table | Purpose |
|---|---|
| `hedge_trades` | id, human_code `H-…`, counterparty_id, side (`BUY`\|`SELL`), instrument, quantity, price_toman, purpose_code null, state (`OPEN`\|`SETTLED`\|`CANCELLED`\|`DISCREPANCY`), created_by, created_at, version |
| `hedge_cash_legs` | id, hedge_trade_id unique, state (`PENDING`\|`PAID`\|`RECEIVED`\|`CANCELLED`), amount_irr, paid_at, journal_id null |
| `hedge_gold_legs` | id, hedge_trade_id unique, state (`PENDING_DELIVERY`\|`DELIVERED`\|`DISCREPANCY`\|`DISCREPANCY_SETTLED`\|`CANCELLED`), expected_eq750_mg, received_eq750_mg null, discrepancy_mg null, piece_ids jsonb null |
| `hedge_allocations` | hedge_trade_id, order_id, quantity_mg_or_coins, UNIQUE(hedge, order) — M:N |
| Settings (existing + ensure) | `hedging.policy` (already seeded), `treasury.floors`, coin target/band keys if missing (`treasury.coin_target` json) |

Company ledger kinds already include trading positions; add receivable/payable gold & cash company accounts **if missing** in a migration (brief §7 chart). Confirm against `002_ledger.sql` and extend if needed (`gold_receivable`, `gold_payable`, `counterparty_cash_receivable`, `counterparty_cash_payable`).

---

## 2. State machines

### Piece

`IN_TRANSIT → FREE` (assay + dual-control intake)  
`FREE → RESERVED_DELIVERY → DELIVERED` (delivery P6; reserve API stub OK)  
`FREE → CONVERTED` (melt→bar)  
Illegal transitions throw; every transition → piece_events + audit.

### Safe access

Session: create with opener+confirmer → `OPEN` → close. No money without an open session when policy requires (intake/count/outbound).

### Vault count

`OPEN → AWAITING_CONFIRM → COMPLETED` (confirmer ≠ starter)  
or `CANCELLED`. On COMPLETED: compute diffs vs system T; if nonzero → `reconciliation_items` COUNT_DIFF.

### Counterparty

`ACTIVE ↔ LIMITED`; `ACTIVE/LIMITED → SUSPENDED` via approval; unsuspend via approval.

### Hedge trade

Created `OPEN`; settles when **both** legs terminal success (or discrepancy path).  
Cancel only before either leg posts money/metal.

### Cash leg

`PENDING → PAID` (we pay on BUY hedge) or `PENDING → RECEIVED` (we receive on SELL) → journal; `CANCELLED`.

### Gold leg

`PENDING_DELIVERY → DELIVERED` (creates/updates pieces, vault journals)  
`→ DISCREPANCY → DISCREPANCY_SETTLED` (Rial correcting journal + approval).

Every transition: optimistic version, audit, outbox/SSE desk badges as needed.

---

## 3. Exposure and limits (read model + OMS hook)

Pure domain in `exposure/` (bigint only):

| Metric | Definition |
|---|---|
| T | Sum assayed backing pieces (eq750 / coins) |
| L | Customer liabilities (ledger, existing) |
| Company-owned | T − L |
| Sell capacity | T − L − reserved orders − reserved delivery |
| Coverage | T ÷ L (floor 100%) |
| Hard net | T − gold_payables − L |
| Economic net | T + pending_receivables − gold_payables − L |
| Open exposure | economic_net − target |
| Band breach | \|open\| > band |

Limits from `hedging.policy`: maxLongMg, maxShortMg, maxExposureToman, maxOpenHours — evaluate open hedge trades.

**OMS:** extend `evaluateAutoApproval` to require `!exposure.breached && !countBlocksAutoApprove`. Desk/dashboard already show capacity; add `exposure` + `limits` + `breached` flags (red header).

---

## 4. API contract (`packages/contracts`)

**Staff** (permissions per matrix §13):

Inventory / treasury (`open_the_safe` or `view_dashboard_reports` for read):

- `GET /v1/staff/treasury` — KPIs + filters summary
- `GET/POST /v1/staff/inventory/pieces` — list/intake
- `POST /v1/staff/inventory/pieces/:id/convert` (optional slice)
- `POST /v1/staff/safe/open` · `POST /v1/staff/safe/:id/close`
- `POST /v1/staff/vault-counts` · `POST …/confirm` · `GET` latest
- `GET /v1/staff/delivery-bars` — matrix free/reserved by size

Counterparties (`trade_with_counterparties` mutate; view for read):

- `GET/POST /v1/staff/counterparties`
- `PATCH` terms (may be direct for non-credit fields)
- Credit / suspend via `POST /v1/staff/approvals` with new types

Hedging:

- `GET /v1/staff/hedging` — exposure, limits, proposal
- `POST /v1/staff/hedging/trades` — create (+ optional allocations)
- `POST /v1/staff/hedging/trades/:id/cash/{pay,receive}`
- `POST /v1/staff/hedging/trades/:id/gold/{deliver,discrepancy}`
- `POST /v1/staff/hedging/proposal/accept` — records manager split
- `GET /v1/staff/hedging/trades`

All money POSTs: Idempotency-Key UUIDv7.

New approval types: `SUSPEND_COUNTERPARTY`, `UPDATE_COUNTERPARTY_CREDIT`, `HEDGE_DISCREPANCY_SETTLE` (or reuse `REVERSE_JOURNAL` with typed payload).

---

## 5. Screens and states

| Screen | Route | States |
|---|---|---|
| AdminTreasury | `/treasury` | KPI strip; inventory filters (all/melted/bar/coin/in-transit); intake dialog; daily count start/confirm/diff; safe log; delivery-bar matrix; empty/loading/error |
| AdminHedge | `/hedging` | exposure gauge in/out of band; proposal table + edit split; limits meters; coin panel; trade list by leg states; create trade; discrepancy action |
| AdminCounterparties | `/counterparties` | list filters by type; detail drawer (metrics, open receivable); add; edit terms; suspend → pending approval toast |
| AdminDesk / Dashboard | existing | red header + copy when `exposure.breached`; capacity from piece-backed T |

No customer PWA screens in Phase 4.

Company copy never uses bracket placeholders.

---

## 6. Test list

### Exit (brief §19) — mandatory

1. **Count fixture reconcile:** seed pieces → run dual-control count matching fixture CSV/JSON → `COMPLETED` with zero diff; mutate one piece weight → nonzero diff + `reconciliation_items`; system T from pieces equals fixture expectation; ledger vault equals sum of backing pieces after intake journals.
2. **Breached limit stops auto-approval:** construct open exposure outside band (or maxLong) → customer order that would auto-approve in Phase 3 now lands `PENDING_REVIEW` with risk flag `EXPOSURE_LIMIT`; clearing breach restores auto-approve; desk header payload `breached: true`.

### Additional

- Piece SM legal/illegal; only assayed backing counts; dual-control opener ≠ confirmer.
- Intake posts vault journal; idempotent replay.
- Counterparty credit headroom blocks hedge create; suspend via approval maker≠checker.
- Hedge cash+gold legs journals; allocation M:N; purpose-only trades.
- Discrepancy path requires second approval before Rial settle.
- Ranking/proposal deterministic for fixture counterparties.
- Concurrent gold-leg deliver vs capacity / piece code uniqueness.
- OMS regression: Phase 3 exit suite still green.
- Contract/OpenAPI; admin page tests for treasury/hedge/counterparties key states.
- Full suite after each vertical slice.

---

## 7. Vertical build order

1. **Inventory + dual-control + daily count** — migrations, piece SM, safe log, count, treasury read API + AdminTreasury; piece-backed sell capacity wired into `sellCapacity`; seed-dev sample pieces; count fixture test.
2. **Counterparties** — CRUD, score, credit usage fields, suspend/credit approvals, AdminCounterparties.
3. **Hedge trades + legs + journals** — create trade, cash/gold leg SMs, piece intake from deliver, AdminHedge trade list/create.
4. **Allocations + proposal ranking** — M:N allocations; proposal endpoint; manager accept/edit split.
5. **Exposure + limits → OMS/desk** — exposure service; auto-approval gate; desk/dashboard red state; **exit test 2**.
6. **Discrepancy settle + bar matrix polish + exit count fixture** — HEDGE_DISCREPANCY_SETTLE; delivery-bar matrix; **exit test 1**; threat models `docs/threat-model/{inventory,hedging,counterparties}.md`; lock P4-* in OPEN_QUESTIONS; ADR if piece↔ledger sync needs one.

After each slice: `pnpm typecheck && pnpm lint && pnpm test` (+ Postgres when available).

---

## 8. Open questions (Phase 4)

See **Locked defaults proposed for approval** (P4-1…P4-12).

Carried / non-blocking: official holiday calendar, real counterparties, Yekan Bakh, VAT/e-invoice, businesses (Q9), full delivery (P6), night close (P5).

---

## Explicit non-goals

- No day-close / AdminReconcile workflow.
- No customer delivery booking UI.
- No float money; no client-trusted weights/prices; no `design/` edits.
- No replacing OMS — only tighten auto-approval and capacity source.
