# Threat model — Counterparties (Phase 4)

## Assets
- Credit limits and usage
- Suspension state
- Score / reliability metrics

## Trust boundaries
- Credit and suspend/reactivate only through approvals (DB guard + handler)
- Non-credit term edits audited but direct (confirm P4-14)

## STRIDE (selected)
| Threat | Mitigation |
|---|---|
| Inflating credit | UPDATE_COUNTERPARTY_CREDIT maker≠checker |
| Trading while suspended | `canTrade` on hedge create |
| Score gaming | Server-computed from metrics_json; refresh audited |

## Residual
- LIMITED counterparties still take manual trades (excluded from proposals only)
