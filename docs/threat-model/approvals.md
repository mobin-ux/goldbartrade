# Threat model — approvals / maker-checker and audit (STRIDE)

Scope: `approval_requests`, `ApprovalsService`, the handler registry, `audit_events`, idempotency and outbox.
Code: `apps/api/src/modules/platform/{approvals,audit,idempotency,outbox,staff-api}/`.

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | Maker approves their own request using a second account they control | Different staff accounts are required; each needs password + TOTP + allow-listed IP; every decision is audited with IP/UA | Collusion between two insiders is out of scope here (reconciliation, Phase 5) |
| **T**ampering | Edit the stored command after submission, or approve something other than what was reviewed | Trigger `approval_requests_guard` freezes `type`, `payload_json` and `maker_id`; decided rows are terminal and cannot be deleted; the **exact stored command** is what executes | — |
| T | Maker = checker, while the two-person rule is on | Service guard (`isSelfApproval`) **and** the `approval_maker_not_checker` trigger (a CHECK until migration 039); denial is audited (`approval.self_decision_denied`) | — |
| T | Two checkers decide at once | Row lock `FOR UPDATE` + `WHERE state='PENDING' AND version=$v` | — |
| **R**epudiation | Denying an approval | `approval.submitted/approved/rejected` audit rows in the same transaction as the state change; outbox event for the maker | — |
| R | Silent audit tampering | Hash chain computed by a DB trigger under an advisory lock; update/delete/truncate rejected; `audit_verify_chain()` pinpoints the first broken row (tested by disabling the trigger as superuser) | Periodic verification job and off-host anchoring of the head hash (Phase 5/7) |
| **I**nformation disclosure | Secrets in approval payloads or audit `before/after` | Payload schemas per type; audit callers pass JSON-safe snapshots only (documented on `AuditEventInput`); `CREATE_STAFF` must never carry a plaintext password (P1-14) | Allow-list-based redaction helper when more event types arrive |
| **D**enial of service | Approval spam; audit lock contention | Submitting needs a per-type permission; audit chain serialises writers on one advisory lock | Measure; shard or batch if volume requires |
| **E**levation of privilege | Staff without permission approves money/price changes | Checker needs `second_approval_money_price` (service **and** route guard); maker needs the per-type permission (P1-5); types without a handler cannot be submitted (`APPROVAL_TYPE_UNSUPPORTED`) | Permission matrix awaiting owner confirmation (P1-1) |
| E | Retried or duplicated decision executes a command twice | `Idempotency-Key` on every mutating route (same key + body → stored response; different body → 422); `REVERSE_JOURNAL` uses the approval id as the ledger idempotency key, so a request reverses at most once | — |
| E | The two-person rule is switched off to act alone (P1-15) | Only a `GENERAL_MANAGER` who also holds `settings_staff`; turning it off needs a fresh authenticator code, so a stolen session is not enough, and wrong codes count towards the account lock; the general setting request and the settings form refuse the key; audited as `two_person_rule.off/on`; the state is shown on the settings and approvals pages | **Accepted by the owner:** while it is off, one person with `second_approval_money_price` can move money, prices and balances alone. The audit trail and the daily reconciliation are then the only controls. No one is notified of the change outside the panel |
| E | The switch hands out a permission | It only removes the comparison of the two people. The checker's permission is still required of the maker before a request is settled at once | — |
