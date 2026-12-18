# Threat model — broadcasts (STRIDE)

Scope: `broadcasts`, `broadcast_recipients`, the `BROADCAST` notification, the settings
`broadcast.banner_days` and `broadcast.no_trade_days`; `BroadcastService`, its staff and customer
controllers and the worker's `broadcast-schedule` loop.
Code: `apps/api/src/modules/control/broadcast/`, `db/migrations/034_broadcasts.sql`.
Target: ASVS 5.0 L2.

Trust boundaries: staff ↔ `/v1/staff/broadcasts*` (`send_broadcasts`); customer browser ↔
`/v1/broadcasts/*`. Nothing leaves the system (no SMS, P6-34) and nothing here moves money.

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | Staff without the role message customers | Every staff route needs `send_broadcasts` (GENERAL_MANAGER, SUPPORT); tested with a desk account | One person is enough to send (P6-33, the owner's decision): a taken-over support account could send a misleading message. Staff sign-in needs TOTP; the send is audited |
| S | A customer reads a message meant for another group | Reads, open and dismiss go through the customer's own recipient row; anything else answers 404 (tests) | — |
| **T**ampering | Changing a message after it was sent | No edit endpoint; only a waiting message can be cancelled (row lock, state check) | — |
| T | Client-chosen recipients or time | The request names a group, never customers; recipients come from the database when it is sent, and the time is checked on the database clock | — |
| **R**epudiation | "I did not send that" | Schedule, send and cancel are audited with staff id, channel, group, recipient count, IP and user agent; the worker's send is audited as the system | The text stays in `broadcasts`, not in the audit row |
| **I**nformation disclosure | Staff learn who is in a group | The staff view has counts only, no customer names or numbers | — |
| I | Message text in logs | Titles and texts are not logged; a failed send logs a count | — |
| **D**enial of service | A message sent twice | Idempotency key on create; the worker locks each waiting row (`FOR UPDATE SKIP LOCKED`) and marks it sent in the same transaction; one recipient row per customer and message (tests with two workers) | — |
| D | Flooding customers | Customers can turn news off (P6-28) and close the banner | No limit on messages per day |
| D | One message that cannot be sent blocks the rest | Each message has its own transaction; a failed one is skipped in that round and retried later | — |
| **E**levation of privilege | Script in a title or text (stored XSS) | Rendered as React text nodes, never as HTML; lengths are limited (80 and 500) in the API and the database | Links in the text are plain text and not clickable |
