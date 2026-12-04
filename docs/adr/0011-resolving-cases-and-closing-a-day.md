# ADR 0011 — Resolving reconciliation cases and closing a business day

## Status

Accepted — Phase 5 slice 4b (P5-6, P5-7, P5-8, P5-22…P5-25)

## Context

Slice 4a (ADR 0010) finds the problems of a business day from balances fixed at its cutoff. Each
problem is a case of that day. A day may close only when nothing blocks it.

Because the snapshot of day `D` never changes, a correction posted on a later day can never make
`D`'s figures agree by itself. A top-up made on Tuesday does not change Monday's segregation gap. A
correcting journal posted on Tuesday is not in Monday's snapshot. If the run only looked at figures,
Monday could never close.

## Decision

**Who resolves a case.** A case is resolved in one of two ways:

- **By the run** (`NO_LONGER_FOUND`), when the evidence changes. A late statement line is matched,
  or a missing count is completed.
- **By a person**, with evidence that the server checks:
  - **Manual match** (`MATCHED`). A statement line is linked to the company movement that caused
    it, when the bank did not report our tracking number (P5-20 b, c). Every rule of automatic
    matching applies except the tracking number: the movement must be posted, on the line's
    account, in the line's direction and for exactly its amount, and the journal's side must not
    already be taken. One person (finance or the general manager) does this, and it is audited. It
    needs no second approval, because nothing is posted and the amounts must agree.
  - **Correcting journal** (`CORRECTED`). A `CORRECTING_JOURNAL` approval (maker ≠ checker) posts
    lines from a fixed template for the case's kind (P5-8, P5-25). The amount always comes from the
    case, never from the request. A corrected statement line is matched to the correcting journal,
    so the bank proof of every later day stays exact.
  - **Covering transfer** (`CORRECTED`). A segregation case is settled by citing an executed
    treasury transfer after the day's cutoff that covers the gap (P5-24). The transfer itself went
    through maker-checker.

**The run never reopens what a person settled.** If a person resolved a case, and a re-run finds
the same kind, reference and amount, the run does not open the case again. A different amount is a
new problem and opens a new case.

**Correcting journals are not bank movements.** The bank proof does not count a journal of type
`CORRECTING_JOURNAL` as "a journal waiting for its statement line". A line correction is matched to
its line anyway. A balance correction (`BANK_BALANCE_DIFF`) has no line, and the opening
difference it corrects is exactly what it moves.

**Carry-forward (P5-22).** A timing item (an unmatched statement line or bank journal) may be carried
forward to an expected date through a `CARRY_FORWARD_CASE` approval. A carried case does not block
its day. It blocks the close of every day on or after its expected date while it is still live.
Any later run resolves it when its line or journal is finally matched, even after its own day has
closed.

**Closing (P5-7, P5-23).**
- Finance asks to close a `RECONCILED` day. This submits a `CLOSE_BUSINESS_DAY` approval and moves
  the day to `CLOSE_REQUESTED`.
- A different person approves. The approval re-checks inside its own transaction that:
  - the day is still `CLOSE_REQUESTED` under this very approval;
  - every earlier business day is `CLOSED`;
  - nothing blocks: no `OPEN` case, no overdue carried case, no open ledger finding and no open
    inventory difference before the cutoff.
  If a check fails, the approval is refused and the checker rejects it.
- `CLOSED` is final (ADR 0010 trigger).
- A rejected request leaves the day `CLOSE_REQUESTED` under a decided approval, and finance may ask
  again.
- A run that finds something new moves the day back to `OPEN`, and the stale request can no longer
  be approved.

## Consequences

- A day closes only when every day before it has closed, so "closed up to `D`" means "proven up
  to `D`".
- Counterparty statements (P5-14), vault count corrections (P5-18), bank journals that never reach
  the bank (a reversal), and `LEDGER_SNAPSHOT_DIFF` (an engineering incident) cannot be resolved in
  this slice. They keep their day open.
