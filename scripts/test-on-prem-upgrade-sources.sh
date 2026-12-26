#!/usr/bin/env bash
# upgrade.sh source layouts, run against a throwaway MESA_HOME (no Docker, DB, or root needed).
#   oci   fleet-agent pulls the release into $MESA_HOME/releases/<ver> (no apps/web), source == stage
#   zip   unpacked full pack outside MESA_HOME
#   image source is $MESA_HOME/current (prebuilt image, no release artifact)
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
UPGRADE="${REPO}/deploy/on-prem/scripts/upgrade.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

mkdir -p "$TMP/bin"
for tool in curl docker chown systemctl; do
  printf '#!/bin/sh\nexit 0\n' >"$TMP/bin/$tool"
done
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH"

# make_tree <root> <label> <migration...>: deploy/on-prem with stub helpers + migrations
make_tree() {
  local root="$1" label="$2" s m
  shift 2
  mkdir -p "$root/deploy/on-prem/scripts" "$root/supabase/migrations"
  touch "$root/deploy/on-prem/compose.yaml"
  echo "$label" >"$root/deploy/on-prem/label.txt"
  for s in backup-local stack verify-on-prem-ready; do
    printf '#!/bin/sh\nexit 0\n' >"$root/deploy/on-prem/scripts/$s.sh"
  done
  # Same directory the real apply-migrations.sh reads: <root>/supabase/migrations
  printf '#!/bin/sh\nls ../../supabase/migrations >"$MESA_HOME/seen-migrations"\n' \
    >"$root/deploy/on-prem/scripts/apply-migrations.sh"
  chmod +x "$root/deploy/on-prem/scripts/"*.sh
  for m in "$@"; do echo "select 1;" >"$root/supabase/migrations/$m"; done
  echo "{\"version\":\"$label\"}" >"$root/manifest.json"
}

make_store() {
  export MESA_HOME="$TMP/$1/mesa"
  mkdir -p "$MESA_HOME/config" "$MESA_HOME/current/apps/web"
  # "previous" differs in length from "new": rsync skips same-size, same-mtime files
  make_tree "$MESA_HOME/current" previous 001_old.sql
  echo previous >"$MESA_HOME/current/apps/web/src.txt"
  echo "SECRET=keep" >"$MESA_HOME/current/deploy/on-prem/.env"
  mkdir -p "$MESA_HOME/current/deploy/on-prem/license-state"
  echo claimed >"$MESA_HOME/current/deploy/on-prem/license-state/platform.json"
  echo '{"version":"previous","releaseDir":""}' >"$MESA_HOME/config/current.json"
}

check() {
  if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FAILED=1; fi
}

run_upgrade() {
  local rc=0
  bash "$UPGRADE" "$@" >"$TMP/out.log" 2>&1 || rc=$?
  check "upgrade.sh exits 0 (got $rc)" "[[ $rc == 0 ]]"
  [[ "$rc" == 0 ]] || tail -3 "$TMP/out.log" | sed 's/^/       /'
}

assert_upgraded() {
  local label="$1" migration="$2" onprem="$MESA_HOME/current/deploy/on-prem"
  check "deploy/on-prem comes from $label" "grep -qx $label '$onprem/label.txt'"
  check "apply-migrations sees $migration" "grep -qx $migration '$MESA_HOME/seen-migrations'"
  check "stage keeps deploy/on-prem + migrations" \
    "[[ -d '$MESA_HOME/releases/new/deploy/on-prem' && -f '$MESA_HOME/releases/new/supabase/migrations/$migration' ]]"
  check "current.json version=new" "grep -q '\"version\": \"new\"' '$MESA_HOME/config/current.json'"
  check "current.json migrationsHead=$migration" "grep -q '\"migrationsHead\": \"$migration\"' '$MESA_HOME/config/current.json'"
  check ".env kept" "grep -qx SECRET=keep '$onprem/.env'"
  check "license-state kept" "grep -qx claimed '$onprem/license-state/platform.json'"
}

echo "== oci: release already pulled into the stage dir =="
make_store oci
make_tree "$MESA_HOME/releases/new" new 001_old.sql 002_new.sql
run_upgrade --image ghcr.io/x/web:new new "$MESA_HOME/releases/new"
assert_upgraded new 002_new.sql
check "current/apps/web untouched" "grep -qx previous '$MESA_HOME/current/apps/web/src.txt'"

echo "== zip: full pack outside MESA_HOME =="
make_store zip
make_tree "$TMP/pack" new 001_old.sql 002_new.sql
mkdir -p "$TMP/pack/apps/web"
echo new >"$TMP/pack/apps/web/src.txt"
run_upgrade "$TMP/pack"
assert_upgraded new 002_new.sql
check "current/apps/web replaced" "grep -qx new '$MESA_HOME/current/apps/web/src.txt'"

echo "== image: source is MESA_HOME/current =="
make_store image
run_upgrade --image ghcr.io/x/web:new new "$MESA_HOME/current"
assert_upgraded previous 001_old.sql

[[ "$FAILED" == 0 ]] && echo "PASS" || { echo "FAILED"; exit 1; }
