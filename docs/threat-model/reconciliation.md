# Threat model — Reconciliation and day close (Phase 5)

## Assets
- Bank statements of both company accounts, and their lines
- Balance snapshots at each cutoff
- Reconciliation cases and their resolutions: correcting journals, manual matches, carry-forwards, covering transfers
- Counterparty statements
- Business days and their close

## Trust boundaries
- A statement can also be recorded by hand from mobile banking (P6-63): the person supplies the closing balance, which recorded movements the bank shows, and movements only the bank knows. Figures of recorded movements are read again on the server
- Statements and counterparty statements are entered by finance; the bank and counterparties are outside the system
- A day's window is fixed when it is created, and its cutoff is a database timestamp (P5-4)
- Posting money, deferring a case and closing a day are approvals: `CORRECTING_JOURNAL`, `CARRY_FORWARD_CASE`, `CLOSE_BUSINESS_DAY`. A manual match is direct, but only to a movement that fits on every rule except the tracking number
- Evidence is kept: the application may only insert statements; statement lines cannot be deleted and a match, once set, cannot change; correcting journals and counterparty statements refuse UPDATE and DELETE

## STRIDE (selected)
| Threat | Mitigation |
|---|---|
| Re-importing a statement to hide a line | File fingerprint plus period overlap refusal per account |
| A made-up evening balance hides a difference | Previous balance + ticked movements ± extra lines must equal it to the Rial, or nothing is stored; an unticked movement and an extra line each open a case; the record is marked `MANUAL`, immutable, names its recorder, and is audited with the number of extra and missing lines |
| Money typed twice: once as an unknown credit, once from a receipt | A receipt cannot add a line to a period whose statement is recorded; it must use the line that is there |
| A reused tracking number matched to the wrong movement | A line already on file must be the same movement; otherwise the import is refused |
| Hiding a difference with a made-up correction | Correcting journal templates (P5-25); money in is booked to suspense only; maker ≠ checker while the two-person rule is on (P1-15) |
| A receipt approved without a bank record hides that no money came (P6-66) | It is listed among the day's movements and stays unmatched until a bank line of the same number, account and amount is recorded; its later line is tied to it once |
| Parking a real difference forever | Carry-forward only for timing items, at most `reconciliation.carry_forward_max_days`; overdue items block the day again |
| Closing a day with open problems | Blockers re-checked at approval: open cases, overdue carried items, open ledger findings, open count and assay items |
| Closing days out of order or reopening one | Days close in order (database trigger); a closed day refuses new runs |
| Tampering with the ledger behind the snapshot | Snapshot checked against cached balances less later entries; a difference opens `LEDGER_SNAPSHOT_DIFF` |
| A re-run reopening settled work, or two runs at once | Same figure settled by a person stays settled; one run per day (advisory lock) |
| Counterparty balances nobody can explain | Unattributed counterparty differences open a case that cannot be carried |
| Waiving a count difference to restart auto-approval | General manager only, with a note, audited |

## Residual
- A finance insider who enters a false statement that agrees with the ledger is not caught here; the checker on the day close is the defence (P5-15: no bank API; P6-63: no bank file either). The screen shows them the recorded balance of the day; they must compare it with mobile banking themselves
- A general manager's waive clears the close as well as auto-approval (P5-34), so a general manager alone can lift the block of a count difference nobody explained; the waive needs a note and is audited, and the close itself still needs a second person
- A count difference is waived, not corrected in the pieces (P5-18)
- The simulated-month exit test marks its past dates as holidays because a vault count carries the real date it was taken; the missing-count rule is covered by the slice 4a suite
