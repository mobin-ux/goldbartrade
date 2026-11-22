# Threat model — payments: deposits, withdrawals, statement import (STRIDE)

Scope: `deposits`, `bank_statement_rows`, `withdrawals`, `payout_batches`, `customer_step_up_challenges`,
`company_receiving_accounts`; `DepositService`, `StatementImportService`, `WithdrawalService`, `WalletService`.
Code: `apps/api/src/modules/customer-access/payments/`, `db/migrations/004_customer_access.sql`. Target: ASVS 5.0 L3
(money-moving customer and admin actions).

Trust boundaries: customer browser ↔ `/v1/deposits|withdrawals`; staff browser ↔ `/v1/staff/deposits|withdrawals`;
API ↔ card/IBAN inquiry adapter and bank-statement parser (ports); use case ↔ ledger (one transaction).

Money movements (all through `LedgerService` in the use-case transaction):

| Event | Journal |
|---|---|
| Deposit APPROVED | debit `customer_funds_bank` / credit customer `available` (IRR) — amount = matched statement row |
| Withdrawal requested | `available` → `reserved_withdrawal` (hold) |
| Withdrawal PAID | debit customer `reserved_withdrawal` / credit `customer_funds_bank` |
| Withdrawal RETURNED / CANCELLED | `reserved_withdrawal` → `available` (release) |

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | Deposit "from" someone else's card (third-party funding, laundering) | Source card must be one of the customer's VERIFIED cards; ownership is re-checked through `CardIbanInquiryPort` after submit; the paying card on the bank statement is matched by blind index and, if different, inquired too. Any `mismatch` → `REJECTED / CARD_OWNER_MISMATCH` with `refund_to_masked`; `unknown` keeps the deposit in review (never assumed) | Refund execution is manual (no refund workflow yet) |
| S | Withdrawal by a stolen session | SMS step-up per request (`POST /v1/withdrawals/otp`), code HMAC-hashed, TTL/attempt limits from settings, single use, and **bound to amount + IBAN** (`context_hash`); payout only to the customer's own VERIFIED IBAN | WebAuthn step-up later; device-binding is optional per session |
| **T**ampering | Customer inflates the deposit amount | The customer amount is only a claim; matching requires an equal statement amount, and the journal uses the statement amount. `AMOUNT_MISMATCH` blocks approval | — |
| T | Same bank transfer credited twice | `UNIQUE (bank_code, tracking_number)` on **both** `deposits` and `bank_statement_rows`; `bank_statement_rows.matched_deposit_id` and `deposits.statement_row_id` are unique; statement rows are immutable except a one-time link (trigger) | Locked: a rejected deposit's tracking number cannot be re-submitted (P2-5) |
| T | Same payout reported twice | `UNIQUE (paid_bank_code, paid_tracking_number)` on withdrawals | — |
| T | Approval without evidence | `CHECK` `deposits_approved_ck`: APPROVED requires journal, matched statement row, card PASS and approver; journal only on APPROVED | — |
| **R**epudiation | "I never approved / paid that" | Every transition writes an audit row (actor, before/after state, IP, UA) in the same transaction; journals carry actor + causation | — |
| R | Disputed statement contents | Rows are evidence: no DELETE/TRUNCATE; import audited with counts; idempotent import by key | Store the raw file hash per import |
| **I**nformation disclosure | Card/IBAN numbers in DB, logs, idempotency store | Stored as `enc:` AES-256-GCM + HMAC blind index + masked copy; API returns masked values only; payout CSV (contains IBANs) is served by `GET` (never stored in `idempotency_keys`) to `pay_withdrawals` staff and every download is audited; audit rows carry ids/amounts only | Envelope keys / KMS rotation (Phase 7) |
| I | Reading another customer's deposit/withdrawal | Every customer query is scoped by the session customer id in the service (`getForCustomer(customerId, id)`); exit test asserts 404 cross-customer | — |
| **D**enial of service | SMS pumping via step-up | Step-up cooldown per customer (`security.otp_resend_cooldown_seconds`), advisory lock per customer, pre-checks (amount, IBAN, limit, balance) before any SMS | Global rate limits at the edge (Phase 7) |
| D | Huge statement uploads | `statementImportSchema` caps CSV at 500 kB; strict parser rejects malformed lines | — |
| **E**levation of privilege | One person approves a large deposit / pays a large withdrawal alone | Above `payments.single_approver_cap_toman` a deposit goes `FIRST_APPROVED` and a withdrawal `SECOND_APPROVAL`; the second actor must differ (service check + `CHECK` constraints `deposits_two_person`, `withdrawals_two_person`) and hold `second_approval_money_price` | — |
| E | Replay of a money request | `Idempotency-Key` on every mutating endpoint; same key + same body → stored response, different body → 422; exit test proves no second hold/journal | — |
| E | Staff without permission acting | `StaffGuard` deny-by-default; `approve_deposits` for deposits/statements, `pay_withdrawals` for withdrawals | — |
| E | Withdrawing freshly deposited funds without trading (laundering) | `payments.deposit_withdraw_no_trade_rule` (seed `manual_review`) puts such withdrawals `ON_HOLD` until staff release | Trades arrive in Phase 3 (journals with `causation_type = 'order'` count as trading) |

## Reconciliation

`WalletService.customerFundsReconciliation()` / `GET /v1/staff/deposits/reconciliation` proves
`customer_funds_bank == Σ customer IRR liabilities`. The exit test also asserts `ledger_verify_balances()` is empty and
`ledger_unit_sums()` is zero after every scenario.
