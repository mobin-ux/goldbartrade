#!/usr/bin/env bash
# One-time (idempotent) setup of the Sharghi trading STAGING environment on the shared VPS.
# Run as root from an unpacked release:  bash infra/deploy/staging/bootstrap.sh
#
# Creates only NEW things, all named sharghi-trade / sharghitrade / sharghi_trade:
#   - system user `sharghitrade` (no login shell)
#   - /opt/sharghi-trade (pinned Node + pnpm, releases), /var/www/sharghi-trade (static builds)
#   - PostgreSQL roles sharghi_migrator / sharghi_app and database sharghi_trade on the existing
#     cluster (no change to postgresql.conf or pg_hba.conf; other databases untouched)
#   - /etc/sharghi-trade/{env,migrate.env} with generated secrets (never printed)
#   - nginx: conf.d/sharghi-trade-limits.conf, snippets/sharghi-trade-*.conf,
#     sites-available/sharghi-trade (+ enabled), .htpasswd-sharghi-trade — validated with
#     `nginx -t` before a graceful reload; nothing else in /etc/nginx is modified
#   - systemd units sharghi-trade-api / sharghi-trade-worker (enabled, started by release.sh)
# Secrets for people (basic-auth password) go to /root/sharghi-trade-credentials.txt (0600).
set -euo pipefail
umask 077

NODE_VERSION=26.13.1
PNPM_VERSION=12.21.0
BASE=/opt/sharghi-trade
WWW=/var/www/sharghi-trade
ETC=/etc/sharghi-trade
SRC="$(cd "$(dirname "$0")" && pwd)"
CREDS=/root/sharghi-trade-credentials.txt

log() { printf '[bootstrap] %s\n' "$*"; }
rand_hex() { openssl rand -hex "$1"; }

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }

# --- user and directories ----------------------------------------------------------------------
if ! id sharghitrade >/dev/null 2>&1; then
  useradd --system --home-dir "$BASE/home" --shell /usr/sbin/nologin --user-group sharghitrade
  log "created user sharghitrade"
fi
install -d -m 0755 -o root -g root "$BASE" "$WWW" "$WWW/releases"
install -d -m 0750 -o sharghitrade -g sharghitrade "$BASE/home" "$BASE/shared" "$BASE/shared/pnpm-store" "$BASE/shared/objects"
install -d -m 0755 -o sharghitrade -g sharghitrade "$BASE/releases"
install -d -m 0700 -o root -g root "$BASE/incoming"
install -d -m 0750 -o root -g sharghitrade "$ETC"

# --- pinned Node (checksum-verified, private to this app; the system node is not touched) -------
if [ ! -x "$BASE/node/bin/node" ] || [ "$("$BASE/node/bin/node" --version)" != "v$NODE_VERSION" ]; then
  tmp="$(mktemp -d)"
  tarball="node-v$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSL --retry 3 -o "$tmp/$tarball" "https://nodejs.org/dist/v$NODE_VERSION/$tarball"
  curl -fsSL --retry 3 -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
  (cd "$tmp" && grep " $tarball\$" SHASUMS256.txt | sha256sum -c -)
  rm -rf "$BASE/node.new" && mkdir "$BASE/node.new"
  tar -xJf "$tmp/$tarball" -C "$BASE/node.new" --strip-components=1
  rm -rf "$BASE/node" && mv "$BASE/node.new" "$BASE/node"
  chmod -R a+rX "$BASE/node"
  rm -rf "$tmp"
  log "installed node v$NODE_VERSION in $BASE/node"
fi
if [ ! -x "$BASE/pnpm/bin/pnpm" ] || [ "$("$BASE/pnpm/bin/pnpm" --version)" != "$PNPM_VERSION" ]; then
  PATH="$BASE/node/bin:$PATH" npm install --global --prefix "$BASE/pnpm" --no-audit --no-fund "pnpm@$PNPM_VERSION" >/dev/null
  chmod -R a+rX "$BASE/pnpm"
  log "installed pnpm $PNPM_VERSION in $BASE/pnpm"
fi

# --- database (existing cluster; new roles and database only) -----------------------------------
psql_su() { sudo -u postgres psql -v ON_ERROR_STOP=1 -qAt "$@"; }
if [ ! -f "$ETC/env" ]; then
  app_pw="$(rand_hex 24)"
  mig_pw="$(rand_hex 24)"
  psql_su <<SQL
DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('sharghi_migrator', 'sharghi_app')) THEN
    RAISE EXCEPTION 'roles sharghi_migrator / sharghi_app already exist: refusing to take them over';
  END IF;
END \$\$;
CREATE ROLE sharghi_migrator LOGIN PASSWORD '$mig_pw' CONNECTION LIMIT 5;
CREATE ROLE sharghi_app LOGIN PASSWORD '$app_pw' CONNECTION LIMIT 30;
SQL
  psql_su -c "CREATE DATABASE sharghi_trade OWNER sharghi_migrator ENCODING 'UTF8' TEMPLATE template0"
  psql_su -d sharghi_trade <<'SQL'
REVOKE ALL ON DATABASE sharghi_trade FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE sharghi_trade TO sharghi_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- pg-boss keeps its queue tables in its own schema, owned by the app role
CREATE SCHEMA pgboss AUTHORIZATION sharghi_app;
SQL
  install -m 0640 -o root -g sharghitrade /dev/null "$ETC/env"
  cat >"$ETC/env" <<ENV
NODE_ENV=production
DEPLOY_ENV=staging
# staging only: one-time codes are kept for the GM to read instead of being sent (refused unless DEPLOY_ENV=staging)
SMS_ADAPTER=staging-inbox
HOST=127.0.0.1
PORT=3400
TRUST_PROXY=127.0.0.1
DATABASE_URL=postgres://sharghi_app:$app_pw@127.0.0.1:5432/sharghi_trade
CUSTOMER_ORIGIN=https://trade.sharghigold.ir
ADMIN_ORIGIN=https://trade-admin.sharghigold.ir
FIELD_ENCRYPTION_KEY=$(rand_hex 32)
OTP_HMAC_KEY=$(rand_hex 32)
ENV
  install -m 0600 -o root -g root /dev/null "$ETC/migrate.env"
  echo "DATABASE_URL=postgres://sharghi_migrator:$mig_pw@127.0.0.1:5432/sharghi_trade" >"$ETC/migrate.env"
  unset app_pw mig_pw
  log "created database sharghi_trade and its roles; secrets in $ETC (not printed)"
fi
# pg-boss runs `CREATE SCHEMA IF NOT EXISTS pgboss` on every start, and PostgreSQL checks the
# database-level CREATE right before the existence test. Scoped to this database only.
psql_su -c "GRANT CREATE ON DATABASE sharghi_trade TO sharghi_app"
# P5-32: files (reports, uploads) live in one folder shared by the API and the worker. Added once,
# so an existing env file gets it on the next bootstrap; nothing else in it changes.
grep -q '^OBJECT_STORAGE_DIR=' "$ETC/env" || echo "OBJECT_STORAGE_DIR=$BASE/shared/objects" >>"$ETC/env"

# --- nginx (new files only; validated before reload) -------------------------------------------
if [ ! -f /etc/nginx/.htpasswd-sharghi-trade ]; then
  gate_pw="$(rand_hex 12)"
  printf 'sharghi:%s\n' "$(openssl passwd -apr1 "$gate_pw")" >/etc/nginx/.htpasswd-sharghi-trade
  chown root:www-data /etc/nginx/.htpasswd-sharghi-trade && chmod 0640 /etc/nginx/.htpasswd-sharghi-trade
  { echo "Sharghi trading STAGING — https://trade.sharghigold.ir and https://trade-admin.sharghigold.ir";
    echo "site gate (browser prompt): username sharghi, password $gate_pw"; } >>"$CREDS"
  chmod 0600 "$CREDS"
  unset gate_pw
  log "created the staging gate password (in $CREDS)"
fi
install -m 0644 "$SRC/nginx/sharghi-trade-limits.conf" /etc/nginx/conf.d/sharghi-trade-limits.conf
install -d -m 0755 /etc/nginx/snippets
install -m 0644 "$SRC/nginx/sharghi-trade-common.conf" /etc/nginx/snippets/sharghi-trade-common.conf
install -m 0644 "$SRC/nginx/sharghi-trade-proxy.conf" /etc/nginx/snippets/sharghi-trade-proxy.conf
install -m 0644 "$SRC/nginx/sharghi-trade.conf" /etc/nginx/sites-available/sharghi-trade
# A placeholder release so `root` exists before the first build is published.
if [ ! -e "$WWW/current" ]; then
  install -d -m 0755 "$WWW/releases/placeholder/pwa" "$WWW/releases/placeholder/admin"
  for d in pwa admin; do echo '<!doctype html><meta charset="utf-8"><title>Sharghi Gold</title><p>Deploying…</p>' >"$WWW/releases/placeholder/$d/index.html"; done
  chmod -R a+rX "$WWW/releases/placeholder"
  ln -sfn "$WWW/releases/placeholder" "$WWW/current"
fi
ln -sfn /etc/nginx/sites-available/sharghi-trade /etc/nginx/sites-enabled/sharghi-trade
if ! nginx -t 2>/tmp/sharghi-trade-nginx-test.log; then
  # Leave nginx exactly as it was: disable our site and limits again, then fail.
  rm -f /etc/nginx/sites-enabled/sharghi-trade /etc/nginx/conf.d/sharghi-trade-limits.conf
  cat /tmp/sharghi-trade-nginx-test.log >&2
  echo "nginx -t failed; the new site was not enabled" >&2
  exit 1
fi
systemctl reload nginx
log "nginx validated and reloaded (graceful)"

# --- services ------------------------------------------------------------------------------------
install -m 0644 "$SRC/systemd/sharghi-trade-api.service" /etc/systemd/system/sharghi-trade-api.service
install -m 0644 "$SRC/systemd/sharghi-trade-worker.service" /etc/systemd/system/sharghi-trade-worker.service
systemctl daemon-reload
systemctl enable sharghi-trade-api.service sharghi-trade-worker.service >/dev/null 2>&1
log "systemd units installed and enabled (release.sh starts them)"
