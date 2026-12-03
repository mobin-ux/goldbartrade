#!/usr/bin/env bash
# Build, test, migrate and publish one release of the Sharghi trading STAGING environment.
# Run as root:  bash release.sh <release-id> <path-to-source.tar>
#
# Every heavy step runs as the unprivileged `sharghitrade` user inside a transient systemd scope
# capped at one CPU and a fixed memory budget, at the lowest CPU and I/O priority, so the other
# sites on this server keep their resources. Switching releases is an atomic symlink swap; if the
# new API does not answer its health check the previous release is restored.
# Database migrations are forward-only and are NOT rolled back.
set -euo pipefail
umask 022

ID="${1:?release id}"
TARBALL="${2:?source tarball}"
BASE=/opt/sharghi-trade
WWW=/var/www/sharghi-trade
REL="$BASE/releases/$ID"
CUSTOMER_URL=https://trade.sharghigold.ir
ADMIN_URL=https://trade-admin.sharghigold.ir
KEEP=3

log() { printf '[release %s] %s\n' "$ID" "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
[ ! -e "$REL" ] || { echo "release $ID already exists" >&2; exit 1; }

# Runs a command as sharghitrade in the release, capped and niced. Extra -p/-E options first.
capped() {
  systemd-run --quiet --wait --pipe --collect \
    --uid=sharghitrade --gid=sharghitrade --working-directory="$REL" \
    -p CPUQuota=100% -p MemoryHigh=1000M -p MemoryMax=1300M -p Nice=19 -p IOSchedulingClass=idle \
    -E HOME="$BASE/home" -E CI=1 -E NODE_OPTIONS=--max-old-space-size=1024 \
    -E PATH="$BASE/node/bin:$BASE/pnpm/bin:/usr/bin:/bin" \
    "$@"
}

log "unpacking"
install -d -m 0755 -o sharghitrade -g sharghitrade "$REL"
tar -xf "$TARBALL" -C "$REL"
chown -R sharghitrade:sharghitrade "$REL"

log "installing dependencies"
capped pnpm install --frozen-lockfile --store-dir "$BASE/shared/pnpm-store" --reporter=append-only

log "building packages, API and worker"
# turbo derives the order from the package graph (worker → api → contracts, money, testing, …),
# one task at a time, plus every package the two front ends depend on.
capped -E TURBO_TELEMETRY_DISABLED=1 pnpm exec turbo run build --concurrency=1 --no-daemon \
  --filter='@sharghi/worker...' --filter='@sharghi/customer-pwa^...' --filter='@sharghi/admin^...'
log "building the customer PWA and the admin panel"
capped -E VITE_API_URL="$CUSTOMER_URL/api" pnpm --filter @sharghi/customer-pwa build
# VITE_STAGING=1 links the staging-only tools (test SMS inbox) in the admin navigation
capped -E VITE_API_URL="$ADMIN_URL/api" -E VITE_STAGING=1 pnpm --filter @sharghi/admin build

log "running unit tests (database suites run in CI)"
capped pnpm -r --workspace-concurrency=1 test

log "migrating the database"
capped -p EnvironmentFile=/etc/sharghi-trade/migrate.env pnpm db:migrate

log "publishing static files"
install -d -m 0755 "$WWW/releases/$ID"
cp -a "$REL/apps/customer-pwa/dist" "$WWW/releases/$ID/pwa"
cp -a "$REL/apps/admin/dist" "$WWW/releases/$ID/admin"
chown -R root:root "$WWW/releases/$ID" && chmod -R a+rX,go-w "$WWW/releases/$ID"

swap() { ln -sfn "$2" "$1.next" && mv -T "$1.next" "$1"; }
prev_app="$(readlink -f "$BASE/current" 2>/dev/null || true)"
prev_www="$(readlink -f "$WWW/current" 2>/dev/null || true)"

log "switching to the new release"
swap "$BASE/current" "$REL"
systemctl restart sharghi-trade-api.service
healthy=false
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 http://127.0.0.1:3400/health >/dev/null 2>&1; then healthy=true; break; fi
  sleep 1
done
if ! $healthy; then
  log "API not healthy: rolling back"
  journalctl -u sharghi-trade-api.service -n 40 --no-pager >&2 || true
  if [ -n "$prev_app" ] && [ -d "$prev_app" ]; then swap "$BASE/current" "$prev_app"; systemctl restart sharghi-trade-api.service; fi
  exit 1
fi
swap "$WWW/current" "$WWW/releases/$ID"
systemctl restart sharghi-trade-worker.service
log "live: API healthy, static files and worker switched"

# Keep the newest releases only (never the live or the previous one).
for dir in "$BASE/releases" "$WWW/releases"; do
  ls -1dt "$dir"/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
    old="${old%/}"
    case "$old" in "$(readlink -f "$BASE/current")"|"$(readlink -f "$WWW/current")"|"$prev_app"|"$prev_www") continue ;; esac
    rm -rf -- "$old"
  done
done
rm -f -- "$TARBALL"
log "done"
