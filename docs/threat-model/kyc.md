# Threat model — KYC, bank instruments and customer data (STRIDE)

Scope: `customer_profiles`, `kyc_requests`, `kyc_documents`, `bank_instruments`, `customer_notifications`;
`KycService`, `BankInstrumentService`, `CustomerDirectoryService`, `NotificationService`.
Code: `apps/api/src/modules/customer-access/kyc-aml/`, `.../notifications/`, `db/migrations/004_customer_access.sql`.
Target: ASVS 5.0 L2 (L3 for the identifiers that gate money).

Trust boundaries: customer browser ↔ `/v1/kyc|bank-accounts|profile|notifications`; staff ↔ `/v1/staff/kyc|customers`;
API ↔ identity inquiry, card/IBAN inquiry and object-storage adapters.

Tiers (brief §11) come from the `kyc.tier_limits` setting (admin settings drive the API, OPEN_QUESTIONS #1):
L1 = mobile ↔ national ID + civil registry match; L2 = L1 + a VERIFIED bank account in the customer's own name;
L3 = L2 + national ID card image and selfie video, reviewed by staff.

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | Registering someone else's national ID | Mobile ↔ national ID and civil-registry checks through `IdentityInquiryPort`; anything other than two `match` answers goes to the review queue; one profile per national ID (`UNIQUE national_id_index`, refusal `NATIONAL_ID_IN_USE` audited) | Provider choice (OPEN_QUESTIONS #8) |
| S | Adding a third party's card/IBAN | Ownership inquiry against the customer's national ID; `mismatch` → `REJECTED`, timeout → `UNKNOWN` (never promoted); only VERIFIED instruments can fund deposits or receive withdrawals | Step-up before adding a bank account (brief §14) is not implemented yet — P2-15 |
| **T**ampering | Forged / polyglot uploads | Base64 size cap (700 kB), declared type must equal the sniffed magic bytes, per-kind allow-list; content-addressed object keys | Re-encode, strip metadata, virus scan and signed short-lived URLs are pending (brief §11) |
| T | Level jumps | `levelAfterApproval` lifts one level at a time; `CHECK customer_profiles_level_needs_id`; KYC state machine with guarded transitions and optimistic version | — |
| **R**epudiation | Disputed review decisions | Staff decisions require `kyc_review`, record reviewer, reason and timestamps, and are audited with before/after state | — |
| **I**nformation disclosure | National ID, birth date, card/IBAN at rest | `enc:` AES-256-GCM via the identity field key; HMAC blind index (derived key) for lookups; masked copies for display; no plain identifiers in API responses, audit rows or notifications (tests assert) | Unmask-with-permission flow + audit (brief §11) not built; key rotation (Phase 7) |
| I | Staff browsing customer data | Customer directory returns masked mobile / national ID only; detail needs `view_dashboard_reports` | Tighten to a dedicated permission once the matrix is confirmed |
| I | Notification payload leaks | Outbox consumer copies an allow-list of keys (ids, amounts, states, reason codes) only | — |
| **D**enial of service | Inquiry provider outage | Adapter errors become `unknown` → manual review; adapter calls run outside DB transactions | Circuit breaker / retry queue |
| **E**levation of privilege | Blocked customer keeps acting | `POST /v1/staff/customers/:id/status` needs `manage_block_customers`; BLOCKED revokes all sessions and the guard refuses blocked customers; RESTRICTED refuses deposits/withdrawals | — |
| E | Deleting a bank account to hide an open payout | Delete is blocked while an open withdrawal or deposit references the instrument; deletes are soft and audited | — |
