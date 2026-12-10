# Staging on the shared VPS

**URLs:** https://trade.sharghigold.ir (customer PWA) · https://trade-admin.sharghigold.ir (admin panel).
Both are open to anyone (the nginx site password was removed on 2026-12-06 at the owner's
request) and are not indexed.

**Status: staging, not for real money.** Every external service is still a test adapter
(`apps/api/src/modules/platform/adapters/fakes.ts`):

| Port | In staging | Consequence |
|---|---|---|
| SMS | not sent; kept in the **test SMS inbox** | the General Manager reads customer login codes in the admin panel (پیامک‌های آزمایشی, `/staging/sms`) for 15 minutes; every view is audited. Enabled by `DEPLOY_ENV=staging` + `SMS_ADAPTER=staging-inbox`; any other environment refuses to start with it |
| SMS for sign-in and sign-up (optional) | sent for real by **Payam-Resan** once `LOGIN_SMS_ADAPTER=payam-resan` and `PAYAM_RESAN_API_KEY` are in `/etc/sharghi-trade/env` (see below); until then, the test inbox above | customers get their login code by SMS and those codes no longer appear in the test inbox. Withdrawal codes always stay in the test inbox. Staff sign-in is unchanged (authenticator app) |
| Price feed | fake prices | quotes are not market prices |
| Identity / card-IBAN inquiry | fake answers | KYC and card-owner checks prove nothing |
| Object storage | in memory | uploaded receipts and KYC images are lost on restart |
| Supervisory | always OK | trades are not reported |

Because the site is open, anyone can reach both login pages and use these test adapters; nothing
they do moves real money or gold. Customers still need a login code, which only the General
Manager can read in the test SMS inbox.

## Real SMS for customer sign-in (Payam-Resan)

Only customer sign-in and sign-up codes go out by real SMS (owner's decision, 2026-12-10).
Withdrawal codes keep going to the test inbox, and staff keep the authenticator-app code.

The API key is a secret: it lives only in `/etc/sharghi-trade/env` (mode 0640, root:sharghitrade),
which only the API and worker services read. It is never committed, never sent to a browser and
never logged. To switch it on, an operator edits that file on the server and adds:

```
LOGIN_SMS_ADAPTER=payam-resan
PAYAM_RESAN_API_KEY=<the key from the Payam-Resan panel>
```

then restarts the services: `systemctl restart sharghi-trade-api sharghi-trade-worker`. The API
refuses to start if `LOGIN_SMS_ADAPTER` is set without a key or with an unknown value. To switch real
SMS off again, remove both lines and restart. Codes are sent with `SendOtp` from the provider's own
service line, so no sender number or template is needed. Every code costs provider credit; the
existing per-mobile, per-IP, cooldown and hourly limits (settings `security.otp_*`) are what stop SMS
pumping. A failed send is logged as `PayamResanSms` with the failure kind and the provider's error
code only; the customer asks for a new code after the cooldown.

## How it runs

The VPS also hosts other sites (merchant panel, beta, zarnama, donyaaghsat, snappseller).
Nothing of theirs is touched. Docker Hub is not reachable from this server, so the app runs like
the other apps there: as systemd services.

| Piece | Where |
|---|---|
| Node 26.13.1 (pinned, checksum-verified), pnpm 12.21 | `/opt/sharghi-trade/{node,pnpm}`; the system Node is not used |
| Releases | `/opt/sharghi-trade/releases/<id>`, live = `/opt/sharghi-trade/current` |
| Static PWA / admin | `/var/www/sharghi-trade/releases/<id>/{pwa,admin}`, live = `current` |
| API | `sharghi-trade-api.service` on `127.0.0.1:3400` (80% CPU, 480 MB max) |
| Worker | `sharghi-trade-worker.service` (50% CPU, 340 MB max) |
| Database | `sharghi_trade` on the existing PostgreSQL 18; roles `sharghi_migrator` (owner, migrations) and `sharghi_app` (least privilege); pg-boss in schema `pgboss` |
| Secrets | `/etc/sharghi-trade/env` (API/worker, 0640) and `migrate.env` (0600), generated on the server and never printed |
| nginx | `sites-available/sharghi-trade`, `snippets/sharghi-trade-*.conf`, `conf.d/sharghi-trade-limits.conf`; wildcard certificate `/etc/letsencrypt/manual/sharghigold.ir-wildcard` |
| People's credentials | `/root/sharghi-trade-credentials.txt` and `/root/sharghi-trade-admin.txt` (0600) |

Both services run as the unprivileged `sharghitrade` user. The sandbox is: read-only system, no
home access, private `/tmp`, no capabilities, and network families limited to IP and Unix.
nginx passes the client address in `X-Forwarded-For` (replacing any value the client sent). The
API trusts only `127.0.0.1` (`TRUST_PROXY`), so the staff IP allow-list sees the real address.

## Deploying a release

From a clean checkout of the commit to deploy:

```bash
id="$(date -u +%Y%m%d%H%M)-$(git rev-parse --short HEAD)"
git archive --format=tar HEAD > "/tmp/$id.tar"
scp -i ~/.ssh/sharghi_vps "/tmp/$id.tar" root@178.239.151.182:/opt/sharghi-trade/incoming/
ssh -i ~/.ssh/sharghi_vps root@178.239.151.182 \
  "tar -xOf /opt/sharghi-trade/incoming/$id.tar infra/deploy/staging/release.sh > /root/sharghi-trade-release.sh && \
   bash /root/sharghi-trade-release.sh $id /opt/sharghi-trade/incoming/$id.tar"
```

`release.sh` does the following:

1. Installs, builds and runs the unit tests as `sharghitrade`. These steps run inside a systemd
   scope capped at one CPU and 1.3 GB, at idle I/O priority.
2. Migrates the database as the migrator.
3. Swaps the symlinks.
4. Restarts the API. If its health check fails, the previous release is restored; database
   migrations are not undone.
5. Switches the static files and the worker.

It keeps three releases. The database suites run in CI on every pull request, not on the server.

The first installation ran `infra/deploy/staging/bootstrap.sh` (idempotent). It created the user,
the directories, the database and roles, the secrets, the nginx files (checked with `nginx -t`
before a graceful reload) and the units. The first General Manager was created with
`dist/scripts/provision-staff.js`.

## Removing it

```bash
systemctl disable --now sharghi-trade-api sharghi-trade-worker
rm /etc/systemd/system/sharghi-trade-*.service && systemctl daemon-reload
rm /etc/nginx/sites-enabled/sharghi-trade /etc/nginx/sites-available/sharghi-trade \
   /etc/nginx/conf.d/sharghi-trade-limits.conf /etc/nginx/snippets/sharghi-trade-*.conf
nginx -t && systemctl reload nginx
sudo -u postgres dropdb sharghi_trade && sudo -u postgres dropuser sharghi_app && sudo -u postgres dropuser sharghi_migrator
rm -rf /opt/sharghi-trade /var/www/sharghi-trade /etc/sharghi-trade && userdel sharghitrade
```

## Certificate

The wildcard certificate for `*.sharghigold.ir` was issued manually with a DNS challenge and
expires on **2027-01-01**. No renewal job exists for it, and it also serves the merchant panel,
beta and the apex site. Renew it before that date.
