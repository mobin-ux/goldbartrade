# Threat model — identity-access (STRIDE)

Scope: customer OTP sign-in, staff sign-in (password + TOTP), sessions, IP allow-list, the customer app passcode, device list and remote sign-out (slice 6c).
Code: `apps/api/src/modules/platform/identity-access/`. Target: ASVS 5.0 L3 for authentication and sessions.

Trust boundaries: browser ↔ API (cookies, CSRF headers); API ↔ SMS port (OTP codes leave here); API ↔ PostgreSQL.

| STRIDE | Threat | Mitigation (implemented) | Residual / follow-up |
|---|---|---|---|
| **S**poofing | Credential stuffing / brute force on staff login | Argon2id; mandatory TOTP; lockout after `security.staff_lockout_failed_attempts` (5) for `security.staff_lockout_minutes`; counter updated under `FOR UPDATE`; wrong user / password / TOTP are indistinguishable (`INVALID_CREDENTIALS`) and unknown users burn equal CPU (`dummyVerify`) | Rate limiting per IP at the proxy (Phase 7); FIDO2/passkeys not yet (P1-12) |
| S | OTP guessing (10^6 space) | Max attempts per challenge (`security.otp_max_attempts`), 120 s TTL, single use, older challenges invalidated on resend, per-mobile advisory lock so counters are exact, HMAC-hashed at rest with a server key | Per-device limits need a device attestation story (Phase 2) |
| S | SMS pumping / toll fraud via `/auth/otp/request` | Resend cooldown, per-mobile and per-IP hourly caps from settings; SMS sent only after commit and never on an idempotent replay | Provider-level spend alerts (ops) |
| S | Session theft / fixation | Opaque 256-bit tokens, only SHA-256 stored; `HttpOnly; Secure; SameSite=Strict` cookies; device binding (UA hash for staff, device id for customers); `rotate()` available; logout revokes server-side | Rotate on privilege change and step-up (Phase 2 UI) |
| S | Someone picks up an unlocked phone with the app open | Optional four-digit passcode, checked only on the server: Argon2id over an HMAC-peppered input (`passcode:{customer}:{pin}`), so a database copy alone cannot be brute-forced over the 10^4 space. A session idle for `security.passcode_relock_minutes` is locked in the database (`sessions.locked_at`, idle time from `last_seen_at` on the DB clock); `CustomerGuard` then refuses every route but unlock and logout with `PASSCODE_REQUIRED`. Wrong tries count per session under `FOR UPDATE`; at `security.passcode_max_attempts` the session is revoked and the cookie cleared | Biometric unlock (WebAuthn) deferred (P6-22) |
| S | A thief with an unlocked session turns the passcode off or sets their own | Setting, changing and turning off need a fresh SMS step-up code (`customer_step_up_challenges`, purpose `PASSCODE`; HMAC-hashed, single use, attempt-limited, cooldown) | SIM-swap remains a risk for every SMS factor |
| S | A stolen session on another device goes unnoticed | New-device sign-in notice (device id and browser unseen before); Security lists live sessions and signs one or all others out (revocation is immediate, ownership checked: another customer's id answers 404) | No location shown (P6-24) |
| **T**ampering | CSRF on state-changing routes | `SameSite=Strict` + required `X-Requested-With: sharghi` + `Origin` allow-list (`common/csrf.ts`); every mutating route also needs `Idempotency-Key` | Strict CSP / nonces ship with the apps |
| T | Forged or replayed login response | Session token only travels in `Set-Cookie`; an idempotent replay returns the stored body **without** a cookie | — |
| **R**epudiation | "I never logged in" / unattributed failures | Audit event for every staff and customer success and failure (reason code, IP, user agent); mobile numbers are logged only as a 16-hex SHA-256 tag; audit table is append-only and hash-chained in the database | Export / retention policy (Phase 5) |
| I | The passcode leaking through the idempotency store | The stored request hash covers an HMAC tag of the passcode (keyed with the server OTP key), never the passcode or its plain SHA-256, which would be reversible over 10^4 values; audit rows never carry it | — |
| **I**nformation disclosure | OTP codes, passwords, TOTP secrets, tokens in logs or DB | Codes HMAC-hashed; passwords Argon2id; TOTP secret AES-256-GCM (`FIELD_ENCRYPTION_KEY`, required in production); tokens hashed; `GET /v1/me` returns the id only; request hash for login covers the username only (never the password) | Key rotation procedure + envelope keys (Phase 2 field encryption of national ID / IBAN) |
| I | Account enumeration | OTP request answers identically for known/unknown numbers; staff login errors identical | Timing of the OTP path is not equalised |
| **D**enial of service | Argon2 CPU exhaustion via login floods; lock-out of real staff by an attacker | IP allow-list (proxy + app) limits who can reach login; lockout is per account and time-boxed | Proxy rate limits; alerting on `staff.locked` |
| **E**levation of privilege | Calling a staff endpoint without a policy | `StaffGuard` is **deny-by-default**: a handler needs `@StaffPublic`, `@StaffAuthenticated` or `@RequirePermission`; permissions are read fresh from the database each request (revocation is immediate) | Permission matrix awaiting owner confirmation (P1-1) |
| E | Insider adds a staff member / changes a role without oversight | No HTTP staff creation; bootstrap-only `StaffProvisioningService`; `CREATE_STAFF` / `CHANGE_STAFF_ROLE` are approval types (handlers pending, P1-14) | Implement the handlers before staff UI ships |

## Known gaps (tracked)

1. TOTP code replay within its window (needs a `totp_last_step` column). This also holds for the code asked before turning the two-person rule off (P1-15), which is checked and rate-limited like the one at sign-in.
2. No FIDO2/WebAuthn yet (port stub only).
3. Audit rows are written inside the request transaction and serialise on one advisory lock; revisit if audit volume becomes a bottleneck.
