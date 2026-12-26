#!/usr/bin/env bash
# upgrade.sh + rollback.sh against a throwaway MESA_HOME with stub docker, stack and migrations
# (no Docker, DB, or root needed).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

mkdir -p "$TMP/bin"
for tool in chown systemctl sleep; do printf '#!/bin/sh\nexit 0\n' >"$TMP/bin/$tool"; done
# Health: fails while $MESA_HOME/unhealthy exists.
printf '#!/bin/sh\n[ ! -e "$MESA_HOME/unhealthy" ]\n' >"$TMP/bin/curl"
# The only docker call that needs an answer is the migration ledger.
printf '#!/bin/sh\n[ "$1" != exec ] || cat "$MESA_HOME/ledger"\n' >"$TMP/bin/docker"
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH"

# make_release <dir> <id> <migration...>
make_release() {
  local dir="$1" id="$2" scripts="$1/deploy/on-prem/scripts" s m
  shift 2
  mkdir -p "$scripts/lib" "$dir/supabase/migrations" "$dir/deploy/on-prem/vendor"
  echo "$id" >"$dir/deploy/on-prem/compose.yaml"
  # rsync skips files of equal size and time; real releases are never built in the same second.
  touch -t "2020010${id#v}0000" "$dir/deploy/on-prem/compose.yaml"
  echo "Pinned commit: 2b27ed0ab17ec74f17bfa2e4e54175e3a1f5b444" >"$dir/deploy/on-prem/vendor/SUPABASE_DOCKER_VENDOR.md"
  cp "$REPO/deploy/on-prem/scripts/"{upgrade,rollback}.sh "$scripts/"
  cp "$REPO/deploy/on-prem/scripts/lib/release.sh" "$scripts/lib/"
  for s in stack verify-on-prem-ready tunnel-health chain-sync fleet-agent; do
    printf '#!/bin/sh\n[ "$1" != config ] || echo caddy:test\n' >"$scripts/$s.sh"
  done
  printf '#!/bin/sh\necho x >>"$MESA_HOME/backups"\n' >"$scripts/backup-local.sh"
  # Like the real one: record every file of this version that is not in the ledger yet.
  printf '#!/bin/sh\ncat "$MESA_HOME/ledger" >"$MESA_HOME/l"; ls "$MESA_HOME/current/supabase/migrations" >>"$MESA_HOME/l"; sort -u "$MESA_HOME/l" >"$MESA_HOME/ledger"\n' \
    >"$scripts/apply-migrations.sh"
  chmod +x "$scripts/"*.sh
  for m in "$@"; do echo "select 1;" >"$dir/supabase/migrations/$m"; done
  echo "{\"releaseId\":\"$id\",\"imageRef\":\"img@$id\"}" >"$dir/manifest.json"
}

# make_store <name>: v1 installed. The ledger also names a migration no release has any more.
make_store() {
  export MESA_HOME="$TMP/$1"
  ONPREM="$MESA_HOME/current/deploy/on-prem"
  make_release "$MESA_HOME/releases/v1" v1 001.sql
  make_release "$MESA_HOME/current" v1 001.sql
  mkdir -p "$MESA_HOME/config" "$MESA_HOME/logs" "$ONPREM/license-state"
  printf 'SECRET=keep\nMESA_WEB_IMAGE=img@v1\n' >"$ONPREM/.env"
  echo claimed >"$ONPREM/license-state/platform.json"
  printf '000_gone.sql\n001.sql\n' >"$MESA_HOME/ledger"
  echo "{\"version\":\"v1\",\"releaseDir\":\"$MESA_HOME/releases/v1\"}" >"$MESA_HOME/config/current.json"
}

check() {
  if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FAILED=1; fi
}

# run <expected exit code> <script> [args]
run() {
  local want="$1" script="$2" rc=0
  shift 2
  bash "$ONPREM/scripts/$script.sh" "$@" >"$TMP/out.log" 2>&1 || rc=$?
  check "$script.sh exits $want (got $rc)" "[[ $rc == $want ]]"
  [[ "$rc" == "$want" ]] || tail -5 "$TMP/out.log" | sed 's/^/       /'
}

# assert_running <id>: files, image and recorded version all agree; settings and licence are kept.
assert_running() {
  check "files, image and current.json are $1" \
    "grep -qx $1 '$ONPREM/compose.yaml' && grep -qx 'MESA_WEB_IMAGE=img@$1' '$ONPREM/.env' && grep -q '\"version\": \"$1\"' '$MESA_HOME/config/current.json'"
  check ".env and licence kept" "grep -qx SECRET=keep '$ONPREM/.env' && grep -qx claimed '$ONPREM/license-state/platform.json'"
}

echo "== upgrade from the downloaded release, then back =="
make_store same-schema
make_release "$MESA_HOME/releases/v2" v2 001.sql
run 0 upgrade "$MESA_HOME/releases/v2"
assert_running v2
check "no migration reported" "grep -q '\"migrationsApplied\": false' '$MESA_HOME/logs/LAST_UPGRADE.json'"
check "backed up once" "[[ \$(wc -l <'$MESA_HOME/backups') -eq 1 ]]"
run 0 rollback
assert_running v1
check "no second backup" "[[ \$(wc -l <'$MESA_HOME/backups') -eq 1 ]]"
run 1 rollback
check "says there is nothing to return to" "grep -q 'No previous release' '$TMP/out.log'"

echo "== a failed rollback can be repeated =="
make_store retry
make_release "$MESA_HOME/releases/v2" v2 001.sql
run 0 upgrade "$MESA_HOME/releases/v2"
touch "$MESA_HOME/unhealthy"
run 1 rollback
rm "$MESA_HOME/unhealthy"
run 0 rollback
assert_running v1

echo "== release outside MESA_HOME, with a new migration =="
make_store new-schema
make_release "$TMP/download" v2 001.sql 002.sql
run 0 upgrade "$TMP/download"
assert_running v2
check "migration ran and is reported" "grep -qx 002.sql '$MESA_HOME/ledger' && grep -q '\"migrationsApplied\": true' '$MESA_HOME/logs/LAST_UPGRADE.json'"
run 3 rollback
check "names only the new migration" "grep -qx '  002.sql' '$TMP/out.log' && ! grep -q 000_gone '$TMP/out.log'"
assert_running v2
run 0 rollback --Force
assert_running v1
check "ledger untouched" "grep -qx 002.sql '$MESA_HOME/ledger'"

echo "== failed upgrade: back to the installed version =="
make_store broken
make_release "$MESA_HOME/releases/v2" v2 001.sql
touch "$MESA_HOME/unhealthy"
run 1 upgrade "$MESA_HOME/releases/v2"
check "current.json still v1" "grep -q '\"v1\"' '$MESA_HOME/config/current.json'"
rm "$MESA_HOME/unhealthy"
run 0 rollback
assert_running v1

echo "== only the running and the previous release are kept =="
make_store prune
make_release "$MESA_HOME/releases/v2" v2 001.sql
make_release "$MESA_HOME/releases/v3" v3 001.sql
run 0 upgrade "$MESA_HOME/releases/v2"
make_release "$MESA_HOME/releases/v3" v3 001.sql
run 0 upgrade "$MESA_HOME/releases/v3"
check "v1 removed, v2 and v3 kept" "[[ \$(ls '$MESA_HOME/releases' | tr '\n' ' ') == 'v2 v3 ' ]]"

echo "== files cannot be copied =="
make_store no-copy
make_release "$MESA_HOME/releases/v2" v2 001.sql
printf '#!/bin/sh\nexit 23\n' >"$TMP/bin/rsync"; chmod +x "$TMP/bin/rsync"
run 23 upgrade "$MESA_HOME/releases/v2"
rm "$TMP/bin/rsync"
check "recorded as failed" "grep -q '\"status\": \"failed\"' '$MESA_HOME/logs/LAST_UPGRADE.json'"

echo "== not a release =="
make_store incomplete
mkdir -p "$TMP/empty"
run 1 upgrade "$TMP/empty"
check "nothing changed" "grep -qx v1 '$ONPREM/compose.yaml'"

[[ "$FAILED" == 0 ]] && echo "PASS" || { echo "FAILED"; exit 1; }
