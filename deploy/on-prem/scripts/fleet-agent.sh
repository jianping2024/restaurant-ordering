#!/usr/bin/env bash
# Mesa on-prem fleet upgrade heartbeat & reconciler agent (P1).
# Runs periodically via systemd timer (mesa-fleet-agent.timer).
#   - Sends independent heartbeat to Ops (/api/platform/upgrade/heartbeat)
#   - Reuses existing license-state/platform.json identity (no shadow credential)
#   - Holds flock so two instances can never run concurrently (L1)
#   - Reports monotonic seq per task attempt so reordered packets never regress (L3)
#   - Switches only after Ops confirmed the task, and keeps a result until Ops has it
#
# Subcommands:
#   (default)       Run one heartbeat + reconcile pass
#   install-timer   Install & enable mesa-fleet-agent.service + .timer (root)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ONPREM_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=lib/release.sh
source "$SCRIPT_DIR/lib/release.sh"
export MESA_HOME
CONFIG_JSON="${ONPREM_DIR}/license-state/platform.json"
UNSENT_RESULT="${MESA_HOME}/logs/fleet-task-result"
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
  systemctl enable mesa-fleet-agent.timer
  # restart: a timer that is already running must take over a changed interval.
  systemctl restart mesa-fleet-agent.timer
  echo "Enabled mesa-fleet-agent.timer (every 30 s)."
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

# Judged here, from this store's own files, image and database; Ops only shows it.
read_rollback_info() { ROLLBACK_INFO="$("${ONPREM_DIR}/scripts/rollback.sh" --check 2>/dev/null)" || ROLLBACK_INFO=null; }
read_rollback_info

DISK_FREE_MB="$(df -Pm "$MESA_HOME" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
HOST_LABEL="$(hostname 2>/dev/null || echo "")"
AGENT_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

post_heartbeat() {
  local payload="$1"
  # The credential goes through a pipe: arguments are visible to every user of the machine.
  curl -fsS -m 15 -X POST "$HEARTBEAT_URL" \
    -H @<(printf 'Authorization: Bearer %s\n' "$CREDENTIAL") \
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
    "diskFreeMb": int(sys.argv[5]) if sys.argv[5].isdigit() else None,
    "agentUtc": sys.argv[6],
}
rollback = json.loads(sys.argv[8])
if rollback is not None:
    body["rollback"] = rollback
tr = json.loads(sys.argv[7])
if tr is not None:
    body["taskReport"] = tr
print(json.dumps(body))
' "$HOST_LABEL" "$CURRENT_VER" "$MIG_HEAD" "$VENDOR_COMMIT" "$DISK_FREE_MB" "$AGENT_UTC" "$task_report_json" "$ROLLBACK_INFO"
}

has_active_sessions() {
  local env_file="${ONPREM_DIR}/.env"
  [[ -f "$env_file" ]] || return 1
  local pg_pass pg_db count
  pg_pass=$(grep -E '^POSTGRES_PASSWORD=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=$(grep -E '^POSTGRES_DB=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=${pg_db:-postgres}
  [[ -n "$pg_pass" ]] || return 1
  count=$(PGPASSWORD="$pg_pass" docker exec -e PGPASSWORD "${MESA_DB_CONTAINER:-supabase-db}" \
    psql -U postgres -d "$pg_db" -v ON_ERROR_STOP=1 -q -tAc \
    "SELECT count(*) FROM public.table_sessions WHERE status IN ('open','billing');" 2>/dev/null | tr -d '[:space:]' || echo "1")
  [[ "$count" != "0" ]]
}

PAYLOAD="$(make_payload "null")"
RESP="$(post_heartbeat "$PAYLOAD")" || {
  echo "mesa-fleet-agent: heartbeat failed (${HEARTBEAT_URL})." >&2
  exit 0
}

# response_field <key>: from Ops' answer, or from its activeTask as "activeTask.<key>"; empty when missing.
response_field() {
  python3 -c '
import json, sys
v = json.loads(sys.argv[1])
for key in sys.argv[2].split("."):
    v = (v or {}).get(key)
print("" if v is None else str(v).lower() if isinstance(v, bool) else v)
' "$RESP" "$1"
}

TASK_ID="$(response_field activeTask.id)"
if [[ -z "$TASK_ID" ]]; then
  rm -f "$UNSENT_RESULT"
  exit 0
fi
TASK_KIND="$(response_field activeTask.kind)"
TASK_ATTEMPT="$(response_field activeTask.attempt_id)"
TASK_SEQ="$(response_field activeTask.seq)"
TASK_STATUS="$(response_field activeTask.status)"
TARGET_VER="$(response_field activeTask.target_release_id)"
FORCE_APPLY="$(response_field activeTask.force_apply)"

# report_task <status> <phase> <pct> [elapsed] [migrated] [error code] [error detail]
# Succeeds only when Ops accepted it: a task that was cancelled meanwhile is refused.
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
  RESP="$(post_heartbeat "$(make_payload "$tr_json")")" || return 1
  [[ "$(response_field taskUpdateAccepted)" == true ]]
}

# Go on only with a task Ops still wants; otherwise the next pass asks again.
progress() {
  report_task "$@" && return 0
  echo "mesa-fleet-agent: Ops did not confirm '$1'; stopping here."
  exit 0
}

# Ends the task. The result is on disk until Ops has it, so a lost connection cannot change it.
finish() {
  printf '%s\0' "$TASK_ID" "$@" >"$UNSENT_RESULT"
  if report_task "$@"; then rm -f "$UNSENT_RESULT"; fi
  exit 0
}

if [[ -f "$UNSENT_RESULT" ]]; then
  UNSENT=()
  while IFS= read -r -d '' field; do UNSENT+=("$field"); done <"$UNSENT_RESULT"
  [[ "${UNSENT[0]:-}" != "$TASK_ID" ]] || finish "${UNSENT[@]:1}"
  rm -f "$UNSENT_RESULT"
fi

STAGE_DIR="${RELEASES_DIR}/${TARGET_VER}"

# Whether upgrade.sh (rollback.sh runs it too) last worked on this task's version.
worked_on_target() { [[ "$(json_field "$LAST_UPGRADE" toVersion)" == "$TARGET_VER" ]]; }

# The upgrade did not succeed: put the installed version back when the database allows it.
recover() {
  local migrated detail
  migrated="$(json_field "$LAST_UPGRADE" migrationsApplied)"
  detail="$1: $(json_field "$LAST_UPGRADE" phase), $(json_field "$LAST_UPGRADE" detail)"
  if worked_on_target && "${ONPREM_DIR}/scripts/rollback.sh"; then
    finish rolled_back auto_rollback_done 100 "$SECONDS" "$migrated" "$1" "$detail"
  fi
  finish failed apply 75 "$SECONDS" "$migrated" "$1" "$detail"
}

run_rollback() {
  local offered
  offered="$(python3 -c 'import json,sys; print((json.loads(sys.argv[1]) or {}).get("releaseId") or "")' "$ROLLBACK_INFO")"
  # An interrupted rollback is repeated: rollback.sh still names the same version.
  [[ "$offered" == "$TARGET_VER" ]] \
    || finish failed preflight 0 null false rollback_unavailable "this store cannot return to ${TARGET_VER}: ${ROLLBACK_INFO}"
  progress applying switching_image 75
  SECONDS=0
  "${ONPREM_DIR}/scripts/rollback.sh" && finish committed done 100 "$SECONDS"
  finish failed apply 75 "$SECONDS" false rollback_script_failed "$(json_field "$LAST_UPGRADE" phase), $(json_field "$LAST_UPGRADE" detail)"
}

# Holding the lock, so no upgrade.sh is running: this task was cut off (power, reboot) or never began.
if [[ "$TASK_STATUS" == applying ]]; then
  # Right after a boot the database may still be starting; what can be done depends on it.
  for _ in $(seq 1 60); do
    installed_migrations >/dev/null && break
    sleep 3
  done
  read_rollback_info
  if [[ "$CURRENT_VER" == "$TARGET_VER" ]] && wait_web_ready; then
    finish committed reconciled_after_restart 100 "$(json_field "$LAST_UPGRADE" elapsedSeconds)" "$(json_field "$LAST_UPGRADE" migrationsApplied)"
  fi
  if [[ "$TASK_KIND" != rollback ]] && worked_on_target && [[ "$(json_field "$LAST_UPGRADE" status)" == running ]]; then
    recover applying_interrupted
  fi
fi

if [[ "$TASK_KIND" == rollback ]]; then
  if [[ "$FORCE_APPLY" != true ]] && has_active_sessions; then
    echo "mesa-fleet-agent: active dining sessions exist; rollback waits."
    exit 0
  fi
  run_rollback
fi

# R19: refuse staging when disk space is below threshold.
if [[ -n "$DISK_FREE_MB" && "$DISK_FREE_MB" -lt "$MIN_DISK_FREE_MB" ]]; then
  finish failed preflight 0 null false disk_space_low "free=${DISK_FREE_MB}MB < min=${MIN_DISK_FREE_MB}MB"
fi

# A release names its own web image by digest, so one download decides everything that is installed.
RELEASE_REPO="${MESA_RELEASE_REPO:-}"
if [[ -z "$RELEASE_REPO" ]]; then
  finish failed preflight 0 null false config_missing "set MESA_RELEASE_REPO on mesa-fleet-agent.service"
fi

# Stage (background download + verify) — safe during open service.
if [[ "$TASK_STATUS" == queued || "$TASK_STATUS" == downloading ]]; then
  progress downloading pulling_release 25
  command -v oras >/dev/null 2>&1 \
    || finish failed download 25 null false oras_missing "run linux/init-store-machine.sh on the store"
  # Into a side directory: STAGE_DIR may be the release rollback.sh needs, so replace it only when complete.
  rm -rf "${STAGE_DIR}.part"
  mkdir -p "${STAGE_DIR}.part"
  oras pull "${RELEASE_REPO}:${TARGET_VER}" -o "${STAGE_DIR}.part" >/dev/null 2>&1 \
    || finish failed download 25 null false release_pull_failed "failed to pull ${RELEASE_REPO}:${TARGET_VER}"
  verify_release "${STAGE_DIR}.part" \
    || finish failed verify 30 null false signature_invalid "${RELEASE_REPO}:${TARGET_VER} is not signed by us"
  if ! load_release "${STAGE_DIR}.part" || [[ "$RELEASE_ID" != "$TARGET_VER" ]]; then
    finish failed verify 30 null false release_invalid "${RELEASE_REPO}:${TARGET_VER} is not release ${TARGET_VER}"
  fi
  rm -rf "$STAGE_DIR"
  mv "${STAGE_DIR}.part" "$STAGE_DIR"
  progress downloading pulling_image 35
  docker pull "$RELEASE_IMAGE" >/dev/null 2>&1 \
    || finish failed download 35 null false image_pull_failed "failed to pull ${RELEASE_IMAGE}"
  progress staged awaiting_window 50
  # Ops' answer to that report: 立即升级 may have been clicked during the download.
  FORCE_APPLY="$(response_field activeTask.force_apply)"
fi

# Apply only when no open/billing table sessions exist — unless Ops explicitly
# marked this task force_apply=true (immediate upgrade, bypass dining window).
if [[ "$FORCE_APPLY" != true ]] && has_active_sessions; then
  echo "mesa-fleet-agent: active dining sessions exist; staying staged."
  exit 0
fi

load_release "$STAGE_DIR" \
  || finish failed verify 50 null false release_invalid "${STAGE_DIR} is incomplete"
progress applying switching_image 75
SECONDS=0
if "${ONPREM_DIR}/scripts/upgrade.sh" "$STAGE_DIR"; then
  finish committed done 100 "$SECONDS" "$(json_field "$LAST_UPGRADE" migrationsApplied)"
fi
recover upgrade_script_failed
