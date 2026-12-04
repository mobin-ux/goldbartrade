# Threat model — Treasury (Phase 5)

## Assets
- Customer money in the customer-funds bank account (segregation, P5-1)
- Company money in the operating account: transfers, expenses, capital movements
- Money policies: segregation excess, coin target, hedging band (P5-30)
- Finance figures and the accountant export

## Trust boundaries
- Every company money movement goes through an approval (maker ≠ checker): `TREASURY_TRANSFER`, `RECORD_EXPENSE`, `CAPITAL_MOVEMENT`, `UPDATE_SETTING_MONEY`
- A transfer is executed only after approval, with the bank's tracking number; posting is idempotent
- The database refuses any entry on `customer_funds_bank` whose journal type is not on its allowed list, even as a direct insert
- One bank tracking number per company movement across transfers, expenses, capital, payouts and hedge cash legs (database register, migration 018)

## STRIDE (selected)
| Threat | Mitigation |
|---|---|
| Spending customer money on company costs | Database guard on `customer_funds_bank`; expenses post to the operating account only |
| Paying out money the customer-funds account does not hold | Payout guard: `SEGREGATION_TOPUP_REQUIRED`, and the withdrawal stays `READY` |
| Sweeping more than the excess | `sweepableIrr` excludes approved sweeps not yet executed; the amount is checked when requested and again when approved, under a lock |
| One insider moves money alone | Maker ≠ checker on every approval |
| One bank movement booked twice | Tracking number register; execute is idempotent per transfer |
| Loosening a money policy quietly | Policy changes become `UPDATE_SETTING_MONEY` approvals, audited with before and after |
| Selling customers metal the company cannot pay for | Free liquidity in the OMS: a SELL that fits only after the shortfall goes to the desk |
| Leaking figures | Finance export and report downloads go through the API, checked and audited; no signed links |

## Residual
- Profit-to-gold is disabled until a tax rate exists (P5-13)
- Bank movements are entered by staff with tracking numbers; there is no bank API (P5-15). Reconciliation against the statement is the check (see `reconciliation.md`)
- A settled assay discrepancy leaves a counterparty Rial receivable with no payment path (P5-27)
