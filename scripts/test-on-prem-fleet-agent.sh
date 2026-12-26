#!/usr/bin/env bash
# fleet-agent.sh task handling against stub Ops, docker, oras and upgrade.sh (no network, DB or root).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

mkdir -p "$TMP/bin"
# Ops stub: logs each payload and always hands out one queued task.
cat >"$TMP/bin/curl" <<'STUB'
#!/usr/bin/env bash
while [[ $# -gt 0 ]]; do [[ "$1" == --data ]] && echo "$2" >>"$CASE_DIR/reports"; shift; done
echo '{"activeTask":{"id":"t1","attempt_id":"a1","seq":0,"status":"'"$TASK_STATUS"'","target_release_id":"v2","force_apply":true},"rollbackReleaseId":'"$ROLLBACK_JSON"'}'
STUB
printf '#!/bin/sh\necho "docker $*" >>"$CASE_DIR/calls"\n' >"$TMP/bin/docker"
# Registry stub: every pull yields a release that names itself $SERVED_ID; empty = pull fails.
cat >"$TMP/bin/oras" <<'STUB'
#!/usr/bin/env bash
echo "oras $*" >>"$CASE_DIR/calls"
[[ -n "$SERVED_ID" ]] || exit 1
dir="${*: -1}"
mkdir -p "$dir/deploy/on-prem" "$dir/supabase/migrations"
touch "$dir/deploy/on-prem/compose.yaml"
echo '{"releaseId":"'"$SERVED_ID"'","imageRef":"ghcr.io/x/web@sha256:abc"}' >"$dir/manifest.json"
STUB
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH"

# run_agent <case> <task status> <release repo> [release id the registry serves] [upgrade.sh exit code] [rollback version]
run_agent() {
  export CASE_DIR="$TMP/$1" TASK_STATUS="$2" SERVED_ID="${4-v2}" ROLLBACK_JSON=null
  [[ -z "${6:-}" ]] || ROLLBACK_JSON="\"$6\""
  local onprem="$CASE_DIR/mesa/current/deploy/on-prem"
  mkdir -p "$onprem/scripts/lib" "$onprem/license-state"
  touch "$CASE_DIR/reports" "$CASE_DIR/calls"
  cp "$REPO/deploy/on-prem/scripts/fleet-agent.sh" "$onprem/scripts/"
  cp "$REPO/deploy/on-prem/scripts/lib/release.sh" "$onprem/scripts/lib/"
  printf '#!/bin/sh\necho "upgrade $*" >>"$CASE_DIR/calls"\nexit %s\n' "${5:-0}" >"$onprem/scripts/upgrade.sh"
  printf '#!/bin/sh\necho "rollback $*" >>"$CASE_DIR/calls"\n' >"$onprem/scripts/rollback.sh"
  chmod +x "$onprem/scripts/"*.sh
  echo '{"platformUrl":"http://ops.test","checkinCredential":"x"}' >"$onprem/license-state/platform.json"
  MESA_HOME="$CASE_DIR/mesa" MESA_FLEET_LOCK="$CASE_DIR/lock" MESA_MIN_DISK_FREE_MB=0 MESA_RELEASE_REPO="$3" \
    bash "$onprem/scripts/fleet-agent.sh" >/dev/null 2>&1
}

check() {
  if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FAILED=1; fi
}

assert_failed() {
  check "reports failed/$1" "tail -1 '$CASE_DIR/reports' | grep '\"status\": \"failed\"' | grep -q '\"errorCode\": \"$1\"'"
}

for status in queued staged; do
  echo "== release repo missing, task $status =="
  run_agent "no-repo-$status" "$status" ""
  assert_failed config_missing
  check "nothing downloaded or applied" "[[ ! -s '$CASE_DIR/calls' ]]"
done

echo "== normal upgrade =="
run_agent ok queued ghcr.io/x/release
RELEASE_DIR="$CASE_DIR/mesa/releases/v2"
check "pulls the image the release names" "grep -qx 'docker pull ghcr.io/x/web@sha256:abc' '$CASE_DIR/calls'"
check "release is in releases/v2" "[[ -f '$RELEASE_DIR/manifest.json' && ! -e '$RELEASE_DIR.part' ]]"
check "upgrades from it" "grep -qx 'upgrade $RELEASE_DIR' '$CASE_DIR/calls'"
check "reports committed" "tail -1 '$CASE_DIR/reports' | grep -q '\"status\": \"committed\"'"

echo "== registry serves another release =="
run_agent wrong queued ghcr.io/x/release v3
assert_failed release_invalid
check "nothing applied" "! grep -q '^upgrade' '$CASE_DIR/calls'"

echo "== pull fails: a release already there survives =="
mkdir -p "$TMP/offline/mesa/releases/v2"; touch "$TMP/offline/mesa/releases/v2/keep"
run_agent offline queued ghcr.io/x/release ""
assert_failed release_pull_failed
check "old copy kept" "[[ -f '$CASE_DIR/mesa/releases/v2/keep' ]]"

echo "== staged release is gone =="
run_agent gone staged ghcr.io/x/release
assert_failed release_invalid

echo "== upgrade fails, no declared rollback =="
run_agent failed queued ghcr.io/x/release v2 1
assert_failed upgrade_script_failed
check "no rollback" "! grep -q '^rollback' '$CASE_DIR/calls'"

echo "== upgrade fails, rollback declared compatible =="
run_agent back queued ghcr.io/x/release v2 1 v1
check "rolls back" "grep -qx 'rollback --Force' '$CASE_DIR/calls'"
check "reports rolled_back" "tail -1 '$CASE_DIR/reports' | grep -q '\"status\": \"rolled_back\"'"

[[ "$FAILED" == 0 ]] && echo "PASS" || { echo "FAILED"; exit 1; }
