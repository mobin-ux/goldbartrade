# ADR 0010 — A business day is closed by cutoff timestamp, from balances snapshotted at the cutoff

## Status

Accepted — Phase 5 slice 4a (P5-4, P5-5, P5-6)

## Context

The brief requires a daily proof that the ledger agrees with the banks, the vault and the
counterparties, and a day close with second approval. Three facts constrain how "a day" is defined:

1. **The ledger is append-only and never backdated.** A correction found on Tuesday for Monday is
   posted on Tuesday. So "Monday's balance" cannot mean "the balance after every Monday
   correction"; it must be a fixed point in time.
2. **Postings never stop.** Customers trade around the clock (subject to the market calendar), and
   the nightly job runs while new journals arrive. Reading live balances at 00:30 would include
   00:00–00:30 activity.
3. **Bank statements and counts do not follow the ledger's clock.** A payout made at 23:59 may appear
   on the next day's statement; an expense paid at 23:50 may be approved at 08:00.

## Decision

- **A business day `D` is the Asia/Tehran calendar date.** Its window is `[cutoff_from, cutoff_to)`,
  Tehran midnight to Tehran midnight, stored on the `business_days` row when the day is first
  reconciled. Windows of different days never overlap (database trigger). Tests and the simulated
  month insert rows with captured cutoffs; nothing in the API lets staff choose a cutoff.
- **Balances at the cutoff are snapshotted** into `ledger_daily_balances` (insert-only): for every
  account, the sum of its entries created before `cutoff_to`, signed by its normal side. The run
  checks each snapshot against `live cached balance − entries at or after the cutoff`; a difference,
  or a re-run computing a different figure than the stored one, opens a `LEDGER_SNAPSHOT_DIFF` case.
- **A day is reconciled only after the cutoff has settled**: `reconciliation.cutoff_settle_seconds`
  (default 300) after `cutoff_to`, so a transaction that started before midnight has committed
  before anything reads the window. The nightly job runs at `jobs.reconcile_cron` (00:30 Tehran) for
  the day just ended, then re-runs earlier days that are still `OPEN`.
- **Everything the run finds becomes a case of that day** (`reconciliation_cases`), at most one open
  case per problem, never duplicated by a re-run. A case the run no longer finds (a line matched
  since, a statement imported since, a count completed since) is resolved by the system with the
  run that saw it gone. Figures on a case are immutable.
- **Timing differences are cases, not tolerances.** A payout on Monday's ledger whose line is on
  Tuesday's statement opens `BANK_UNMATCHED_JOURNAL` on Monday; Tuesday's import matches it and the
  next run resolves Monday's case. Nothing is netted away by date proximity.
- **The bank balance proof is level-based.** For each bank ledger kind, at the cutoff:
  `statement balance − ledger balance − unmatched lines + unmatched journals` must be zero, where the
  journal side starts at the kind's first statement (the go-live opening balance explains earlier
  history). Any remainder is unexplained and opens `BANK_BALANCE_DIFF`; a gap between statements
  shows up here because the missing lines are in the bank's balance but in no line.
- **Day states:** `OPEN → RECONCILED` when the run finds nothing that blocks (no open case of the
  day, no open ledger finding, no open inventory difference created before the cutoff);
  `RECONCILED → OPEN` when a later run finds something. `CLOSE_REQUESTED` and `CLOSED` (second
  approval) arrive in slice 4b; a `CLOSED` day is final, and later corrections belong to the day
  they are posted.

## Consequences

- Day figures are reproducible: re-running a reconciled day reads the same snapshot and gives the
  same answer, whatever was posted since.
- Corrections never rewrite history; they show up on the day they are posted, and resolve the
  earlier day's case by evidence.
- With several real accounts of one ledger kind, the balance proof is per kind, not per account: the
  ledger does not record which real account a payout used. Every account of a kind must start its
  statements at the same go-live point (P5-21).
- The worker must be running for days to be reconciled; a missed night is caught up by the next
  run, which re-runs every earlier day still `OPEN` (up to 31 days back).
