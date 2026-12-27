#!/usr/bin/env bash
# fleet-agent.sh task handling against stub Ops, docker, oras and upgrade.sh (no network, DB or root).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILED=0

mkdir -p "$TMP/bin"
# Ops stub: logs each payload and always hands out the same task. $REFUSE: the reported status Ops
# refuses; $LOSE: the one that never arrives.
cat >"$TMP/bin/curl" <<'STUB'
#!/usr/bin/env bash
data=""
while [[ $# -gt 0 ]]; do [[ "$1" != --data ]] || data="$2"; shift; done
[[ -n "$data" ]] || exit 0   # health check
status="$(grep -oE '"status": "[a-z_]+"' <<<"$data" | cut -d'"' -f4)"
[[ -z "$status" || "$status" != "${LOSE:-}" ]] || exit 7
echo "$data" >>"$CASE_DIR/reports"
# $FORCE_FROM: 立即升级 is clicked just before this status is reported; unset = from the start.
force=true; [[ -z "${FORCE_FROM:-}" ]] || grep -q "\"status\": \"$FORCE_FROM\"" "$CASE_DIR/reports" || force=false
accepted=true; [[ -z "$status" || "$status" != "${REFUSE:-}" ]] || accepted=false
echo '{"taskUpdateAccepted":'$accepted',"activeTask":{"id":"t1","kind":"'"${KIND:-upgrade}"'","attempt_id":"a1","seq":0,"status":"'"$TASK_STATUS"'","target_release_id":"v2","force_apply":'"$force"'}}'
STUB
# Its database has one open table session.
printf '#!/bin/sh\necho "docker $*" >>"$CASE_DIR/calls"\ncase "$*" in *table_sessions*) echo 1 ;; esac\n' >"$TMP/bin/docker"
printf '#!/bin/sh\nexit 0\n' >"$TMP/bin/sleep"
openssl ecparam -name prime256v1 -genkey -noout -out "$TMP/key.pem" 2>/dev/null
# Registry stub: every pull yields a signed release that names itself $SERVED_ID; empty = pull fails.
cat >"$TMP/bin/oras" <<'STUB'
#!/usr/bin/env bash
echo "oras $*" >>"$CASE_DIR/calls"
[[ -n "$SERVED_ID" ]] || exit 1
dir="${*: -1}"
mkdir -p "$dir/deploy/on-prem" "$dir/supabase/migrations"
touch "$dir/deploy/on-prem/compose.yaml"
echo '{"releaseId":"'"$SERVED_ID"'","imageRef":"ghcr.io/x/web@sha256:abc"}' >"$dir/manifest.json"
cd "$dir"
sha256sum manifest.json deploy/on-prem/compose.yaml >SHA256SUMS
openssl dgst -sha256 -sign "$KEY" SHA256SUMS | base64 >SHA256SUMS.sig
[[ -z "${TAMPER:-}" ]] || echo x >>deploy/on-prem/compose.yaml
STUB
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH" KEY="$TMP/key.pem"

# make_case <case>: a store on v1 that may return to v0.
make_case() {
  export CASE_DIR="$TMP/$1" MESA_HOME="$TMP/$1/mesa"
  local onprem="$MESA_HOME/current/deploy/on-prem"
  mkdir -p "$onprem/scripts/lib" "$onprem/license-state" "$MESA_HOME/logs" "$MESA_HOME/config"
  touch "$CASE_DIR/reports" "$CASE_DIR/calls"
  cp "$REPO/deploy/on-prem/scripts/fleet-agent.sh" "$onprem/scripts/"
  cp "$REPO/deploy/on-prem/scripts/lib/release.sh" "$onprem/scripts/lib/"
  openssl ec -in "$KEY" -pubout -out "$onprem/release-signing.pub" 2>/dev/null
  # Both leave what the real ones leave: LAST_UPGRADE.json, and current.json on success.
  cat >"$onprem/scripts/upgrade.sh" <<'STUB'
#!/usr/bin/env bash
echo "upgrade $*" >>"$CASE_DIR/calls"
status=ok; [[ "${UPGRADE_RC:-0}" == 0 ]] || status=failed
echo '{"status":"'$status'","toVersion":"v2","phase":"health","detail":"no answer","migrationsApplied":false}' >"$MESA_HOME/logs/LAST_UPGRADE.json"
[[ "$status" == failed ]] || echo '{"version":"v2"}' >"$MESA_HOME/config/current.json"
exit "${UPGRADE_RC:-0}"
STUB
  cat >"$onprem/scripts/rollback.sh" <<'STUB'
#!/usr/bin/env bash
none='{"releaseId": null, "block": "no_previous"}'
if [[ "${1:-}" == --check ]]; then echo "${OFFER:-$none}"; exit 0; fi
echo "rollback $*" >>"$CASE_DIR/calls"
exit "${ROLLBACK_RC:-0}"
STUB
  chmod +x "$onprem/scripts/"*.sh
  echo '{"platformUrl":"http://ops.test","checkinCredential":"x"}' >"$onprem/license-state/platform.json"
  echo '{"version":"v1"}' >"$MESA_HOME/config/current.json"
}

# run_agent <task status> [release id the registry serves]; other conditions come from the environment.
run_agent() {
  TASK_STATUS="$1" SERVED_ID="${2-v2}" MESA_FLEET_LOCK="$CASE_DIR/lock" MESA_MIN_DISK_FREE_MB="${MIN_DISK:-0}" \
    MESA_RELEASE_REPO="${RELEASE_REPO-ghcr.io/x/release}" \
    bash "$MESA_HOME/current/deploy/on-prem/scripts/fleet-agent.sh" >"$CASE_DIR/out" 2>&1 || true
}

check() {
  if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FAILED=1; fi
}

assert_failed() {
  check "reports failed/$1" "tail -1 '$CASE_DIR/reports' | grep '\"status\": \"failed\"' | grep -q '\"errorCode\": \"$1\"'"
}
assert_reports() { check "reports $1" "tail -1 '$CASE_DIR/reports' | grep -q '\"status\": \"$1\"'"; }
assert_called() { check "runs: $1" "grep -qx '$1' '$CASE_DIR/calls'"; }
assert_not_called() { check "does not run: $1" "! grep -q '^$1' '$CASE_DIR/calls'"; }

for status in queued staged; do
  echo "== release repo missing, task $status =="
  make_case "no-repo-$status"
  RELEASE_REPO="" run_agent "$status"
  assert_failed config_missing
  check "nothing downloaded or applied" "! grep -qE '^(oras|upgrade|docker pull)' '$CASE_DIR/calls'"
done

echo "== normal upgrade =="
make_case ok
OFFER='{"releaseId": "v0", "block": null}' run_agent queued
RELEASE_DIR="$MESA_HOME/releases/v2"
assert_called "docker pull ghcr.io/x/web@sha256:abc"
check "release is in releases/v2" "[[ -f '$RELEASE_DIR/manifest.json' && ! -e '$RELEASE_DIR.part' ]]"
assert_called "upgrade $RELEASE_DIR"
assert_reports committed
check "tells Ops what it can return to" "head -1 '$CASE_DIR/reports' | grep -q '\"rollback\": {\"releaseId\": \"v0\", \"block\": null}'"

echo "== tables open: waits; 立即升级 clicked during the download is seen at once =="
make_case waits
echo POSTGRES_PASSWORD=db-secret >"$MESA_HOME/current/deploy/on-prem/.env"
FORCE_FROM=never run_agent queued
assert_reports staged
assert_not_called upgrade
check "password is not in the arguments" "grep -q table_sessions '$CASE_DIR/calls' && ! grep -q db-secret '$CASE_DIR/calls'"
make_case clicked
echo POSTGRES_PASSWORD=db-secret >"$MESA_HOME/current/deploy/on-prem/.env"
FORCE_FROM=staged run_agent queued
assert_reports committed

echo "== registry serves another release =="
make_case wrong
run_agent queued v3
assert_failed release_invalid
assert_not_called upgrade

echo "== release changed after signing =="
make_case tampered
TAMPER=1 run_agent queued
assert_failed signature_invalid
check "nothing pulled, kept or applied" "! grep -qE '^(docker pull|upgrade)' '$CASE_DIR/calls' && [[ ! -e '$MESA_HOME/releases/v2' ]]"

echo "== pull fails: a release already there survives =="
make_case offline
mkdir -p "$MESA_HOME/releases/v2"; touch "$MESA_HOME/releases/v2/keep"
run_agent queued ""
assert_failed release_pull_failed
check "old copy kept" "[[ -f '$MESA_HOME/releases/v2/keep' ]]"

echo "== staged release is gone =="
make_case gone
run_agent staged
assert_failed release_invalid

echo "== disk nearly full =="
make_case disk
MIN_DISK=999999999 run_agent queued
assert_failed disk_space_low

for status in downloading staged applying; do
  echo "== cancelled in Ops: '$status' is refused =="
  make_case "refuse-$status"
  REFUSE="$status" run_agent queued
  assert_not_called upgrade
  check "claims no result" "! grep -qE '\"status\": \"(committed|failed|rolled_back)\"' '$CASE_DIR/reports'"
done

echo "== Ops unreachable right before switching =="
make_case lost-applying
LOSE=applying run_agent queued
assert_not_called upgrade

echo "== upgrade fails, database allows the old version =="
make_case back
UPGRADE_RC=1 run_agent queued
assert_called "rollback "
assert_reports rolled_back
check "says where it failed" "tail -1 '$CASE_DIR/reports' | grep -q 'health, no answer'"

echo "== upgrade fails, database does not allow it =="
make_case failed
UPGRADE_RC=1 ROLLBACK_RC=3 run_agent queued
assert_failed upgrade_script_failed

echo "== the result does not reach Ops: sent again unchanged, nothing repeated =="
make_case lost-result
UPGRADE_RC=1 LOSE=rolled_back run_agent queued
check "kept on disk" "[[ -f '$MESA_HOME/logs/fleet-task-result' ]]"
: >"$CASE_DIR/calls"
run_agent applying
assert_reports rolled_back
assert_not_called upgrade
assert_not_called "rollback "
check "removed once delivered" "[[ ! -e '$MESA_HOME/logs/fleet-task-result' ]]"

echo "== power cut during an upgrade: healthy old version is not a success =="
make_case cut
echo '{"status":"running","toVersion":"v2","phase":"stack","migrationsApplied":false}' >"$MESA_HOME/logs/LAST_UPGRADE.json"
run_agent applying
assert_called "rollback "
assert_reports rolled_back

echo "== power cut after the upgrade was finished =="
make_case cut-done
echo '{"version":"v2"}' >"$MESA_HOME/config/current.json"
run_agent applying
assert_reports committed
assert_not_called upgrade

export KIND=rollback
BACK='{"releaseId": "v2", "block": null}'   # the stub's task always names v2
echo "== rollback from Ops: no download, no disk or repo needed =="
make_case ops-rollback
OFFER="$BACK" MIN_DISK=999999999 RELEASE_REPO="" run_agent queued
assert_called "rollback "
assert_reports committed
check "nothing downloaded" "! grep -qE '^(oras|docker pull|upgrade)' '$CASE_DIR/calls'"

echo "== rollback no longer possible =="
make_case no-rollback
OFFER='{"releaseId": null, "block": "new_migrations"}' run_agent queued
assert_failed rollback_unavailable
assert_not_called "rollback "

echo "== rollback cancelled in Ops =="
make_case rollback-cancelled
OFFER="$BACK" REFUSE=applying run_agent queued
assert_not_called "rollback "

echo "== rollback interrupted: repeated =="
make_case rollback-cut
OFFER="$BACK" run_agent applying
assert_called "rollback "
assert_reports committed

echo "== rollback fails =="
make_case rollback-fails
OFFER="$BACK" ROLLBACK_RC=1 run_agent queued
assert_failed rollback_script_failed

[[ "$FAILED" == 0 ]] && echo "PASS" || { echo "FAILED"; exit 1; }
