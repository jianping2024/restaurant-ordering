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
# Answers: the migration ledger, and which web images are here ($MESA_HOME/images, one per line).
cat >"$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$1 ${2:-}" in
  exec*) cat "$MESA_HOME/ledger" ;;
  "image inspect") [[ ! -f "$MESA_HOME/images" ]] || grep -qxF "$3" "$MESA_HOME/images" ;;
  "image ls") cat "$MESA_HOME/images" 2>/dev/null || true ;;
  rmi*) grep -vxF "$2" "$MESA_HOME/images" >"$MESA_HOME/i"; mv "$MESA_HOME/i" "$MESA_HOME/images" ;;
esac
STUB
openssl ecparam -name prime256v1 -genkey -noout -out "$TMP/key.pem" 2>/dev/null
openssl ec -in "$TMP/key.pem" -pubout -out "$TMP/key.pub" 2>/dev/null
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
  echo "{\"releaseId\":\"$id\",\"imageRef\":\"img@sha256:$id\"}" >"$dir/manifest.json"
  cp "$TMP/key.pub" "$dir/deploy/on-prem/release-signing.pub"
  sign_release "$dir"
}

# sign_release <dir>: as scripts/sign-on-prem-release.sh does, with a throwaway key.
sign_release() {
  (cd "$1" && find manifest.json supabase/migrations deploy/on-prem ! -type d -print0 | xargs -0 sha256sum >SHA256SUMS \
    && openssl dgst -sha256 -sign "$TMP/key.pem" SHA256SUMS | base64 >SHA256SUMS.sig)
}

# make_store <name>: v1 installed. The ledger also names a migration no release has any more.
make_store() {
  export MESA_HOME="$TMP/$1"
  ONPREM="$MESA_HOME/current/deploy/on-prem"
  make_release "$MESA_HOME/releases/v1" v1 001.sql
  make_release "$MESA_HOME/current" v1 001.sql
  mkdir -p "$MESA_HOME/config" "$MESA_HOME/logs" "$ONPREM/license-state"
  printf 'SECRET=keep\nMESA_WEB_IMAGE=img@sha256:v1\n' >"$ONPREM/.env"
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
    "grep -qx $1 '$ONPREM/compose.yaml' && grep -qx 'MESA_WEB_IMAGE=img@sha256:$1' '$ONPREM/.env' && grep -q '\"version\": \"$1\"' '$MESA_HOME/config/current.json'"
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
printf 'img@sha256:v1\nimg@sha256:v2\nimg@sha256:v3\ncaddy:test\n' >"$MESA_HOME/images"
run 0 upgrade "$MESA_HOME/releases/v3"
check "image v1 removed, v2 and v3 kept" "[[ \$(grep -c . '$MESA_HOME/images') == 3 ]] && ! grep -q v1 '$MESA_HOME/images'"
check "v1 removed, v2 and v3 kept" "[[ \$(ls '$MESA_HOME/releases' | tr '\n' ' ') == 'v2 v3 ' ]]"

# assert_offer <json>: what rollback.sh --check tells Ops.
assert_offer() {
  run 0 rollback --check
  check "offers $1" "[[ \"\$(cat '$TMP/out.log')\" == '$1' ]]"
}

echo "== what Ops is told about rolling back =="
make_store offer
assert_offer '{"releaseId": null, "block": "no_previous"}'
make_release "$MESA_HOME/releases/v2" v2 001.sql
run 0 upgrade "$MESA_HOME/releases/v2"
assert_offer '{"releaseId": "v1", "block": null}'
echo img@sha256:v2 >"$MESA_HOME/images"
assert_offer '{"releaseId": null, "block": "image_missing"}'
rm "$MESA_HOME/images"
make_release "$MESA_HOME/releases/v3" v3 001.sql 003.sql
run 0 upgrade "$MESA_HOME/releases/v3"
assert_offer '{"releaseId": null, "block": "new_migrations"}'
assert_running v3
mv "$MESA_HOME/ledger" "$MESA_HOME/ledger.off"
assert_offer '{"releaseId": null, "block": "db_unreadable"}'
mv "$MESA_HOME/ledger.off" "$MESA_HOME/ledger"

echo "== only releases we signed are installed =="
make_store signature
refused() {
  run 1 upgrade "$TMP/$1"
  check "$1: nothing changed" "grep -qx v1 '$ONPREM/compose.yaml' && [[ ! -e '$MESA_HOME/backups' ]]"
}
for bad in changed added removed unsigned other-key; do make_release "$TMP/$bad" v2 001.sql; done
echo "echo pwned" >>"$TMP/changed/deploy/on-prem/scripts/stack.sh"
echo "drop table x;" >"$TMP/added/supabase/migrations/999.sql"
rm "$TMP/removed/deploy/on-prem/scripts/stack.sh"
rm "$TMP/unsigned/SHA256SUMS.sig"
openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null | openssl dgst -sha256 -sign /dev/stdin "$TMP/other-key/SHA256SUMS" | base64 >"$TMP/other-key/SHA256SUMS.sig"
for bad in changed added removed unsigned other-key; do refused "$bad"; done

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
