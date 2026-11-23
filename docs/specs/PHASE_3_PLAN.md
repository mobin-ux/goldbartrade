# Phase 3 plan — Trading core

Status: **implemented** — slices 1–7 done; exit suite `apps/api/src/modules/trading/trading.exit.test.ts` passes on PostgreSQL. Threat models: `docs/threat-model/{pricing,oms}.md`; SSE: ADR 0008; open assumptions P3-13…P3-54 in `docs/OPEN_QUESTIONS.md`. Not built: PriceDetail pages, Playwright E2E / visual snapshots, watch-list admin UI.

**Prerequisite:** Phase 2 exit criteria met (deposit/withdrawal reconcile + refuse duplicate / third-party / idempotency replay). Repo has Phase 0–2: ledger, identity, approvals, settings, wallet/KYC/payments. Migration `003_pricing.sql` already seeds instruments, price tables, and §17 trading settings; **pricing application/HTTP and quote/OMS modules are not built yet** — complete them in this phase.

## Scope (brief §19 Phase 3)

Customer: quotes; full buy/sell for gold (`GOLD_750`) and Emami coin (`EMAMI_COIN`); trade shell states (form → confirm → pending → receipt/rejected); market-closed; home + price detail + trade sheet. Admin: desk (claim/approve/reject/handover), orders list + detail, market calendar + kill switches, trading settings (via settings/approvals), dashboard basics (queues + risk strip). Minimal inventory = **ledger vault balances** that drive sell capacity (no piece-level custody — Phase 4).

**Exit (brief §19):** automated tests prove that double taps, two managers on one order, restart mid-countdown, approve-versus-expire race, a stale quote, and an adapter timeout all leave every balance correct.

**Out of scope:** piece inventory / dual-control safe / daily count (Phase 4); counterparties / hedge / allocations (Phase 4); full finance/reconciliation/day-close (Phase 5); delivery, price-alert subscriptions, support/broadcast (Phase 6); real price-provider adapters beyond fake + fixture (Q7).

```mermaid
flowchart LR
  custApp[customer-pwa] --> quotes[quotes]
  custApp --> oms[oms]
  adminApp[admin] --> desk[desk]
  adminApp --> market[market-calendar]
  adminApp --> pricing[pricing]
  quotes --> pricing
  oms --> quotes
  oms --> ledger[ledger]
  desk --> oms
  oms --> capacity[capacity-guard]
  capacity --> inventory[vault balances]
  market --> quotes
  oms --> outbox[outbox]
  desk --> sse[SSE fan-out]
  quotes --> sse
```

Modules (layer 4 Trading + money-core pricing): `apps/api/src/modules/{money-core/pricing,trading/{oms,desk,market-calendar,quotes,compliance-gateway}}/`. Reuse Phase 1–2 identity, ledger, approvals, settings, outbox, notifications.

---

## Locked defaults proposed for approval (record into `OPEN_QUESTIONS.md` when coding)

| ID | Topic | Proposed default |
|---|---|---|
| P3-1 | Commission (brief Q2) | Keep seed `fees.commission_ppm = 5000` (0.5%). |
| P3-2 | Fee / half-Toman display (Q3) | Ledger stays integer Rial with `feeCeilRial`. Customer-facing Toman lines: `ceil(feeRial / 10)` so UI never shows half-Toman; document residual ≤9 Rial in fee revenue / rounding account if needed. |
| P3-3 | Staleness / spike (Q7 interim) | Keep seed: stale 60 s, spike 1.5%/min; fake feed only until real provider. |
| P3-4 | Buy/sell spreads | Still no production seed. Dev/test: `pnpm db:seed-dev` sets spreads matching design samples (gold buy/sell mid± so published prices match BuyGold/SellGold artboards); publishing still goes through approvals. |
| P3-5 | Min notional | Setting `trading.min_notional_toman = 100_000` (design FAQ) **in addition to** `instruments.min_order`. |
| P3-6 | Expiry action | Setting `trading.expiry_action = auto_reject` (default). Also support `auto_approve_in_tolerance` \| `manual_review`. |
| P3-7 | Minimal inventory / sell capacity | `sellCapacity = vault − Σ customer available+reserved_order+reserved_delivery − open BUY reserved gold` (same for coins). Seed vault in tests/dev; no pieces. |
| P3-8 | Supervisory adapter | Off by default; fake returns `OK`. If enabled and returns `UNKNOWN` → order `MANUAL_REVIEW` (hold kept). |
| P3-9 | Customer cancel while at desk | **Forbidden** (brief §2). No cancel API for `PENDING_REVIEW`/`CLAIMED`/`APPROVING`. |
| P3-10 | Receipt “P&L vs average buy” | Show copy stub / omit numeric P&L until Phase 5 WAC; do not invent cost basis. |
| P3-11 | SSE | Prices, order status, desk queue, badge counts over SSE with `Last-Event-ID` + 5 s polling fallback. Valkey optional for multi-instance fan-out; single-instance in-process bus OK for Phase 3. |
| P3-12 | Fri window | Apply `extraSpreadPpm` + `orderCapMg` from `market.trading_hours` when evaluating quotes and auto-approval. |

Owner may override any row before implementation starts.

---

## 1. Data model and migrations (new on top of Phase 1–2)

Forward-only SQL, e.g. `005_trading.sql` (+ alter settings seeds as needed).

| Table | Purpose |
|---|---|
| `quotes` | id (`Q-*` human + UUIDv7), customer_id, instrument_code, side (`BUY`\|`SELL`), locked_price_toman, reference_mid_toman, fee_ppm, calendar_extra_ppm, quantity (mg or coins), notional_irr, fee_irr, total_irr (BUY pay / SELL net), input_mode (`TOMAN`\|`QUANTITY`), expires_at, consumed_order_id null, created_at |
| `orders` | id, human_code `SG-*`, customer_id, quote_id, instrument_code, side, state, quantity, locked_price_toman, reference_mid_toman, fee_ppm, notional_irr, fee_irr, total_irr, review_deadline, claimed_by null, claimed_at null, decided_by null, reject_reason_code null, reject_note null, risk_flags jsonb, auto_approved bool, journal_id null, version, created_at, updated_at |
| `order_events` | append-only timeline (quote_locked, reserved, queued, claimed, approved, rejected, expired, …) for AdminOrderDetail |
| `capacity_guards` | instrument_code PK — row locked `FOR UPDATE` on every approve so capacity cannot be oversold |
| `market_kill_switches` | scope (`GLOBAL`\|`INSTRUMENT_SIDE`), instrument_code null, side null, enabled, set_by, set_at, reason |
| `market_special_days` | date, kind (`HOLIDAY`\|`SPECIAL`), open/close overrides null, extra_spread_ppm null, order_cap_mg null, message_fa |
| `inventory_balances` | **optional view or thin table** synced from ledger vault — or compute live from ledger; prefer **no duplicate balance table**; document sell-capacity query. Seed `vault_gold` / `vault_coin` via funding journals in seed-dev/tests. |
| Settings keys (new/ensure) | `trading.min_notional_toman`, `trading.expiry_action`, `trading.off_hours_auto_approval_cap_mg`, `market.closed_message_fa`, `market.reopen_alert_enabled`, kill-switch mirror in settings if preferred over table |

Ledger usage (same tx as state change):

- **BUY submit:** `available` IRR → `reserved_order` IRR for `total_irr` (gross + fee as designed).
- **SELL submit:** `available` XAU/EMAMI → `reserved_order` for quantity.
- **COMPLETED BUY:** release reserved IRR to trading; credit customer gold/coin; debit vault / adjust trading_position; credit fee_revenue.
- **COMPLETED SELL:** golden path (order 48217): debit reserved gold; credit trading_position_xau; debit trading_position_irr; credit customer available IRR (net); credit fee_revenue.
- **REJECTED / EXPIRED / cancel-N/A:** release hold back to `available`.

Indexes: orders by state+deadline for desk; unique human_code; quote_id unique when consumed.

---

## 2. State machines

### Quote

Ephemeral: `ISSUED → CONSUMED | EXPIRED`. Not a long-lived SM table beyond status flags; expiry is `now() >= expires_at`. Order submit requires unexpired, unused quote matching customer/instrument/side; amounts on the quote are authoritative (client may not override).

### Order (brief §9)

`PENDING_REVIEW → CLAIMED → APPROVING → COMPLETED`  
Exits: `REJECTED` | `EXPIRED` | `FAILED` | `MANUAL_REVIEW`

- **Auto-approve path:** submit → (all gates green) → `COMPLETED` in one request (still writes audit/timeline as if desk skipped).
- **Desk path:** submit → `PENDING_REVIEW`; claim → `CLAIMED`; approve starts `APPROVING` then `COMPLETED` or fails back; reject → `REJECTED`.
- Claim never extends `review_deadline`. Release / handover: `CLAIMED → PENDING_REVIEW` (clear claim) or transfer `claimed_by`.
- Illegal transitions throw; every transition: optimistic `version`, audit, outbox (SMS/push/in-app + SSE).

**Reject reason codes (fixed):** `PRICE_MOVE` · `CAPACITY_OR_LIQUIDITY` · `ACCOUNT_RESTRICTION` · `SUSPECTED_FRAUD` · `OTHER` (map to Persian in i18n; customer sees market/expired/capacity family copy per designs).

**Customer-facing mapping:** `PENDING_REVIEW`/`CLAIMED`/`APPROVING` → «در انتظار تأیید»; `COMPLETED` → receipt; `REJECTED`/`EXPIRED`/`FAILED` → «سفارش انجام نشد»; `MANUAL_REVIEW` → under review.

### Kill switch / market

Not a per-row SM: evaluating `isMarketOpen` + kill flags gates quote issuance and order submit. Existing desk orders continue when a side is killed.

---

## 3. Domain rules (server-trusted)

All math in `@sharghi/money` (bigint only):

| Mode | Computation |
|---|---|
| BUY by Toman | fee = ceil(pay × feePpm); gold mg = floor((pay − fee) / pricePerG) (or coin floor); reject if below min order/notional |
| BUY by quantity | gross = qty × price; fee = ceil(gross × feePpm); total = gross + fee |
| SELL | gross = qty × price; fee = ceil(gross × feePpm); net = gross − fee |

Published price: `customerBuyPrice` / `customerSellPrice` with calendar extra; customer UI shows **one** price for the active side. Quote stores every figure; order copies from quote at submit.

**Auto-approval gates (all must hold):** qty ≤ auto cap (window-aware); adverse mid move ≤ tolerance vs quote reference mid; sell capacity (BUY) or free company cash (SELL) sufficient; no customer/order risk flag; exposure/treasury floors OK (use `treasury.floors` + hedging band read-only; full hedge engine Phase 4 — if limits table absent, enforce floors + capacity only); market open; side not killed; quote live.

**Approve:** re-check deadline, tolerance, capacity (lock `capacity_guards`), limits; beyond tolerance needs `approve_out_of_tolerance`; then journal + COMPLETED.

**Expiry sweeper:** 1 s loop / pg-boss job with `FOR UPDATE SKIP LOCKED`; races approve on same row — exactly one wins.

---

## 4. API contract (Zod in `packages/contracts`)

**Customer** (`sg_customer_session`):

- `GET /v1/market/status` — open/closed, reopen_at, kills, message
- `GET /v1/prices` / `GET /v1/prices/:instrument` — side-appropriate published price, 24h Δ, as-of
- `POST /v1/quotes` — body: instrument, side, inputMode, amount **or** quantity (preview inputs only); server returns full quote
- `POST /v1/orders` — `{ quoteId }` + `Idempotency-Key`; optional client preview ignored
- `GET /v1/orders/:id` — status, countdown fields from server deadline
- `GET /v1/home` — balances + pending banners + price strip (or compose existing wallet + prices)

**Staff:**

- `GET /v1/staff/desk` — queue sorted by deadline; strip metrics
- `POST /v1/staff/desk/:id/claim|release|handover|approve|reject` — Idempotency-Key; reject body reason+note
- `GET /v1/staff/orders` — filters/pagination/export
- `GET /v1/staff/orders/:id` — detail + timeline + ledger preview
- `GET/PATCH /v1/staff/market` — hours preview, special days, kills, closed message
- `GET/POST /v1/staff/pricing/...` — complete Phase 1 pricing publish/manual (if not already exposed)
- `GET /v1/staff/dashboard` — queue counts + coverage / capacity / liquidity basics
- `GET /v1/staff/stream` + `GET /v1/stream` — SSE

Money POSTs: Idempotency-Key UUIDv7. Customer repos always scope by `session.customer_id`.

---

## 5. Screens and states

### Customer PWA (design families → one shell)

| Screen / family | Route | States |
|---|---|---|
| Home | `/` | Main balances; HomeNew first-run; pending deposit banner; price strip |
| TradeSheet | `/trade` | sheet: buy gold / buy coin / sell / delivery stub |
| PriceDetail / PriceCoin | `/prices/gold`, `/prices/coin` | live buy price; calculator; FAQ; CTA buy/sell |
| Trade shell | `/buy/:instrument`, `/sell/:instrument` | form (incl. BuyGoldError insufficient); confirm + 30s; price-changed dialog; pending 120s; receipt; rejected; TradeClosed overlay |
| (reuse) | wallet/tx | show order receipts in transactions feed |

Implement **one** trade component driven by `side` + `instrument` + server order/quote state — not fourteen routes of copy-paste.

### Admin

| Screen | Route | States |
|---|---|---|
| AdminDashboard | `/dashboard` | queues; emergency stop; risk strip; basic charts optional/stub |
| AdminDesk | `/desk` | queue; claim; approve; countdown; capacity strip; auto-cap toggle (settings) |
| AdminDeskReject | same | reject dialog 5 reasons |
| AdminOrders | `/orders` | filters; KPIs; export |
| AdminOrderDetail | `/orders/:id` | summary; quote/idempotency/journal; timeline; ledger preview |
| AdminMarket | `/market` | open/close; kills; weekly hours; special days; closed message |
| AdminPricing | `/pricing` | complete publish UI against pricing API |
| AdminSettings (trading keys) | `/settings` | desk window, caps, tolerance, fee — via approvals when `affects_money` |

Company receiving / vault numbers never use bracket placeholder copy.

---

## 6. Test list

### Exit (brief §19) — mandatory

1. **Double tap / idempotent submit:** same Idempotency-Key → one order, one hold, one journal path; different body → 422.
2. **Two managers, one order:** second claim fails; only claimant may approve/reject.
3. **Restart mid-countdown:** process crash after submit; sweeper/API restart; deadline still from DB `review_deadline`; outcome single.
4. **Approve vs expire race:** concurrent approve + sweeper expire → exactly one terminal state; hold either completed to trade or fully released.
5. **Stale quote:** expired quote or mid moved → submit refused; UI path uses price-changed / fresh quote; no hold.
6. **Adapter timeout:** supervisory (if on) or price-feed timeout during publish/submit → no partial journal; order `FAILED` or quote not issued; balances unchanged.

### Additional

- Golden sell journal 48217 via real OMS approve path (not only ledger unit test).
- Auto-approve ≤5 g / 1 coin; over cap → desk.
- BUY hold IRR / SELL hold gold; reject/expire releases.
- Capacity guard: concurrent BUY approvals cannot oversell vault.
- Kill switch: quote/submit blocked; in-desk order still completable.
- Market closed + Fri extra spread/cap.
- KYC/daily limits; insufficient balance; min notional/min order.
- Out-of-tolerance approve permission; maker≠checker on pricing settings.
- Order SM legal/illegal transitions; IDOR on customer order GETs.
- SSE resume with `Last-Event-ID` (or polling fallback test).
- Contract/OpenAPI; Playwright: quote→confirm→pending→admin approve→receipt; visual snaps for key states.
- Full suite after each vertical slice: `pnpm typecheck && pnpm lint && pnpm test`.

---

## 7. Vertical build order

1. **Pricing completion + market calendar/kills** — publish/read APIs, staleness, AdminPricing/AdminMarket, `GET /market/status`, seed-dev spreads; capacity query helper from ledger vault.
2. **Quotes + money helpers** — `POST /quotes`, quote expiry, price-changed inputs; unit tests for BUY/SELL amount modes.
3. **OMS submit + holds + auto-approve** — `POST /orders`, state machine, notifications/outbox; customer trade form/confirm/pending happy path for auto-approve.
4. **Desk + sweeper** — claim/release/handover/approve/reject; expiry job; AdminDesk/Reject; race tests.
5. **Capacity + kill + limits hardening** — capacity_guards, concurrent oversell tests, kill switches, Fri rules, MANUAL_REVIEW path.
6. **Orders list/detail + dashboard basics + SSE** — AdminOrders/OrderDetail/Dashboard; home/prices/trade sheet polish; transactions show trades.
7. **Exit integration suite + threat models** — `docs/threat-model/{oms,pricing-trading}.md`; lock P3-* into `OPEN_QUESTIONS.md`; ADR if SSE/bus choice needs one.

After each slice: full check suite (+ Testcontainers/Postgres when `DATABASE_URL` set).

---

## 8. Open questions (Phase 3 — decided defaults unless you override on approval)

See table **Locked defaults proposed for approval** above (P3-1…P3-12).

Carried non-blocking: real feed providers (Q7/Q8), Yekan Bakh licence, VAT/e-invoice (Q5), businesses (Q9), piece assay rounding (Q10 → Phase 4), hedge policy enforcement beyond read-only floors (Phase 4).

---

## Explicit non-goals

- No piece-level inventory, counterparties, or hedge execution.
- No client-trusted price/qty/fee; no optimistic money UI.
- No `design/` edits; no float money; no broker/event-sourced ledger.
- Delivery CTA may link to stub “coming in Phase 6” — do not build delivery reservation.
