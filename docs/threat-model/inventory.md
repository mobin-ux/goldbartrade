# Threat model — Inventory & custody (Phase 4)

## Assets
- Piece records (weight, purity, assay) that back sell capacity and coverage
- Dual-control safe sessions
- Daily count results and COUNT_DIFF reconciliation items

## Trust boundaries
- Staff with `open_safe` vs Finance confirmer vs GM waive
- Ledger journals vs piece rows (must stay aligned on intake/outbound)

## STRIDE (selected)
| Threat | Mitigation |
|---|---|
| Spoofing staff | Opaque staff session + IP allow-list + TOTP |
| Tampering piece weight after FREE | DB trigger freezes assay/weight; append-only piece_events |
| Same gold piece registered twice (inflates stock and sell capacity) | Same assay code + laboratory refused while the first piece is in the company's hands, under a per-code lock (`PIECE_ALREADY_REGISTERED`, P4-41) |
| Repudiation of safe open | Audit + dual named opener≠confirmer CHECK |
| Information disclosure | No customer PII on treasury screens |
| Denial of service | Idempotency on intake; rate limits on staff API |
| Elevation | Permission checks on every mutate; hide-button is not auth |

## Residual
- Count is not blind (confirmer sees starter figures) — P4-16
- Waive of COUNT_DIFF is GM-only until Phase 5 correcting journals
