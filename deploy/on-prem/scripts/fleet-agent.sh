#!/usr/bin/env bash
# Mesa on-prem fleet upgrade heartbeat & reconciler agent (P1).
# Runs periodically via systemd timer (mesa-fleet-agent.timer).
#   - Sends independent heartbeat to Ops (/api/platform/upgrade/heartbeat)
#   - Reuses existing license-state/platform.json identity (no shadow credential)
#   - Holds flock so two instances can never run concurrently (L1)
#   - Reports monotonic seq per task attempt so reordered packets never regress (L3)
#
# Subcommands:
#   (default)       Run one heartbeat + reconcile pass
#   install-timer   Install & enable mesa-fleet-agent.service + .timer (root)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ONPREM_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=lib/release.sh
source "$SCRIPT_DIR/lib/release.sh"
CONFIG_JSON="${ONPREM_DIR}/license-state/platform.json"
LOCK_FILE="${MESA_FLEET_LOCK:-/run/mesa-fleet-agent.lock}"
MIN_DISK_FREE_MB="${MESA_MIN_DISK_FREE_MB:-10240}"

install_timer() {
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "ERROR: install-timer must run as root." >&2
    exit 1
  fi
  local svc="/etc/systemd/system/mesa-fleet-agent.service"
  local tmr="/etc/systemd/system/mesa-fleet-agent.timer"
  sed \
    -e "s|__MESA_HOME__|${MESA_HOME}|g" \
    -e "s|__ONPREM_DIR__|${ONPREM_DIR}|g" \
    "${ONPREM_DIR}/systemd/mesa-fleet-agent.service.in" >"$svc"
  cp "${ONPREM_DIR}/systemd/mesa-fleet-agent.timer" "$tmr"
  chmod +x "${ONPREM_DIR}/scripts/fleet-agent.sh"
  systemctl daemon-reload
  systemctl enable --now mesa-fleet-agent.timer
  echo "Enabled mesa-fleet-agent.timer (every 3 min)."
}

if [[ "${1:-}" == "install-timer" ]]; then
  install_timer
  exit 0
fi

# L1: local mutex — never run two heartbeat/reconcile passes at once.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "mesa-fleet-agent: another instance is running; exiting."
    exit 0
  fi
fi

# Read platform URL + check-in credential from the sole Mode B claim config.
if [[ ! -f "$CONFIG_JSON" ]]; then
  echo "mesa-fleet-agent: missing ${CONFIG_JSON} (store not claimed yet); skipping."
  exit 0
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 required for fleet-agent.sh" >&2
  exit 1
fi

PLATFORM_URL="$(json_field "$CONFIG_JSON" "platformUrl")"
if [[ -z "$PLATFORM_URL" ]]; then
  PLATFORM_URL="$(json_field "$CONFIG_JSON" "licenseUrl")"
fi
CREDENTIAL="$(json_field "$CONFIG_JSON" "checkinCredential")"
if [[ -z "$PLATFORM_URL" || -z "$CREDENTIAL" ]]; then
  echo "mesa-fleet-agent: platformUrl/checkinCredential missing in ${CONFIG_JSON}; skipping."
  exit 0
fi
PLATFORM_URL="${PLATFORM_URL%/}"
HEARTBEAT_URL="${PLATFORM_URL}/api/platform/upgrade/heartbeat"

CURRENT_VER=""
MIG_HEAD=""
VENDOR_COMMIT=""
if [[ -f "$CURRENT_JSON" ]]; then
  CURRENT_VER="$(json_field "$CURRENT_JSON" "version")"
  MIG_HEAD="$(json_field "$CURRENT_JSON" "migrationsHead")"
  VENDOR_COMMIT="$(json_field "$CURRENT_JSON" "supabaseVendorCommit")"
fi

LAST_ELAPSED=""
if [[ -f "$LAST_UPGRADE" ]]; then
  LAST_ELAPSED="$(json_field "$LAST_UPGRADE" "elapsedSeconds")"
fi

DISK_FREE_MB="$(df -Pm "$MESA_HOME" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
HOST_LABEL="$(hostname 2>/dev/null || echo "")"
AGENT_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

post_heartbeat() {
  local payload="$1"
  curl -fsS -m 15 -X POST "$HEARTBEAT_URL" \
    -H "Authorization: Bearer ${CREDENTIAL}" \
    -H "Content-Type: application/json" \
    --data "$payload"
}

make_payload() {
  local task_report_json="${1:-null}"
  python3 -c '
import json, sys
body = {
    "hostLabel": sys.argv[1] or None,
    "currentReleaseId": sys.argv[2] or None,
    "migrationsHead": sys.argv[3] or None,
    "supabaseVendorCommit": sys.argv[4] or None,
    "lastUpgradeElapsedSeconds": int(sys.argv[5]) if sys.argv[5].isdigit() else None,
    "diskFreeMb": int(sys.argv[6]) if sys.argv[6].isdigit() else None,
    "agentUtc": sys.argv[7],
}
tr = json.loads(sys.argv[8])
if tr is not None:
    body["taskReport"] = tr
print(json.dumps(body))
' "$HOST_LABEL" "$CURRENT_VER" "$MIG_HEAD" "$VENDOR_COMMIT" "$LAST_ELAPSED" "$DISK_FREE_MB" "$AGENT_UTC" "$task_report_json"
}

has_active_sessions() {
  local env_file="${ONPREM_DIR}/.env"
  [[ -f "$env_file" ]] || return 1
  local pg_pass pg_db count
  pg_pass=$(grep -E '^POSTGRES_PASSWORD=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=$(grep -E '^POSTGRES_DB=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=${pg_db:-postgres}
  [[ -n "$pg_pass" ]] || return 1
  count=$(docker exec -e PGPASSWORD="$pg_pass" "${MESA_DB_CONTAINER:-supabase-db}" \
    psql -U postgres -d "$pg_db" -v ON_ERROR_STOP=1 -q -tAc \
    "SELECT count(*) FROM public.table_sessions WHERE status IN ('open','billing');" 2>/dev/null | tr -d '[:space:]' || echo "1")
  [[ "$count" != "0" ]]
}

PAYLOAD="$(make_payload "null")"
RESP="$(post_heartbeat "$PAYLOAD")" || {
  echo "mesa-fleet-agent: heartbeat failed (${HEARTBEAT_URL})." >&2
  exit 0
}

TASK_ID="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print(t.get("id","") if t else "")' "$RESP")"
if [[ -z "$TASK_ID" ]]; then
  exit 0
fi

TASK_ATTEMPT="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print(t.get("attempt_id","") if t else "")' "$RESP")"
TASK_SEQ="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print(int(t.get("seq",0)) if t else 0)' "$RESP")"
TASK_STATUS="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print(t.get("status","") if t else "")' "$RESP")"
TARGET_VER="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print(t.get("target_release_id","") if t else "")' "$RESP")"
ROLLBACK_VER="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get("rollbackReleaseId") or "")' "$RESP")"
FORCE_APPLY="$(python3 -c 'import json,sys; t=json.loads(sys.argv[1]).get("activeTask"); print("true" if (t and t.get("force_apply")) else "false")' "$RESP")"

report_task() {
  local status="$1" phase="$2" pct="$3" elapsed="${4:-null}" mig="${5:-false}" err_code="${6:-}" err_detail="${7:-}"
  TASK_SEQ=$((TASK_SEQ + 1))
  local tr_json
  tr_json=$(python3 -c '
import json, sys
print(json.dumps({
    "taskId": sys.argv[1],
    "attemptId": sys.argv[2],
    "seq": int(sys.argv[3]),
    "status": sys.argv[4],
    "phase": sys.argv[5],
    "progressPct": int(sys.argv[6]),
    "elapsedSeconds": None if sys.argv[7] == "null" else int(sys.argv[7]),
    "migrationsApplied": sys.argv[8] == "true",
    "errorCode": sys.argv[9] or None,
    "errorDetail": sys.argv[10] or None,
}))
' "$TASK_ID" "$TASK_ATTEMPT" "$TASK_SEQ" "$status" "$phase" "$pct" "$elapsed" "$mig" "$err_code" "$err_detail")
  post_heartbeat "$(make_payload "$tr_json")" >/dev/null || true
}

# R19: refuse staging when disk space is below threshold.
if [[ -n "$DISK_FREE_MB" && "$DISK_FREE_MB" -lt "$MIN_DISK_FREE_MB" ]]; then
  report_task "failed" "preflight" "0" "null" "false" "disk_space_low" "free=${DISK_FREE_MB}MB < min=${MIN_DISK_FREE_MB}MB"
  exit 0
fi

# R16: crash/reboot reconciliation. Since we already hold flock, no upgrade.sh
# process is running; if the server still sees "applying", probe local health and
# report real status instead of leaving the store locked forever.
if [[ "$TASK_STATUS" == "applying" ]]; then
  if curl -sf "http://127.0.0.1:3000/api/health/live" >/dev/null 2>&1 \
    && curl -sf "http://127.0.0.1:3000/api/health/ready" >/dev/null 2>&1; then
    report_task "committed" "reconciled_after_restart" "100" "${LAST_ELAPSED:-null}" "true"
  else
    report_task "failed" "reconciled_after_restart" "0" "${LAST_ELAPSED:-null}" "true" "applying_interrupted" "store restarted while applying and health check is not ready"
  fi
  exit 0
fi

# A release names its own web image by digest, so one download decides everything that is installed.
RELEASE_REPO="${MESA_RELEASE_REPO:-}"
COSIGN_PUB="${MESA_COSIGN_PUBLIC_KEY:-}"
if [[ -z "$RELEASE_REPO" ]]; then
  report_task "failed" "preflight" "0" "null" "false" "config_missing" "set MESA_RELEASE_REPO on mesa-fleet-agent.service"
  exit 0
fi
STAGE_DIR="${RELEASES_DIR}/${TARGET_VER}"

# Stage (background download + verify) — safe during open service.
if [[ "$TASK_STATUS" == "queued" || "$TASK_STATUS" == "downloading" ]]; then
  report_task "downloading" "pulling_release" "25"
  if ! command -v oras >/dev/null 2>&1; then
    report_task "failed" "download" "25" "null" "false" "oras_missing" "run linux/init-store-machine.sh on the store"
    exit 0
  fi
  # Into a side directory: STAGE_DIR may be the release rollback.sh needs, so replace it only when complete.
  rm -rf "${STAGE_DIR}.part"
  mkdir -p "${STAGE_DIR}.part"
  if ! oras pull "${RELEASE_REPO}:${TARGET_VER}" -o "${STAGE_DIR}.part" >/dev/null 2>&1; then
    report_task "failed" "download" "25" "null" "false" "release_pull_failed" "failed to pull ${RELEASE_REPO}:${TARGET_VER}"
    exit 0
  fi
  if ! load_release "${STAGE_DIR}.part" || [[ "$RELEASE_ID" != "$TARGET_VER" ]]; then
    report_task "failed" "verify" "30" "null" "false" "release_invalid" "${RELEASE_REPO}:${TARGET_VER} is not release ${TARGET_VER}"
    exit 0
  fi
  rm -rf "$STAGE_DIR"
  mv "${STAGE_DIR}.part" "$STAGE_DIR"
  report_task "downloading" "pulling_image" "35"
  if ! docker pull "$RELEASE_IMAGE" >/dev/null 2>&1; then
    report_task "failed" "download" "35" "null" "false" "image_pull_failed" "failed to pull ${RELEASE_IMAGE}"
    exit 0
  fi
  # Enforce cosign signature verification when store public key is provisioned.
  if [[ -n "$COSIGN_PUB" ]]; then
    if ! command -v cosign >/dev/null 2>&1; then
      report_task "failed" "verify" "45" "null" "false" "cosign_missing" "cosign binary required when MESA_COSIGN_PUBLIC_KEY is set"
      exit 0
    fi
    if ! cosign verify --key "$COSIGN_PUB" "$RELEASE_IMAGE" >/dev/null 2>&1; then
      report_task "failed" "verify" "45" "null" "false" "signature_invalid" "cosign verification failed for ${RELEASE_IMAGE}"
      exit 0
    fi
  fi
  report_task "staged" "awaiting_window" "50"
fi

# Apply only when no open/billing table sessions exist — unless Ops explicitly
# marked this task force_apply=true (immediate upgrade, bypass dining window).
if [[ "$FORCE_APPLY" != "true" ]] && has_active_sessions; then
  echo "mesa-fleet-agent: active dining sessions exist; staying staged."
  exit 0
fi

if ! load_release "$STAGE_DIR"; then
  report_task "failed" "verify" "50" "null" "false" "release_invalid" "${STAGE_DIR} is incomplete"
  exit 0
fi
START_S=$SECONDS
report_task "applying" "switching_image" "75"
if MESA_HOME="$MESA_HOME" "${ONPREM_DIR}/scripts/upgrade.sh" "$STAGE_DIR"; then
  report_task "committed" "done" "100" "$((SECONDS - START_S))" "$(json_field "$LAST_UPGRADE" migrationsApplied)"
  exit 0
fi
MIGRATIONS_APPLIED="$(json_field "$LAST_UPGRADE" migrationsApplied)"
# Ops names a rollback version only when that release is declared to run on the new schema.
if [[ -n "$ROLLBACK_VER" ]]; then
  echo "mesa-fleet-agent: upgrade failed; rolling back to ${ROLLBACK_VER}..." >&2
  if MESA_HOME="$MESA_HOME" "${ONPREM_DIR}/scripts/rollback.sh" --Force; then
    report_task "rolled_back" "auto_rollback_done" "100" "$((SECONDS - START_S))" "$MIGRATIONS_APPLIED" "upgrade_failed_auto_rolled_back" "auto-rolled back to ${ROLLBACK_VER}"
    exit 0
  fi
fi
report_task "failed" "apply" "75" "$((SECONDS - START_S))" "$MIGRATIONS_APPLIED" "upgrade_script_failed" "upgrade.sh exited non-zero"
