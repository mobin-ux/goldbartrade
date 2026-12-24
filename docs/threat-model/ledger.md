# Threat model — ledger (STRIDE)

Scope: `ledger_accounts`, `ledger_journals`, `ledger_entries`, `ledger_account_balances`, the
`LedgerService`, holds and reversals. Code: `apps/api/src/modules/money-core/ledger/`, `db/migrations/002_ledger.sql`.
Target: ASVS 5.0 L3.

Trust boundaries: use case (caller transaction) ↔ `LedgerService`; application role ↔ PostgreSQL.

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | A caller claims to be another actor on a journal | Actor type/id are recorded on every journal; HTTP callers derive the actor from the session, never from the body | Per-use-case review as endpoints land |
| **T**ampering | Edit or delete history | Triggers reject `UPDATE`/`DELETE`/`TRUNCATE` on journals and entries for **every** role; the app role only has `INSERT, SELECT` there; corrections are reversing journals via `REVERSE_JOURNAL` (second approval) and a journal can be reversed once (unique index) | A superuser can disable triggers — covered by DB access control, WAL archive and the nightly balance check |
| T | A customer's balance is changed by hand (P6-65) | `ADJUST_CUSTOMER_BALANCE` request with a reason, needs `second_approval_money_price` and the two-person rule; one balanced journal (`WALLET_ADJUSTMENT`) and one append-only `wallet_adjustments` row in the same transaction; never below zero, never held amounts, metal only up to what the vault holds beyond customers' metal; the customer is notified and sees it in the transactions | Toman added this way has no bank money behind it until the company transfers it; the segregation shortfall on the dashboard shows it. No upper limit yet |
| T | Unbalanced journal / wrong unit | Domain validation plus **deferred constraint triggers** (per-unit balance at commit, ≥1 entry) and a composite FK forcing entry unit = account unit | — |
| T | Cached balance drifts from entries | Balances are written **only** by a `SECURITY DEFINER` trigger on `ledger_entries`; the app role has `SELECT` and column-level `UPDATE (updated_at)` (needed for `FOR UPDATE`) — it cannot set a balance; `ledger_verify_balances()` / `LedgerService.verifyBalances()` for the nightly job | Nightly job wiring (Phase 5) |
| T | Negative customer balance | `CHECK (can_go_negative OR balance >= 0)` on balances, plus a typed pre-check (`InsufficientFundsError`) | — |
| **R**epudiation | "That transfer never happened" | Append-only journals with actor, causation, idempotency key, human number | Link to audit events at use-case level |
| **I**nformation disclosure | Customer balances leaking across customers | Ledger API is account-id based; use cases must scope account lookup by session customer id (`getCustomerAccountId(customerId, …)`) | Cross-customer negative tests per endpoint (Phase 2+) |
| **D**enial of service | Lock contention / deadlocks | Accounts locked `FOR UPDATE` in ascending id order inside one transaction; bounded retry on `40001`/`40P01`; verified with a 40-way opposing-direction contention test | Load test (Phase 7) |
| **E**levation of privilege | Replayed or double-applied money movement | Idempotency key unique per journal; replay with a different body → `LEDGER_IDEMPOTENCY_CONFLICT`; concurrent hold→complete vs hold→release proven to have exactly one winner | — |
| E | Customer liabilities exceed vault gold/coin | `enforceCoverage` posts under a per-unit advisory lock and fails with `CoverageBreachError` when vault < customer liabilities | Flip to mandatory for every gold/coin journal when inventory lands (Phase 3/4) |

## Conventions worth knowing

- `balance = Σ(entries on the account's normal side) − Σ(other side)`; customer accounts are credit-normal; banks and vaults debit-normal; `trading_position_*` are credit-normal signed positions that may go negative.
- No application code calls external systems inside `postJournal`.
