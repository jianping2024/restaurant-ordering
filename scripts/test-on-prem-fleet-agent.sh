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
echo '{"activeTask":{"id":"t1","attempt_id":"a1","seq":0,"status":"'"$TASK_STATUS"'","target_release_id":"v2","force_apply":true},"rollbackReleaseId":null}'
STUB
printf '#!/bin/sh\necho "docker $*" >>"$CASE_DIR/calls"\n' >"$TMP/bin/docker"
printf '#!/bin/sh\necho "oras $*" >>"$CASE_DIR/calls"\n' >"$TMP/bin/oras"
chmod +x "$TMP/bin/"*
export PATH="$TMP/bin:$PATH"

# run_agent <case> <task status> <image repo> <release repo>
run_agent() {
  export CASE_DIR="$TMP/$1" TASK_STATUS="$2"
  local onprem="$CASE_DIR/mesa/current/deploy/on-prem"
  mkdir -p "$onprem/scripts" "$onprem/license-state"
  touch "$CASE_DIR/reports" "$CASE_DIR/calls"
  cp "$REPO/deploy/on-prem/scripts/fleet-agent.sh" "$onprem/scripts/"
  printf '#!/bin/sh\necho "upgrade $*" >>"$CASE_DIR/calls"\n' >"$onprem/scripts/upgrade.sh"
  chmod +x "$onprem/scripts/upgrade.sh"
  echo '{"platformUrl":"http://ops.test","checkinCredential":"x"}' >"$onprem/license-state/platform.json"
  MESA_HOME="$CASE_DIR/mesa" MESA_FLEET_LOCK="$CASE_DIR/lock" MESA_MIN_DISK_FREE_MB=0 \
    MESA_WEB_IMAGE_REPO="$3" MESA_RELEASE_REPO="$4" \
    bash "$onprem/scripts/fleet-agent.sh" >/dev/null
}

check() {
  if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FAILED=1; fi
}

assert_config_missing() {
  check "reports failed/config_missing naming $1" \
    "tail -1 '$CASE_DIR/reports' | grep '\"status\": \"failed\"' | grep '\"errorCode\": \"config_missing\"' | grep -q '$1'"
  check "nothing downloaded or applied" "[[ ! -s '$CASE_DIR/calls' ]]"
}

echo "== release repo missing =="
run_agent no-release queued ghcr.io/x/web ""
assert_config_missing MESA_RELEASE_REPO

echo "== image repo missing =="
run_agent no-image queued "" ghcr.io/x/release
assert_config_missing MESA_WEB_IMAGE_REPO

echo "== already staged, release repo missing =="
run_agent staged-no-release staged ghcr.io/x/web ""
assert_config_missing MESA_RELEASE_REPO

echo "== both configured =="
run_agent ok queued ghcr.io/x/web ghcr.io/x/release
RELEASE_DIR="$CASE_DIR/mesa/releases/v2"
check "pulls image" "grep -qx 'docker pull ghcr.io/x/web:v2' '$CASE_DIR/calls'"
check "pulls release into releases/v2" "grep -qx 'oras pull ghcr.io/x/release:v2 -o $RELEASE_DIR' '$CASE_DIR/calls'"
check "upgrades from the pulled release" "grep -qx 'upgrade --image ghcr.io/x/web:v2 v2 $RELEASE_DIR' '$CASE_DIR/calls'"
check "reports committed" "tail -1 '$CASE_DIR/reports' | grep -q '\"status\": \"committed\"'"

[[ "$FAILED" == 0 ]] && echo "PASS" || { echo "FAILED"; exit 1; }
