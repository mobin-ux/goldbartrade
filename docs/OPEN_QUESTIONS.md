# Open questions

Record unanswered business or ops questions here. Until answered, implement the safest configurable default (deny / hold / manual review).

## Phase 0 defaults (awaiting owner confirmation)

| # | Question | Interim default |
|---|---|---|
| P0-1 | CI host | GitHub Actions |
| P0-2 | Domestic npm registry mirror URL | Public npm for Phase 0; mirror is an ops follow-up |
| P0-3 | Release-age cooldown for Nest 12.6.0 (~2 days old at scaffold) | Accepted 12.6.0 |
| P0-4 | Yekan Bakh licence / font file | Vazirmatn fallback until `design/fonts/` has licensed Yekan Bakh |
| P0-5 | Git remote hosting | Local git only until owner provides origin |
| P0-6 | `@nestjs/observe` is 0.x | Keep official package; re-evaluate at 1.x |

## From master brief §18

1. Customer `Verification` vs admin KYC/settings tier definitions and limits — which is correct? **Until answered: admin settings drive the API.**
2. Commission 0.5% (designs) vs 0.25% (discovery samples)? **Seed 0.5%; confirm.**
3. Rial amounts not multiple of 10 (e.g. 0.5% fee) produce half-Toman figures. Display rule? **Proposed: round fee up to whole Toman.**
4. Font licence for Yekan Bakh.
5. Delivery fee, tax reserve rate, VAT on commission, e-invoicing.
6. Rule for deposited funds withdrawn without trading; whether sale proceeds may stay in the wallet.
7. Price sources, update frequency, staleness and spike thresholds.
8. Identity, card/IBAN inquiry and SMS providers; hosting provider; bank-statement file format.
9. Individuals only, or businesses too?
10. 750-equivalent weight: brief floors to 1 mg; one `AdminTreasury` sample rounds nearest. Confirm floor.

## Design / process

- No `design/screenshots/` yet — Phase 0 visual baselines are Storybook snapshots.
- Confirm staff permission matrix (brief §13) before Phase 1 ends.
