# Open questions

Record unanswered business or ops questions here. Until answered, implement the safest configurable default (deny / hold / manual review).

## Phase 0 defaults (awaiting owner confirmation)

| # | Question | Interim default |
|---|---|---|
| P0-1 | CI host | GitHub Actions |
| P0-2 | Domestic npm registry mirror URL | Public npm for Phase 0; mirror is an ops follow-up |
| P0-3 | Release-age cooldown for Nest 12.6.0 (~2 days old at scaffold) | Accepted 12.6.0 |
| P0-4 | Yekan Bakh licence / font file | Vazirmatn fallback until `design/fonts/` has licensed Yekan Bakh |
| P0-5 | Git remote hosting | Local git only until owner provides origin |
| P0-6 | `@nestjs/observe` is 0.x | Keep official package; re-evaluate at 1.x |

## From master brief §18

1. Customer `Verification` vs admin KYC/settings tier definitions and limits — which is correct? **Until answered: admin settings drive the API.**
2. Commission 0.5% (designs) vs 0.25% (discovery samples)? **Seed 0.5%; confirm.**
3. Rial amounts not multiple of 10 (e.g. 0.5% fee) produce half-Toman figures. Display rule? **Proposed: round fee up to whole Toman.**
4. Font licence for Yekan Bakh.
5. Delivery fee, tax reserve rate, VAT on commission, e-invoicing.
6. Rule for deposited funds withdrawn without trading; whether sale proceeds may stay in the wallet.
7. Price sources, update frequency, staleness and spike thresholds.
8. Identity, card/IBAN inquiry and SMS providers; hosting provider; bank-statement file format.
9. Individuals only, or businesses too?
10. 750-equivalent weight: brief floors to 1 mg; one `AdminTreasury` sample rounds nearest. Confirm floor.

## Design / process

- No `design/screenshots/` yet — Phase 0 visual baselines are Storybook snapshots.
- Confirm staff permission matrix (brief §13) before Phase 1 ends.

## Phase 1 — locked decisions (from the Phase plan; owner may still override)

| # | Question | Locked decision | Where implemented |
|---|---|---|---|
| P1-1 | Staff permission matrix (brief §13 / AdminStaff) | Seed the design matrix **as-is** (`db/migrations/001_roles_and_platform.sql`). Mismatches between the design samples and the matrix (e.g. Finance submitting fee changes, Support on deposits) are design bugs, not code. **Confirm with the owner before Phase 1 ends.** | `roles`, `permissions`, `role_permissions` seed |
| P1-2 | Who may read the audit log? | Every role holding `view_dashboard_reports` (all six roles). | `GET /v1/staff/audit` |
| P1-3 | Rounding mode for `mid × (1 ± spread)` | Round **half away from zero** to the price step, computed exactly in integers and rounded once (no double rounding). Lives only in `@sharghi/money`. | `roundHalfAwayToStepToman`, `publishCustomerPrices` |
| P1-4 | Real-shaped primary price-feed JSON shape | Internal fixture schema `{ instrument, midToman, observedAt }` until a provider is chosen (links to Q7/Q8). | Pricing feed adapter (Phase 1 step 7) |

## Phase 1 — assumptions made while building the foundation (please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P1-5 | Which permission may a **maker** hold to submit each approval type? Brief only names the checker side. | `UPDATE_SPREAD_FEE`/`SET_MANUAL_PRICE` → `submit_price_fee_changes`; `CREATE_STAFF`/`CHANGE_STAFF_ROLE`/`UPDATE_SETTING_MONEY` → `settings_staff`; `REVERSE_JOURNAL` → `second_approval_money_price`; deposit/withdrawal → `approve_deposits`/`pay_withdrawals`. Checker always needs `second_approval_money_price`. |
| P1-6 | Staff lockout **duration** (brief gives only "after 5 failed sign-ins"). | 15 minutes (`security.staff_lockout_minutes`). |
| P1-7 | Staff session absolute lifetime; customer session lifetime. | Staff 12 h (`security.staff_session_max_hours`), idle logout 30 min; customer 720 h (`security.customer_session_ttl_hours`). |
| P1-8 | Customer OTP parameters: TTL, attempts, resend cooldown, hourly caps per mobile / per IP. | 120 s, 5 attempts, 60 s cooldown, 5 per mobile and 20 per IP per hour (all `security.otp_*` settings). |
| P1-9 | Staff IP allow-list when the list is empty. | **Deny** (setting `security.staff_ip_allowlist_enforced` = true). Local dev: `pnpm --filter @sharghi/api db:seed-dev` adds loopback. |
| P1-10 | Pricing spreads (buy/sell) have no known value. | **No seed value**; publishing a price requires spreads submitted through second approval. |
| P1-11 | Persian error messages for the new API error codes (`INVALID_CREDENTIALS`, `OTP_*`, `MAKER_CHECKER_VIOLATION`, …). | API returns machine `code` + neutral English `message`; Persian copy to be supplied/approved for `packages/i18n` (no new customer-facing copy written without asking). |
| P1-12 | TOTP replay protection (same code reused inside its 30 s window) and FIDO2/passkeys. | Not yet; TOTP window ±1 step only. Needs a `totp_last_step` column (new migration) — tracked in `docs/threat-model/identity.md`. |
| P1-13 | Role display names (`name_fa`) for the six roles. | مدیر کل، میز معاملات، مالی، خزانه‌داری، پشتیبانی، انطباق — staff-facing, please confirm against `AdminStaff`. |
| P1-14 | `CREATE_STAFF` / `CHANGE_STAFF_ROLE` approval handlers (payload must never carry a plaintext password). | Not implemented; staff are bootstrapped with `StaffProvisioningService` (no HTTP). |
## Phase 2 — locked defaults (onboarding and wallet; owner may still override)

| # | Question | Locked decision | Where implemented |
|---|---|---|---|
| P2-1 | Which KYC tier definitions / limits are authoritative (customer `Verification` vs admin)? | Admin settings §17 (`kyc.tier_limits`); the app reads tiers from `GET /v1/kyc`. | `KycService.getTiers`, `VerificationPage` |
| P2-2 | Deposited funds withdrawn without trading (Q6) | Setting `payments.deposit_withdraw_no_trade_rule` = `manual_review` → withdrawal `ON_HOLD` (`NO_TRADE_MANUAL_REVIEW`) until staff release. Also supports `hold_24h` (`payments.no_trade_hold_hours`) and `none`. "Trading" = any journal with `causation_type = 'order'` on the customer's accounts (Phase 3). | `decideNoTrade`, `WithdrawalService.request` |
| P2-3 | Minimum deposit / withdrawal | 100,000 Toman each (`payments.deposit_min_toman`, `payments.withdraw_min_toman`, affect money → second approval to change). | migration 004 |
| P2-4 | Bank-statement file format (Q8) | Fixture CSV `tracking_number,amount_irr,occurred_at,counterparty_ref,company_iban` (UTF-8, header required, no quoting, ISO-8601 with zone, integer Rial). Bank code = IBAN digits 5–7 of `company_iban`. | `FakeBankStatementImportAdapter`, `fixtures/bank-statement.sample.csv` |
| P2-5 | Tracking-number uniqueness | `UNIQUE (bank_code, tracking_number)` on `deposits` **and** `bank_statement_rows`. Consequence to confirm: a REJECTED deposit's tracking number cannot be re-submitted by the customer (correction = staff action / new transfer). | migration 004 |
| P2-6 | When may a customer cancel a withdrawal? | Only in `REQUESTED` / `ON_HOLD` / `READY` and before `payout_batch_id` is set. | `customerMayCancel` |
| P2-7 | Step-up for withdrawals | SMS one-time code per request, bound to amount + IBAN; TTL / attempts / cooldown reuse `security.otp_*`. | `WithdrawalService.requestStepUp` |
| P2-8 | Field encryption | `enc:` + AES-256-GCM (identity field key, `FIELD_ENCRYPTION_KEY`) with an HMAC blind index; envelope keys / KMS later. | `PiiCipher` |
| P2-9 | L1 daily withdrawal "none" in §17 | Read as **no withdrawals** at L1 (safest); a verified IBAN promotes the customer to L2 anyway. | `dailyWithdrawalCapToman` |

## Phase 2 — assumptions made while building (please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P2-10 | Who sees the customer directory? | Any staff with `view_dashboard_reports` (masked data only); blocking needs `manage_block_customers`. |
| P2-11 | Persian copy for states the designs do not show (deposit reasons `NOT_IN_STATEMENT`, `AMOUNT_MISMATCH`, `UNREADABLE_IMAGE`; several notification titles; admin action verbs; generic error/empty/retry). | Provisional strings marked `PROVISIONAL` in `packages/i18n` — please supply / approve. |
| P2-12 | Deposits above the single-approver cap (300 M Toman) | Second approver must differ from the first and hold `second_approval_money_price` (handled in the deposit/withdrawal state machines, not via the generic approvals queue). |
| P2-13 | Can a PAID withdrawal be RETURNED (bank bounce after payment)? | Not supported: RETURNED is only from `ON_HOLD` / `READY` / `SECOND_APPROVAL` (hold released). A post-payment bounce needs a correcting journal with second approval. |
| P2-14 | Refund of a third-party deposit (CARD_OWNER_MISMATCH) | Deposit is rejected with `refund_to_masked`; the refund itself is a manual bank operation (no workflow yet). |
| P2-15 | Step-up before adding a bank account (brief §14) | Not implemented in Phase 2 (ownership inquiry only). |
| P2-16 | Customer notifications delivery | **Step 2 slice 2:** the worker's outbox dispatcher runs the in-app notification consumer; `GET /v1/notifications` is read-only. No SMS/push for these events yet (W-6). `withdrawal.returned` / `withdrawal.cancelled` are enqueued when the hold is released (checked 2026-12-02). |
| P2-17 | Payout bank code for `paid_tracking_number` uniqueness | The first active company receiving account's bank code (single customer-funds account assumed). |

## Phase 3 — locked decisions (from `docs/specs/PHASE_3_PLAN.md`; owner may still override)

| # | Topic | Locked decision | Where implemented |
|---|---|---|---|
| P3-1 | Commission (brief Q2) | Keep seed `fees.commission_ppm = 5000` (0.5%). | migration 003; `PricingService.publishNow` stores `fee_ppm` |
| P3-2 | Fee / half-Toman display (Q3) | Ledger stays integer Rial with `feeCeilRial`. Customer-facing Toman lines: `ceil(feeRial / 10)` so the UI never shows half-Toman; residual ≤ 9 Rial goes to fee revenue / rounding account if needed. | `@sharghi/money.feeTomanDisplayFromRial`; quote view `feeToman` |
| P3-3 | Staleness / spike (Q7 interim) | Keep seed: stale 60 s, spike 1.5 %/min; fake feed only until a real provider. | `pricing.staleness_seconds` → `isStaleAt`; spike check not enforced yet (see P3-16) |
| P3-4 | Buy/sell spreads | No production value. 005 seeds 5000 ppm for dev/test and `pnpm db:seed-dev` ensures it (matches the AdminPricing artboard); production changes go through `UPDATE_SPREAD_FEE`. | migration 005; `seed-dev.ts`; `UpdateSpreadFeeHandler` |
| P3-5 | Min notional | `trading.min_notional_toman = 100_000` **in addition to** `instruments.min_order`. | migration 005; `meetsMinimums` in `POST /v1/quotes` (see P3-25) |
| P3-6 | Expiry action | `trading.expiry_action = auto_reject` (default); also `auto_approve_in_tolerance` \| `manual_review`. Unknown values fall back to `auto_reject`. | migration 005; `OrderExpiryService` (`parseExpiryAction`) |
| P3-7 | Minimal inventory / sell capacity | `sellCapacity = vault − Σ customer available + reserved_order + reserved_delivery − open BUY quantity` per unit, live from ledger balances and open orders (no inventory table). | `sell-capacity.ts` (`sellCapacity`, `lockCapacityGuard`); `GET /v1/staff/pricing`, `GET /v1/staff/desk` |
| P3-8 | Supervisory adapter | Off by default; fake returns `OK`. Enabled + `UNKNOWN` → order `MANUAL_REVIEW` (hold kept). | migration 008 `trading.supervisory_enabled = false`; `SUPERVISORY_PORT` + `FakeSupervisoryAdapter`; `SupervisoryGateway.check` before the transaction; `OrderService.completeTrade` escalates before any journal |
| P3-9 | Customer cancel while at desk | Forbidden (brief §2): no cancel API for `PENDING_REVIEW` / `CLAIMED` / `APPROVING`. | `orderMachine` has no cancel event |
| P3-10 | Receipt "P&L vs average buy" | Copy stub / omit numeric P&L until Phase 5 WAC. | Receipt and AdminOrderDetail omit it (no cost basis invented) |
| P3-11 | SSE | Prices, order status, desk queue, badges over SSE with `Last-Event-ID` + 5 s polling fallback; single-instance in-process bus for Phase 3. | ADR 0008; `trading/realtime` (`EventBus`, `StreamRelay`, `GET /v1/stream`, `GET /v1/staff/stream`); `useStaffStream` / `useCustomerStream` |
| P3-12 | Friday window | `extraSpreadPpm` + `orderCapMg` from `market.trading_hours` (or a SPECIAL day) apply when evaluating quotes and auto-approval; the published price itself stays the base price. | `market-hours.ts` (`sessionExtras`); `GET /v1/market/status` exposes them |

## Phase 3 — assumptions made while building slice 1 (please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P3-13 | AdminMarket says «برای توقف کامل، تأیید دوم لازم است» (global stop needs a second approval). | Not implemented: global and per-side kills are direct, audited actions by `submit_price_fee_changes` holders, because an emergency stop that waits for a second person may be too slow. Owner to decide. |
| P3-14 | Who may toggle kills, edit the closed message and special days? | `submit_price_fee_changes` (GM, Desk). Special days carry `extra_spread_ppm` / `order_cap_mg` yet change directly (not via approvals) — confirm. Weekly hours stay `market.trading_hours` (affects money → `UPDATE_SETTING_MONEY`). |
| P3-15 | Spreads are global, not per instrument. | `pricing.buy_spread_ppm` / `pricing.sell_spread_ppm` apply to both instruments; AdminPricing history shows per-instrument changes ("اسپرد خرید طلا") — needs per-instrument keys if confirmed. |
| P3-16 | Spike guard (`pricing.spike_ppm_per_minute`). | **Closed by step 2 slice 4 (W-4, W-7):** the worker's feed poller stores a spiking tick as rejected (`price_ticks.rejected_reason = 'SPIKE'`), never publishes it or uses it as a mid, audits it and logs at error (brief §8: "ignores and alerts"). Staff ingest is not filtered (the human override). |
| P3-17 | Manual price vs feed. | While a SET_MANUAL_PRICE is ACTIVE and unexpired it overrides the feed for direct publishes; a published MANUAL price is "stale" only after its `effective_until`. A newer manual price expires the previous one. |
| P3-18 | Customer price / market endpoints need a customer session. | `GET /v1/prices*` and `GET /v1/market/status` use `CustomerGuard` (plan §4). A public price strip for signed-out users would need `@CustomerPublic`. |
| P3-19 | Official holiday calendar (`closedOnOfficialHolidays`). | No calendar source: holidays are entered as HOLIDAY special days. SPECIAL-day windows must be same-day (`open < close`); the design's "۲۳:۰۰ تا ۱:۰۰" maintenance window crossing midnight cannot be expressed yet. |
| P3-20 | Feed observation source code. | Every tick from `PRICE_FEED_PORT` is stored as `PRIMARY`; BACKUP failover lands with real providers (Q7). Feed calls time out after 5 s → 503, nothing written. |

## Phase 3 — assumptions made while building slice 2 (quotes; please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P3-21 | BUY by Toman: fee base and the flooring residual. | Per plan §3 the fee is `ceil(pay × feePpm)` on the **paid** amount (not on the metal notional), and quantity = `floor((pay − ceil(fee/10)) / price)`. The customer pays exactly the typed amount; the residual (< one mg / one coin of value) stays in `notional_irr` (`notional = total − fee`), so the effective price per mg is marginally above the locked price. Alternative: charge only `qty × price + fee`. Owner to confirm. |
| P3-22 | Gold notional when `mg × price / 1000` is not a whole Rial. | Rounded to 1 Rial in the company's favour: up for BUY, down for SELL. Only reachable when a locked gold price is off the 1,000-Toman step (never with the seeded step). |
| P3-23 | SELL by Toman (“I want to receive X Toman”). | Not supported: SELL quotes are by quantity only (plan §3 lists no SELL-by-amount mode); `createQuoteSchema` refuses it. |
| P3-24 | Calendar extra on the SELL side. | The session `extraSpreadPpm` is added to the spread of the quoted side only: BUY → `buySpread + extra`, SELL → `sellSpread + extra` (customer receives less). Price re-derived from the published mid with one rounding; with no extra the locked price is exactly the published side price. Confirm the Friday extra should also widen SELL. |
| P3-25 | Which figure `trading.min_notional_toman` applies to. | The metal notional before fee (`notional_irr ≥ min × 10`), together with `instruments.min_order` on quantity. Alternative: the paid / received total. |
| P3-26 | Fee source on the quote. | `fee_ppm` of the published price row used (not a newer `fees.commission_ppm` set after publishing). |
| P3-27 | Customer quote view. | Exposes the locked price, fee ppm, quantity, notional / fee / total in Rial, `feeToman = ceil(feeIrr/10)` (P3-2), status and expiry. The reference mid and calendar extra stay internal. Whole-Toman display of BUY-by-quantity totals (which can end in Rial) is left to the UI formatting rule — not yet specified. |
| P3-28 | Who may request a quote. | Any signed-in, non-BLOCKED customer. RESTRICTED status, KYC tier limits (`maxOrderMg`, daily buy) and `orderCapMg` are enforced at order submit (OMS slice), not at quote time. Quote issuance is not audited (the `quotes` row is the record). |
| P3-29 | Quote human code. | `Q-` + last 12 hex digits of the UUIDv7 (random part), unique; regenerated on the rare collision. |

## Phase 3 — assumptions made while building slices 3–4 (OMS, desk, sweeper; please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P3-30 | Friday / special-day `orderCapMg`. | Treated as an **auto-approval gate** (over the cap → desk with `OVER_SESSION_CAP`), not a hard refusal at submit. A hard per-order cap would need a decision. |
| P3-31 | "Free company cash" for SELL auto-approval. | Proxy = `operating_bank` ledger balance. Gate: `operating_bank − order total ≥ treasury.floors.freeLiquidityToman`. Open SELL orders are not subtracted; a desk approval of a SELL has no hard liquidity check. **Superseded by P5-1** (Phase 5 slice 1): free liquidity = `operating_bank − shortfall − counterparty_cash_payable`. |
| P3-32 | `treasury.floors.minCompanyGoldMg`. | Auto-approval gate on gold BUY only (capacity after the order ≥ floor → else desk with `TREASURY_FLOOR`). Desk approval only requires capacity ≥ 0. Coins have no floor. |
| P3-33 | "Current mid" for price tolerance. | The newer of the latest feed tick and the latest published mid, with **no staleness filter**. No mid at all → desk at submit; at the desk it needs `approve_out_of_tolerance`. |
| P3-34 | KYC tier limits at submit. | `maxOrderMg` applies to gold only (no per-order tier cap for coins); `dailyBuyToman` sums `total_irr` (fee included) of today's BUY orders not REJECTED / EXPIRED / FAILED, Tehran calendar day. A `null` tier value refuses (KYC_LEVEL_REQUIRED). L0 cannot trade. |
| P3-35 | BUY when sell capacity is exhausted. | The order is queued with flag `CAPACITY` (hold placed) rather than refused; the desk cannot approve it until capacity frees (refusal `INSUFFICIENT_CAPACITY`) and would normally reject with `CAPACITY_OR_LIQUIDITY`. |
| P3-36 | General-manager override. | A GM holding `decide_orders` may approve / reject / release / hand over an order claimed by someone else, but an order must still be claimed (by anyone) first. |
| P3-37 | MANUAL_REVIEW orders. | Decided by any `decide_orders` holder without a claim; the (already past) deadline is not enforced; price tolerance still is. |
| P3-38 | Handover («درخواست واگذاری»). | Immediate transfer of the claim to an active colleague with `decide_orders` (no accept step); the deadline never moves. The design label suggests a request/accept flow — confirm. Admin UI asks for the colleague's staff id (no staff picker yet). |
| P3-39 | Where the expiry sweeper runs. | **Moved to the worker (step 2, slice 1):** a dedicated loop in `apps/worker` (`WorkerLoopsService`, `ORDER_EXPIRY_SWEEP_MS`, default 1000 ms, `0` disables); the API no longer schedules it. Safe with several worker instances (`FOR UPDATE SKIP LOCKED`). `auto_approve_in_tolerance` ignores size caps / floors and checks only tolerance + capacity. |
| P3-40 | BUY settlement journal. | Dr reserved IRR (total) / Cr `trading_position_irr` (notional) + Cr `fee_revenue` (fee); Dr `trading_position_xau|emami` / Cr customer available metal. The vault account is not touched (physical stock moves are Phase 4); BUY journals post with `enforceCoverage` (vault ≥ customer liabilities). The fee line is omitted when the fee is 0. |
| P3-41 | Desk deadline. | Claim and approve are refused once `review_deadline ≤ now()` (DB clock) even for the claimant; the sweeper then applies the expiry action. |
| P3-42 | Desk approval outside market hours / with the side killed. | Not re-checked: orders already at the desk keep going (brief §2, AdminMarket copy). Confirm for after-hours approvals. |
| P3-43 | What the customer sees for a failed order. | `PRICE_MOVE` / `CAPACITY_OR_LIQUIDITY` / expiry get their design copy; `ACCOUNT_RESTRICTION`, `SUSPECTED_FRAUD`, `OTHER` and `FAILED` collapse to the generic «سفارش انجام نشد و مبلغ به کیف پول شما برگشت.» Outbox payloads carry only the customer-safe reason. |
| P3-44 | Trade UI scope (slice 3). | BUY gold by Toman; BUY coin and SELL by quantity; totals shown as floored Toman (P3-27 still open); "notify me when open" on TradeClosed and the price-changed dialog styling are not built yet; the customer's pending screen polls every 2 s and the desk every 5 s until SSE (P3-11). |
| P3-45 | Order human code. | `SG-` + 12 hex digits from the UUIDv7 tail; the designs show numeric `#48219`. |
| P3-46 | Persian copy for trade / desk states the designs do not show (customer "under review", quote-expired, order notifications, `FAILED` admin badge, handover input label). | Marked `PROVISIONAL` in `packages/i18n`. |

## Phase 3 — assumptions made while building slices 5–7 (hardening, orders / dashboard / SSE, exit; please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P3-47 | Settlement capacity check vs other open BUY orders. | A BUY settles when `vault − customer liabilities − its quantity ≥ 0`; other open BUYs are **not** reserved against it (first approved wins). Concurrent approvals serialise on `capacity_guards`; the loser gets `409 INSUFFICIENT_CAPACITY` with its hold intact and is then rejected (`CAPACITY_OR_LIQUIDITY`) by the desk — it is not auto-failed. Auto-approval still uses the conservative P3-7 figure (open BUYs subtracted). |
| P3-48 | Supervisory check timing and scope. | Called before the money transaction (adapter rule), timeout `SUPERVISORY_TIMEOUT_MS` (default 3 s, operational env, not a setting); any error / timeout = UNKNOWN. Checked on desk approve, on submit (used only if the order auto-approves) and before the sweeper's `auto_approve_in_tolerance`. Not checked on reject / expire. A MANUAL_REVIEW order approved while the check is still UNKNOWN goes back to MANUAL_REVIEW (no override). No automatic retry. What the real regulator API returns / needs (Q8) is unknown. |
| P3-49 | `trading.supervisory_enabled` change path. | Seeded `false`, `affects_money = true`, so turning it on goes through `UPDATE_SETTING_MONEY` (maker-checker). |
| P3-50 | Customer "risk flag" (brief §9). | New `customer_trade_watch` list (migration 008): watched customers trade but never auto-approve (`CUSTOMER_WATCH`). Set / cleared by `POST /v1/staff/customers/:id/watch` with `manage_block_customers`, audited. No admin UI yet; monitoring rules (brief §12) do not feed it yet. |
| P3-51 | AdminOrders scope. | Filters: tab bucket (desk / completed / not done / manual review), asset, side, Tehran day range (`yyyy-mm-dd`, Gregorian input — no Jalali picker yet), `SG-` code or customer / order id; 50 per page; KPI tiles are for the filtered set (not strictly "today"); export is CSV (labelled «خروجی اکسل», UTF-8 BOM, first 5,000 rows). The order's request idempotency key (shown on AdminOrderDetail) is not linked to the order row and is not displayed. The receipt print / correction buttons are not built. |
| P3-52 | AdminDashboard scope. | Queue counts (desk, manual review, deposits, withdrawals, KYC, second approvals), market status + kills, gold / coin coverage (`vault ÷ customer liabilities`), sell capacity, free liquidity (`operating_bank`), today's order count / completed value. Charts, hedge position band, delivery / support queues are later phases. The emergency-stop link opens AdminMarket. |
| P3-53 | SSE transport. | See ADR 0008: in-process bus fed by polling committed rows (≤ ~0.5 s lag), customer events carry order id + customer-safe status only, staff events carry order id + transition name; streams close after 15 min; clients use `fetch` streaming (device / CSRF headers) and keep polling as fallback. |
| P3-54 | Home price strip. | Shows the published BUY price per instrument with the 24 h change, tapping opens the buy flow; a stale price shows «در حال به‌روزرسانی قیمت» (PROVISIONAL). PriceDetail pages (`/prices/gold`, `/prices/coin`) are not built. |

## Phase 4 — locked decisions (from `docs/specs/PHASE_4_PLAN.md`, slice 1; owner may still override)

| # | Topic | Locked decision | Where implemented |
|---|---|---|---|
| P4-1 | Vault truth for sell capacity | Physical T = assayed pieces (gold: purity + assay code) / sealed coin batches in `FREE` or `RESERVED_DELIVERY`; one SQL definition, view `inventory_backing_totals`. Once any piece of a unit has reached the safe, `sellCapacity` uses **min(piece-backed T, ledger vault)** (never overstates either source); before any piece exists it keeps the Phase 3 ledger-vault source. Every FREE intake posts Dr `vault_gold`/`vault_coin` / Cr `capital` (type `INVENTORY_INTAKE`) for exactly the piece eq750 / coin count, so the two stay equal. | migration 009; `sell-capacity.ts` (`physicalT`); `InventoryService.intake/receive` |
| P4-2 | Assay rounding (Q10) | `eq750 = floor(weightMg × purity‰ / 750)` via `@sharghi/money.to750EquivalentMg`; also a DB CHECK. The design's 97.461 g for 98.115 g @ 745 is display noise (floor gives 97.460). | `domain/piece.ts` (`pieceEq750`); `inventory_pieces_eq750` CHECK |
| P4-3 | Who opens the safe / confirms | Existing permission code is **`open_safe`** (the plan says `open_the_safe`); migration 009 also grants it to GENERAL_MANAGER. Opener (`open_safe`) requests; a **different** signed-in person holding `open_safe` or `second_approval_money_price` confirms → OPEN. Intake / receive / count start must run in an OPEN session of the matching purpose by one of its two named people. DB CHECK opener ≠ confirmer (safe) and starter ≠ confirmer (count). | `SafeAccessService`; `domain/safe.ts`; migration 009 |
| P4-4 | Count discrepancy | A COMPLETED count with a non-zero gold or coin difference opens one `reconciliation_items` row per unit (`COUNT_DIFF`, signed counted − system); the ledger is never adjusted by a count. While any `COUNT_DIFF` is OPEN, auto-approval is off (risk flag `COUNT_OPEN_DIFF`, orders go to the desk). A general manager may waive it with a note (`POST /v1/staff/vault-counts/reconciliation/:id/waive`); P5 night close will resolve with a correcting journal. | `VaultCountService`; `hasOpenCountDiff`; `evaluateAutoApproval` |

## Phase 4 — assumptions made while building slice 1 (please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P4-13 | IN_TRANSIT and backing. | The plan's backing rule lists IN_TRANSIT, P4-1 lists only FREE + RESERVED_*; we follow P4-1 (metal not in the safe has no vault journal yet, so counting it would break ledger ↔ pieces). IN_TRANSIT gold is registered without a journal; `receive` (weighed + assayed in an INTAKE session) moves it to FREE and posts the journal for the actual eq750. |
| P4-14 | Intake credit account. | Slice 1 credits `capital` (opening / owner stock). Hedge deliveries (slice 3) will credit counterparty gold payable / receivable instead. |
| P4-15 | Count flow. | Starter records counted gold (mg eq750) and coins in an OPEN COUNT session → `AWAITING_CONFIRM`; another person confirms → `COMPLETED`, snapshotting system T (pieces) and ledger vault under both capacity guards. One count in progress at a time. `OPEN` state and `vault_count_lines` exist for per-piece ticking but no API drives them yet. Counting is not blind (the confirmer sees the starter's figures). |
| P4-16 | Safe session lifetime. | No timeout: a session stays OPEN until closed; several sessions may be open at once. Closing an unconfirmed request cancels it. Either named person or any `open_safe` holder may close. |
| P4-17 | Reserve / deliver / convert. | `reserve` / `unreserve` are stub endpoints (delivery id is a free UUID until Phase 6) with no ledger effect; `deliver` and `convert` exist in the state machine and DB guard only (P4-11, Phase 6). Stock weight / assay are frozen by trigger once a piece leaves IN_TRANSIT. |
| P4-18 | Piece codes. | `P-/B-/C-/H-` + zero-padded per-prefix counter (`inventory_code_counters`, gapless under row lock), starting at 0001 — not continuing the design's sample numbers. |
| P4-19 | Dev seed. | `db:seed-dev` inserts sample assayed pieces (design rows + one balancing melted piece) whose eq750 sum equals the 1,000 g dev vault and a 100-coin sealed batch, as opening stock for the existing `DEV_VAULT_FUNDING` journal (no extra journal), plus one H- piece in transit. |
| P4-20 | AdminTreasury copy and inputs. | Design labels verbatim; safe / count / intake form copy marked PROVISIONAL. Weights are entered as integer mg (no client-side eq750 preview: rounding stays server-side). Grams display without thousands separators (existing formatter). Hedge-linked rows, "سفارش ساخت شمش" and the toast are not built. |

## Phase 4 — assumptions made while building slices 2–4 (counterparties, hedging, allocations / proposal; please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| P4-21 | Permission for counterparty / hedge work. | The plan's `trade_with_counterparties` is the seeded **`trade_counterparties`** (GM, DESK, TREASURY). It submits `SUSPEND_COUNTERPARTY` / `UPDATE_COUNTERPARTY_CREDIT` and creates trades, pays / receives cash legs, allocates and accepts proposals. Gold legs need **`open_safe`** (they run inside a dual-control safe session). Read endpoints need `view_dashboard_reports`. Checker for both approval types is the global `second_approval_money_price`. |
| P4-22 | Counterparty lot unit and type. | `WHOLESALE` / `MELT_ASSAY` trade mg of 750-eq gold; `COIN` trades whole Emami coins (DB CHECK). Coin dealers have no weight tolerance. |
| P4-23 | Settlement terms shape. | `{ mode: PREPAY | DVP | PAY_AFTER_DELIVERY, settlementDays, feePpm }`. `mode` is informational only: the cash and gold legs may complete in either order whatever the mode. `settlementDays` sets `settlement_due_at = now() + days` (calendar days, DB clock; no business-day calendar). `feePpm` is the counterparty fee on the notional, applied with the customer-quote rounding seen from the company (BUY pays gross↑ + fee↑, SELL receives gross↓ − fee↑) via `@sharghi/money.hedgeAmounts`. |
| P4-24 | Initial credit limit. | A new counterparty starts at credit limit 0; a limit given on create is submitted as an `UPDATE_COUNTERPARTY_CREDIT` approval in the same transaction (brief: credit changes need second approval). The DB guard refuses any `credit_limit_irr` change, or move into / out of `SUSPENDED`, without a matching approval request id. |
| P4-25 | Credit usage. | `credit_used_irr` = Σ cash-leg total of the counterparty's **OPEN** hedge trades (both sides). Added on create, released when the trade leaves OPEN (SETTLED, DISCREPANCY or CANCELLED). Create refuses `CREDIT_LIMIT_EXCEEDED` when total > limit − used. Lowering a limit below current use is allowed (blocks new trades only). |
| P4-26 | LIMITED status. | Direct edit (no approval) with a reason. LIMITED counterparties can still take manual trades but are **not eligible in proposals**. SUSPENDED takes no new trades; open trades still settle. |
| P4-27 | Score (P4-12) inputs. | Tunables in setting `counterparties.score` (`fillWeightPpm 500000, delayWeightPpm 300000, assayWeightPpm 200000, maxDelayHours 72, maxAssayDiffRatePpm 100000`); score = floor(100 × Σ wᵢxᵢ ÷ Σwᵢ). Metrics derive from terminal hedge trades: fill rate = (SETTLED + DISCREPANCY) ÷ (those + CANCELLED); delay = mean whole hours delivered after `settlement_due_at` (early = 0); assay rate = gold legs beyond tolerance ÷ delivered legs. Until a counterparty has a terminal trade, the track record entered on create is used (default 100% fill, 0 delay, 0 assay → 100). Recomputed on every leg completion / cancel and via `POST …/score/refresh`. Design scores (84, 96…) do not reproduce from the design metrics with these weights. |
| P4-28 | Hedge ledger shape. | Trade open posts the commitment (BUY: Dr `counterparty_gold_receivable` / Cr `trading_position_<metal>`, Dr `trading_position_irr` / Cr `counterparty_cash_payable`; SELL mirrored). Cash leg settles the cash receivable / payable against `operating_bank`. Gold leg: vault moves by the weighed amount, receivable / payable clears the expected amount, the difference goes to `trading_position_<metal>` and (beyond tolerance) an `ASSAY_DIFF` reconciliation item records it for Rial settlement (slice 6). Migration 011 seeds the six counterparty accounts (kinds already allowed by 002). SELL gold delivery enforces coverage (vault ≥ customer liabilities) and refuses `INSUFFICIENT_CAPACITY`. |
| P4-29 | Weight tolerance. | `tolerance = floor(quantity × weight_tolerance_mg_per_100g ÷ 100,000)` (`@sharghi/money.weightToleranceMg`). Within tolerance the leg is `DELIVERED` with the difference recorded and booked to the position (design «تسویه · اختلاف ۰٫۰۴»); beyond it the leg is `DISCREPANCY`. An `ASSAY_DIFF` item does **not** stop auto-approval (only `COUNT_DIFF` does, P4-4); slice 5 decides whether it should. |
| P4-30 | Gold leg pieces. | BUY delivery creates FREE pieces directly (P-/B-/C- codes, `source_hedge_leg_id`, `intake_journal_id` = the leg journal) inside an OPEN `INTAKE` session — no H- in-transit piece is registered at trade time. SELL delivery takes whole FREE pieces inside an OPEN `OUTBOUND` session: FREE → RESERVED_DELIVERY (`reserved_for_delivery_id` = gold leg id) → DELIVERED; partial pieces / cutting are not supported. |
| P4-31 | Hedge trade codes. | `H-` + the shared `H` counter in `inventory_code_counters`, so trade codes never collide with in-transit piece codes (design shows both as `H-…`). |
| P4-32 | Cancel. | Only while both legs are untouched; by a staff member with `second_approval_money_price` who is **not** the trade's creator (inline maker ≠ checker, DB CHECK); posts a linked reversal of the opening journal and releases live allocations and credit. Not routed through the approvals table. |
| P4-33 | Allocations. | Company BUY hedges customer BUY orders and SELL hedges SELL (same side, same instrument). Orders in `PENDING_REVIEW`, `CLAIMED`, `APPROVING`, `MANUAL_REVIEW` or `COMPLETED` may be allocated. Σ live allocations ≤ trade quantity and ≤ order quantity (`ALLOCATION_EXCEEDED`). Unallocate stamps `released_*` (never deletes); removing the last allocation of a trade without a purpose code requires one (`PURPOSE_CODE_REQUIRED`). Allocations do not yet feed OMS or exposure (slice 5). |
| P4-34 | Proposal inputs. | No counterparty APIs: the desk enters each counterparty's quoted price (and optionally ready volume, default its max lot) in `POST /v1/staff/hedging/proposal`, a read-only call. Ranking: effective price after fee (exact), ready volume, settlement days, credit headroom, score, then id. Eligible = ACTIVE, matching unit, min lot ≤ min(volume, max lot) and credit allows ≥ min lot. Greedy split down the ranking, each line capped by volume, max lot and credit. |
| P4-35 | Back-to-back policy (P4-6). | Suggested `BACK_TO_BACK` when gold quantity > `hedging.policy.backToBackAboveMg`, else `NET` (coins always `NET`). Accept records `hedge_proposal_decisions` (quotes, server proposal, accepted split, deviation flag) and opens one trade per line with the chosen purpose code; choosing `NET` where `BACK_TO_BACK` was suggested needs a reason (DB CHECK). What "back-to-back" changes beyond the label (e.g. mandatory allocation to the triggering orders) is open. |
| P4-36 | Exposure read model (slice 3 stub). | **Superseded by slices 5–6:** `GET /v1/staff/hedging` returns `breached` + `breachReasons`; OMS auto-approval sets `EXPOSURE_LIMIT` when breached; desk strip and dashboard expose `exposureBreached` (red banner). TradingFixture / seed-dev use a wide band so large test vaults stay in-band. |
| P4-37 | AdminHedge / AdminCounterparties scope. | Built: exposure + limits panels, proposal rank / accept, trade list with cash pay / receive and cancel, manual trade form; counterparty list by type, detail (metrics, open receivable / cash), add, lot edit, credit / suspend / reactivate as «ذخیره برای تأیید دوم». Not built in the UI yet: gold leg receive / deliver forms (API only), allocation editing, the design's exposure gauge and limit meters, full terms editor. Money figures show full Toman (no «میلیون» shorthand). |

## Phase 4 — locked after slices 5–6

| # | Question | Locked decision | Where implemented |
|---|---|---|---|
| P4-7 | Limit breach effect | Band breach (gold/coin) or hedge-book max long/short/IRR/open-hours → `breached`; OMS never auto-approves (`EXPOSURE_LIMIT`); desk/dashboard red. In-desk orders continue. | `exposure/domain/exposure.ts`; `HedgeService.overview/isBreached`; `evaluateAutoApproval`; `company.exit.test.ts` |
| P4-9 | Assay discrepancy settle | `HEDGE_DISCREPANCY_SETTLE` approval → Rial correcting journal vs `trading_result` / counterparty cash; gold leg `DISCREPANCY_SETTLED`; ASSAY_DIFF item RESOLVED. | `HedgeDiscrepancySettleHandler`; `HedgeService.settleDiscrepancy` |

## Phase 4 — assumptions while finishing slices 5–6

| # | Assumption | Interim default |
|---|---|---|
| P4-38 | Test vault vs band. | `TradingFixture.init` / wide `hedging.policy` so Phase 3 auto-approve suites stay green with a 10 kg test vault. |
| P4-39 | Hedge long/short caps. | Count only `XAU750_MG` open hedges toward maxLong/maxShort; coin hedges count only toward maxExposureToman / maxOpenHours. |
| P4-40 | Discrepancy Rial value. | `|discrepancy_qty| × price_toman` (gold: ×10/1000 for Rial); company owed when BUY short or SELL over. |

## Step 2 — worker (locked from `docs/specs/WORKER_PLAN.md`, approved 2026-11-29; owner may still override)

| # | Question | Locked decision | Where implemented |
|---|---|---|---|
| W-1 | Does an open ledger difference stop auto-approval? | **Yes**: any OPEN ledger reconciliation item (`LEDGER_BALANCE_DIFF`, `LEDGER_UNIT_IMBALANCE`, `COVERAGE_SHORTFALL`) sends every order to the desk (risk flag `LEDGER_DIFF`) until resolved (Phase 5 correcting journal) or waived by a general manager. | Slice 3 |
| W-2 | Who is alerted about a ledger difference, and how? | No alerting stack or on-duty SMS yet: error-level log + audit event + OPEN reconciliation item (dashboard in Phase 5). SMS to the on-duty manager later. | Slice 3 |
| W-3 | When does the nightly ledger verification run? | 03:00 Asia/Tehran (`jobs.ledger_verify_cron`). | Slice 3 |
| W-4 | Feed poll frequency; do prices auto-publish? (brief Q7) | Poller ships **off** (`pricing.feed_poll_seconds` = 0) until the owner sets a frequency; staff ingest / publish keep working. When on, a spike beyond `pricing.spike_ppm_per_minute` is not published and is alerted (brief §8; closes P3-16). | Slice 4 |
| W-5 | Outbox retry policy. | `outbox.max_attempts` = 10, backoff 2^n s capped at 5 min; then the event is parked (unpublished, not claimed) and logged at error. | Slice 2 |
| W-6 | SMS / push for customer notifications (P2-16). | Still out of scope: needs approved Persian copy and an SMS provider. The outbox dispatcher makes it one more consumer later. | — |

## Step 2 — assumptions made while building (please confirm)

| # | Assumption / question | Interim default |
|---|---|---|
| W-7 | What does the spike filter compare a new feed tick with? | The **last accepted** tick, at a flat `pricing.spike_ppm_per_minute` (1.5 %), not scaled by elapsed time. Scaling would let a broken feed value through after a long gap (e.g. overnight), and comparing with rejected ticks would let it creep in. Cost: after a genuine move larger than 1.5 % between polls (e.g. across a night), automatic prices stop until a staff member presses ingest (`POST /v1/staff/pricing/ingest`, unfiltered), which re-baselines. Owner to confirm, or give a rule for gaps. |
| W-8 | pg-boss schema in production. | pg-boss creates and migrates its own `pgboss` schema when the worker starts, which needs CREATE rights. Fine in development; in production either the worker's role gets them or the schema is created by the migrator role and pg-boss runs with `migrate: false`. To settle with the deployment runbook. |
| W-9 | Cron change takes effect when? | `jobs.ledger_verify_cron` is read when the worker starts; a change applies after a worker restart. |


## Phase 5 — locked (from `docs/specs/PHASE_5_PLAN.md`, approved 2026-12-02; owner may still override)

| # | Decision | Default | Where |
|---|---|---|---|
| P5-0 | Finding: customer trades change customer Rial liabilities but never move money between `customer_funds_bank` and `operating_bank`, so the segregation gap drifts with every trade (withdrawals can fail on the `≥ 0` check, P3-31 free liquidity ignores the gap, the daily segregation proof cannot pass). | Fixed by P5-1 in slice 1. | Slice 1 |
| P5-1 | Customer-funds ↔ operating transfers | Only real bank transfers are recorded: `TREASURY_TRANSFER` maker-checker, then executed with the bank tracking number. Sweep out ≤ current excess (checked at request and approval); top-up any time; recording an executed transfer is never refused; a shortfall blocks day close; a DB trigger limits which journal types may touch `customer_funds_bank`; payout returns `SEGREGATION_TOPUP_REQUIRED` instead of failing; free liquidity = `operating_bank + min(0, gap) − counterparty cash payable`. | Slice 1 |
| P5-2 | Real bank accounts | Every `company_receiving_accounts` row is a customer-funds account (`ledger_kind`); operating accounts are registered separately. Confirm you have two real accounts. | Slice 1 |
| P5-3 | Excess left in the customer-funds account at close | Allowed up to `treasury.segregation_max_excess_toman`, seed 0 (strict equality). | Slice 4 |
| P5-4 | Business day | Asia/Tehran date, closed by cutoff timestamp (Tehran midnight in production); balances snapshotted at the cutoff; nothing backdated (ADR 0010). | Slice 4 |
| P5-5 | Nightly reconciliation time | 00:30 Asia/Tehran (`jobs.reconcile_cron`), re-runnable on demand. | Slice 4 |
| P5-6 | What blocks a day close | Every OPEN item from bank, segregation, count, counterparty and ledger sources. Timing items may be carried forward with an expected date through second approval. A waived item still blocks the close. | Slice 4 |
| P5-7 | Who closes the day | `CLOSE_BUSINESS_DAY` approval; maker ≠ checker. | Slice 4 |
| P5-8 | Correcting journals | `CORRECTING_JOURNAL` approval tied to one item; lines from a template per item kind; never touches a customer account. | Slice 2 |
| P5-9 | Correcting a customer balance | Out of scope unless requested (`ADJUST_CUSTOMER_BALANCE` later). | — |
| P5-10 | Expenses and capital | Expense Dr `expenses` / Cr `operating_bank` with category and tracking number, always second approval; capital movements via approval; neither may touch `customer_funds_bank`. | Slice 2 |
| P5-11 | Finance figures | Spread = \|customer price − reference mid\| × qty; commission = `fee_revenue`; counterparty improvement from a new `reference_mid` on hedges; net before tax; gold-equivalent = net ÷ period-end mid; gold acquired = company hedge BUY legs delivered. | Slice 5 |
| P5-12 | WAC and realised result | Read model only; no `trading_result` postings until the accountant confirms. | Slice 5 |
| P5-13 | Tax reserve and VAT (Q5) | Not computed; profit-to-gold proposal disabled until a tax rate is set. | Slice 5 |
| P5-14 | Counterparty statements | Entered manually per counterparty and unit. | Slice 4 |
| P5-15 | Report export | CSV (UTF-8 with BOM); `.xlsx` needs an approved dependency. | Slice 6 |
| P5-16 | A day left unclosed | Dashboard alert only; no automatic trading stop. | Slice 7 |

## Phase 5 — assumptions made while building (please confirm)

| # | Assumption / question | Interim default | Where |
|---|---|---|---|
| P5-17 | May owners take capital out of the operating account at any time? | Only from free company cash: a `CAPITAL_MOVEMENT` withdrawal is refused (`FREE_LIQUIDITY_INSUFFICIENT`) unless the operating bank still covers any customer-funds shortfall and hedge cash payable afterwards. Checked at request and again at approval. The treasury floor `freeLiquidityToman` is **not** applied to capital withdrawals; say if it should be. | Slice 2 |
| P5-18 | How is a vault count difference corrected? A `COUNT_DIFF` is counted − piece records, so the fix must change the piece records (which piece is short, re-weighed, or written off) as well as the ledger vault. No piece write-off or re-weigh transition exists yet. | **Open — needs your rule.** Until then a `COUNT_DIFF` stays OPEN (auto-approval off) or is waived by a general manager as today; correcting journals arrive in slice 4 for bank cases first. Proposed: one approved correction names the pieces to adjust (new weight, or written off as lost) whose total equals the difference, and posts vault ↔ company trading position for the same amount, so count, pieces and ledger agree again. | Slice 4 |
| P5-19 | One bank tracking number per company movement. | Treasury transfers, expenses, capital movements and withdrawal payouts may never share a tracking number at the same bank. Enforced by the database: every recorded reference is registered by trigger in `company_bank_references` (primary key bank + tracking number; migration 018). Services check the register first for a clean `DUPLICATE_TRACKING_NUMBER`, and also refuse a number used by a pending expense / capital request. Customer deposit tracking numbers (the customer's bank) are separate. Since slice 3 hedge cash legs settled with a tracking number are registered too. | Slice 2 |
| P5-20 | How are bank statement lines matched to company movements? | **Only by bank tracking number**, never by amount or date alone. A line matches the one movement that carries its tracking number (P5-19 register at the line's bank, or a transfer received on this account), names this real account (or any account of its kind, for payouts and deposits), and whose journal moved that ledger bank account by exactly the line's amount in the line's direction. Otherwise the line stays unmatched with a reason (no movement, not posted, other account, direction, amount, ambiguous, already matched). Consequences: (a) statement lines are unique per **account** and tracking number (was per bank), because a transfer between two accounts at one bank shows the same number on both statements; (b) a transfer between banks matches on the receiving side only if the receiving bank reports the sender's number, otherwise it needs a manual match (slice 4); (c) the hedge cash leg tracking number is **optional** at settle, so existing screens keep working, and a leg settled without one needs a manual match. Statement file format: our v2 fixture (`direction` column) until the bank's real export is known (P2-4). | Slice 3 |
| P5-21 | What must be present for a day to reconcile? | (a) **Statements of every active company account covering the whole day**; a gap opens `BANK_STATEMENT_MISSING`. (b) **A completed vault count dated that day**, except on days marked `HOLIDAY` in the market calendar; if the shop does not count on Fridays, mark them as holidays or tell us the rule. (c) The bank balance proof is per ledger kind (customer funds, operating), because the ledger does not record which real account a payment used; every account of one kind must start its statements at the same go-live point. (d) Open ledger findings and inventory differences created before the cutoff block the day, as P5-6 says. | Slice 4a |
| P5-22 | How long may a timing item be carried forward? | Only bank timing items (an unmatched statement line or bank journal) may be carried. Each needs a `CARRY_FORWARD_CASE` second approval, a note, and an expected date at most `reconciliation.carry_forward_max_days` (seed **3**, covering a Paya cycle over a weekend) after its business date. It may be carried again within the same limit. A carried case does not block its own day. It blocks the close of any day on or after its expected date while it is still unmatched. | Slice 4b |
| P5-23 | May a day close while an earlier day is still open? | **No.** A day closes only after every earlier business day has closed, so "closed up to D" means everything up to D is proven. | Slice 4b |
| P5-24 | How is a past day's segregation case settled? Its gap is fixed at the cutoff, so a later top-up cannot change it. | Finance names an executed treasury transfer recorded after that day's cutoff. A top-up must be at least the shortfall. A sweep must be at least the excess above `treasury.segregation_max_excess_toman`. The case is resolved by that person and audited; later re-runs keep it resolved while the gap is unchanged. | Slice 4b |
| P5-25 | Which bank differences may a correcting journal fix, and against what? | An unmatched statement line, and a bank balance difference (mostly the opening difference at go-live). Money the bank shows **in** that we cannot place: Dr bank / Cr `suspense`. Money the bank shows **out**: Dr `expenses` (bank fees and charges) or Dr `suspense` (clearing an earlier unknown credit) / Cr bank. This applies to the customer-funds account too; a fee taken there leaves a shortfall that needs a top-up. Bank journals with no line (e.g. a payout the bank never made) are not corrected this way: they are carried forward, matched, or reversed. | Slice 4b |
| P5-26 | Counterparty statements: what is compared, and when is one due? | Each counterparty's balance at the cutoff is **derived from the ledger**: the counterparty accounts moved by journals of its hedge trades (open, cash and gold legs, discrepancy settlement, cancellation). It is kept per unit (Rial and the counterparty's metal unit) and is positive when the counterparty owes us. Finance enters the balance the counterparty states for a business day, per unit, in the same sign; a typo is fixed by entering a new revision, and every revision is kept and audited. A statement is **due for every unit with a non-zero derived balance**; a missing one opens `COUNTERPARTY_STATEMENT_MISSING`. Stated − derived ≠ 0 opens `COUNTERPARTY_DIFF`. A difference is a timing item that may be carried forward (P5-22); a carried difference of an earlier day resolves when a later day finds that counterparty and unit in agreement. If the counterparties together do not add up to the company counterparty accounts (a journal without a hedge trade), that opens `COUNTERPARTY_DIFF` under `unattributed`. Tell us if some counterparties only send statements weekly. | Slice 4c |
| P5-27 | Finding: a settled assay discrepancy (`HEDGE_DISCREPANCY_SETTLE`, P4-9) leaves a Rial receivable or payable with the counterparty that no payment record can clear: cash legs pay only the trade total. | Counterparty statements show it as owed until a payment path exists. Proposed for a later slice: a discrepancy payment (PAY / RECEIVE with bank tracking number) on the trade, posted like a cash leg. | Open |
| P5-28 | Finance figures: details P5-11 leaves open | (a) **Spread and counterparty improvement are signed**, not absolute: a fill worse than the mid lowers income instead of being counted as income. Spread = notional at the locked price − notional at the reference mid (BUY), or the reverse (SELL), rounded exactly like the order. Improvement is mirrored for hedges. (b) **Counterparty fees** (the fee on each hedge trade) are shown on their own and **not** subtracted from the net, because P5-11 does not list them; say if they belong in the net. (c) A period runs from Tehran midnight of its first day to Tehran midnight after its last day; income and expenses count by the time their journal posted. (d) Bank charges booked by correcting journals (P5-25) count as expenses, shown apart from the expense categories. (e) Hedge trades made before migration 023 have no reference mid and add no improvement; their count is shown. (f) Gold acquired counts delivered gold legs of company-purpose hedge BUYs (`BAND_REBALANCE`, `OTHER`), not `B2B_FILL`, which covers customer orders. (g) Company-owned gold = vault gold − customer gold liabilities, at the start and the end of the period. | Slice 5a |
| P5-29 | Weighted average cost (P5-12): what is replayed, and how? | A read model in the finance view (`wac`), never posted to `trading_result`. (a) **What the company holds** is its trading position plus owners' metal (`capital` in gold or coins), per unit. A hedge counts when it opens, not when it is delivered, so undelivered hedge gold is part of the position. (b) **Owners' metal** (vault intake, Dr vault / Cr capital) has no Rial cost; it is valued at the mid published at that moment. Metal brought in before any mid was published is valued at 0 and counted. When owners' metal leaves, it leaves at the average and realises nothing. (c) **Costs and proceeds** are the Rial the trading position moved: customer orders at their notional (the commission stays in `fee_revenue`); hedge trades at their total, **including the counterparty fee**, so the fee becomes part of the cost of the metal. (d) A delivered weight above or below the trade moves metal at zero Rial. A settled assay difference (P4-9) counts as realised on that trade's metal. (e) A sale realises its proceeds less the average cost of what it releases (half away from zero; the remainder stays in the basis). A short position averages what it was paid, and a trade that crosses zero closes the old position and opens the rest at its own price. (f) A reversed journal and its reversal are both left out, so a later reversal can change an earlier period's figure. (g) The figures shown are the position, basis, average cost, realised in the period and to date, and the value at the period-end mid less the basis (unrealised). Please have your accountant confirm (b), (c) and (f) before any posting. | Slice 5b |
