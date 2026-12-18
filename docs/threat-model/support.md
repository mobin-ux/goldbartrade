# Threat model — support tickets and support content (STRIDE)

Scope: `support_tickets`, `support_messages`, `support_canned_replies`, the `content.support` setting;
`SupportService`, the customer and staff support controllers, the `SUPPORT_REPLY` notification.
Code: `apps/api/src/modules/control/support/`, `db/migrations/033_support.sql`.
Target: ASVS 5.0 L2.

Trust boundaries: customer browser ↔ `/v1/support/tickets*`; anyone ↔ `GET /v1/support/info` (public);
staff ↔ `/v1/staff/support/*` (`answer_tickets`) and `POST /v1/staff/settings/admin` (`supportContent`).
Support moves no money: tickets only read the customer's own orders, deposits, withdrawals and deliveries.

| STRIDE | Threat | Mitigation | Residual / follow-up |
|---|---|---|---|
| **S**poofing | A customer reads or writes another customer's ticket | Every customer query is scoped by the session's customer id; a foreign ticket answers 404 (tests) | — |
| S | Staff without the role answer tickets | All staff routes need `answer_tickets` (GENERAL_MANAGER, SUPPORT); assignment only to active staff whose role has it | — |
| **T**ampering | Rewriting the conversation afterwards | `support_messages` is append-only: the app role has SELECT and INSERT only | Tickets and ready replies are updated in place (status, assignee, text), with audit rows |
| T | Linking someone else's order to probe it | The link is checked against the customer's own rows inside the transaction; refused with 422 | — |
| T | Client-chosen deadline, status or author | The server sets status, deadlines (database clock) and author; the request carries only topic, subject, text and link (strict schemas) | — |
| **R**epudiation | Disputed replies, notes, assignment or closing | Every open, message, reply, note, assignment, close and ready-reply change is audited with actor, ticket id, IP and user agent | Ticket text is not copied into audit rows (it stays in `support_messages`) |
| **I**nformation disclosure | Internal notes reaching the customer | Customer queries filter `internal = false`; the API test asserts the note text never appears in the customer response | — |
| I | Staff names exposed to customers | Customer views carry only the author kind (customer or staff), never a staff name (P6-42) | — |
| I | Customer text in logs | Ticket subjects and bodies are not logged or audited; notifications carry only the ticket id and number | Customers may type personal data into messages; retention follows the customer record (Phase 7) |
| I | Public `GET /v1/support/info` | Returns only the company facts the manager published (phone, hours, FAQ answers, terms, privacy) | — |
| **D**enial of service | Ticket or message flooding | At most `support.max_open_tickets` open tickets per customer (advisory lock per customer); 2000-character messages; idempotency keys stop replays | No per-message rate limit yet |
| **E**levation of privilege | Script in message text (stored XSS) in the admin or the app | Text is rendered as React text nodes (no HTML), with `white-space: pre-line` | — |
| E | Changing the company facts | `supportContent` is non-money but goes through `POST /v1/staff/settings/admin` (settings permission), audited; the phone is validated to digits | — |
