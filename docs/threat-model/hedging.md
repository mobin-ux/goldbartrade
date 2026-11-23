# Threat model — Hedging & exposure (Phase 4)

## Assets
- Hedge trades (cash + gold legs) and their journals
- Allocations linking hedges to customer orders
- Exposure / limit evaluation that gates OMS auto-approval

## Trust boundaries
- `trade_counterparties` makers vs `second_approval_money_price` checkers
- Adapter-free: all counterparty prices are staff-entered for proposals

## STRIDE (selected)
| Threat | Mitigation |
|---|---|
| Tampering open journals | Append-only ledger; reverse via explicit cancel before legs move |
| Elevation on discrepancy settle | HEDGE_DISCREPANCY_SETTLE requires maker≠checker approval |
| Fraudulent capacity | Piece-backed T + capacity_guards on customer BUY settle |
| Skipping limit gates | `evaluateExposure` + `EXPOSURE_LIMIT` on every auto-approve path |

## Residual
- Proposal prices are typed by desk (no CP price feed) — P4-33
- Coin long/short not separate from gold policy caps
- Multi-instance SSE for desk red state still in-process (ADR 0008)
