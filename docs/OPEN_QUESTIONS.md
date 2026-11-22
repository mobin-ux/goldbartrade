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
| P2-16 | Customer notifications delivery | Outbox consumer is a stub drained on `GET /v1/notifications` until the worker dispatcher exists; no SMS/push for these events yet. |
| P2-17 | Payout bank code for `paid_tracking_number` uniqueness | The first active company receiving account's bank code (single customer-funds account assumed). |
