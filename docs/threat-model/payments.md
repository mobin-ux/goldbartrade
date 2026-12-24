# Threat model — payments: deposits, withdrawals, statement import (STRIDE)

Scope: `deposits`, `bank_statement_rows`, `bank_file_imports`, `withdrawals`, `payout_batches`, `customer_step_up_challenges`,
`company_receiving_accounts`; `DepositService`, `StatementImportService`, `BankFileService`, `BankLineService`, `WithdrawalService`, `WalletService`.
Code: `apps/api/src/modules/customer-access/payments/`, `db/migrations/004_customer_access.sql`, `035_bank_files.sql`. Target: ASVS 5.0 L3
(money-moving customer and admin actions).

Trust boundaries: customer browser ↔ `/v1/deposits|withdrawals`; staff browser ↔ `/v1/staff/deposits|withdrawals`;
API ↔ card/IBAN inquiry adapter and bank-statement parser (ports); **staff member ↔ bank evidence**: without a bank API the file or the typed line comes through a person; use case ↔ ledger (one transaction).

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
| T | Same bank transfer credited twice | `bank_statement_rows` is unique on `(bank_code, tracking_number)` and `deposits` on the same pair among deposits that count (a correctable rejection frees it, P6-56); `bank_statement_rows.matched_deposit_id` and `deposits.statement_row_id` are unique; statement rows are immutable except a one-time link (trigger) | A line is released only from a REJECTED deposit that no longer points to it (trigger); never after a credit |
| T | Staff invent a bank line to credit a customer | A typed line must equal the receipt; who recorded it is stored and can never be changed (`deposits_bank_line_guard`), audited, and shown to every reviewer; above the single-approver cap two different people approve; the approver needs `second_approval_money_price` | **Accepted by the owner (P6-55):** up to the cap one person can check mobile banking and approve alone, so a dishonest staff member could credit a customer without a second look. The evening balance (P6-63) shows it: an invented credit makes the recorded lines exceed the bank balance, and the day cannot be balanced or closed with it. This holds only if the balance entered is the real one, so whoever approves the close must look at mobile banking themselves |
| T | Staff edit the bank's file before upload | The file's SHA-256, columns, counts and uploader are stored and audited; a file that disagrees with a recorded line changes nothing and lists the conflict | The uploader may approve up to the cap (P6-57, the owner's choice): one person can edit a file and credit it |
| T | One transfer credited under two numbers (mistyped by hand, then real in the file) | Warning on the second receipt when a typed line of the same amount and account is within an hour of it (a day for the same customer); hand links show both numbers | A warning, not a block (P6-58); the evening balance (P6-63) then shows one credit too many, and a day already recorded refuses a new typed line (`BANK_DAY_RECORDED`) |
| T | A wrong column or Toman read as Rial | Amounts must equal the receipt to the Rial; unreadable dates, amounts or directions stop the whole file with the row number; the preview shows total and sample before anything is stored | — |
| T | Same payout reported twice | `UNIQUE (paid_bank_code, paid_tracking_number)` on withdrawals | — |
| T | Approval without evidence | `CHECK` `deposits_approved_ck`: APPROVED requires journal, card PASS, approver and either the matched statement row or `WAIVED` with `bank_waived_by`; journal only on APPROVED | See the next row |
| T | Money credited for a transfer that never came: approval without a bank record (P6-66) | Must be asked for explicitly (`withoutBankRecord`), needs `second_approval_money_price`, keeps the payer check, is refused when the bank contradicts it, and is audited with the approver's name (`deposit.bank_waived`). A trigger keeps a waived receipt from taking any line but its own. Until the bank line is found the reconciliation of that day shows the movement as missing at the bank | **Accepted by the owner:** a false receipt can be credited and spent before the day is reconciled |
| **R**epudiation | "I never approved / paid that" | Every transition writes an audit row (actor, before/after state, IP, UA) in the same transaction; journals carry actor + causation | — |
| R | Disputed statement contents | Rows are evidence: no DELETE/TRUNCATE; import audited with counts; idempotent import by key; bank files are kept as their SHA-256 (`bank_file_imports`) | The file itself is not kept |
| I | Payer card numbers in an uploaded file | The preview is returned to `approve_deposits` staff and stored nowhere; the import's idempotency record holds the file hash, not the file | — |
| **I**nformation disclosure | Card/IBAN numbers in DB, logs, idempotency store | Stored as `enc:` AES-256-GCM + HMAC blind index + masked copy; API returns masked values only; payout CSV (contains IBANs) is served by `GET` (never stored in `idempotency_keys`) to `pay_withdrawals` staff and every download is audited; audit rows carry ids/amounts only | Envelope keys / KMS rotation (Phase 7) |
| I | Reading another customer's deposit/withdrawal | Every customer query is scoped by the session customer id in the service (`getForCustomer(customerId, id)`); exit test asserts 404 cross-customer | — |
| **D**enial of service | SMS pumping via step-up | Step-up cooldown per customer (`security.otp_resend_cooldown_seconds`), advisory lock per customer, pre-checks (amount, IBAN, limit, balance) before any SMS | Global rate limits at the edge (Phase 7) |
| D | Huge or hostile uploads | Larger bodies only on the three statement routes; 4 MiB per file, 20,000 rows, 60 columns; unpacking stops at a fixed size (zip bomb test); own reader with no macros, formulas or external entities | Reading runs in the API process |
| **E**levation of privilege | One person approves a large deposit / pays a large withdrawal alone | Above `payments.single_approver_cap_toman` a deposit goes `FIRST_APPROVED` and a withdrawal `SECOND_APPROVAL`; the second actor must differ (service check + triggers `deposits_two_person`, `withdrawals_two_person`), unless the general manager has turned the two-person rule off (P1-15) and hold `second_approval_money_price` | — |
| E | Replay of a money request | `Idempotency-Key` on every mutating endpoint; same key + same body → stored response, different body → 422; exit test proves no second hold/journal | — |
| E | Staff without permission acting | `StaffGuard` deny-by-default; `approve_deposits` for deposits/statements, `pay_withdrawals` for withdrawals | — |
| E | Withdrawing freshly deposited funds without trading (laundering) | `payments.deposit_withdraw_no_trade_rule` (seed `manual_review`) puts such withdrawals `ON_HOLD` until staff release | Trades arrive in Phase 3 (journals with `causation_type = 'order'` count as trading) |

## Reconciliation

`WalletService.customerFundsReconciliation()` / `GET /v1/staff/deposits/reconciliation` proves
`customer_funds_bank == Σ customer IRR liabilities`. The exit test also asserts `ledger_verify_balances()` is empty and
`ledger_unit_sums()` is zero after every scenario.
