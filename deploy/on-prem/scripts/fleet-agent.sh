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
MESA_HOME="${MESA_HOME:-/opt/mesa}"
CONFIG_JSON="${ONPREM_DIR}/license-state/platform.json"
CURRENT_JSON="${MESA_HOME}/config/current.json"
LAST_UPGRADE_JSON="${MESA_HOME}/logs/LAST_UPGRADE.json"
LOCK_FILE="${MESA_FLEET_LOCK:-/run/mesa-fleet-agent.lock}"
MIN_DISK_FREE_MB="${MESA_MIN_DISK_FREE_MB:-10240}"

# Downloads a release's migrations and scripts from the registry.
ORAS_VERSION="1.3.0"
ORAS_SHA256_AMD64="6cdc692f929100feb08aa8de584d02f7bcc30ec7d88bc2adc2054d782db57c64"

install_oras() {
  command -v oras >/dev/null 2>&1 && return 0
  if [[ "$(uname -m)" != "x86_64" ]]; then
    echo "ERROR: install oras by hand on $(uname -m)." >&2
    return 1
  fi
  local tmp tgz
  tmp="$(mktemp -d)"
  tgz="${tmp}/oras.tar.gz"
  if curl -fsSL --retry 3 --max-time 300 -o "$tgz" \
      "https://github.com/oras-project/oras/releases/download/v${ORAS_VERSION}/oras_${ORAS_VERSION}_linux_amd64.tar.gz" \
    && echo "${ORAS_SHA256_AMD64}  ${tgz}" | sha256sum -c --quiet - \
    && tar -xzf "$tgz" -C "$tmp" oras \
    && install -m 0755 "${tmp}/oras" /usr/local/bin/oras; then
    rm -rf "$tmp"
    echo "Installed oras ${ORAS_VERSION}."
  else
    rm -rf "$tmp"
    echo "ERROR: oras not installed; platform upgrades will not run. Retry: sudo MESA_HOME=${MESA_HOME} $0 install-timer" >&2
    return 1
  fi
}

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
  install_oras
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

read_cfg_field() {
  python3 -c '
import json, sys
p, key = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(p))
    v = d.get(key)
    print("" if v is None else v)
except Exception:
    print("")
' "$1" "$2"
}

PLATFORM_URL="$(read_cfg_field "$CONFIG_JSON" "platformUrl")"
if [[ -z "$PLATFORM_URL" ]]; then
  PLATFORM_URL="$(read_cfg_field "$CONFIG_JSON" "licenseUrl")"
fi
CREDENTIAL="$(read_cfg_field "$CONFIG_JSON" "checkinCredential")"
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
  CURRENT_VER="$(read_cfg_field "$CURRENT_JSON" "version")"
  MIG_HEAD="$(read_cfg_field "$CURRENT_JSON" "migrationsHead")"
  VENDOR_COMMIT="$(read_cfg_field "$CURRENT_JSON" "supabaseVendorCommit")"
fi

LAST_ELAPSED=""
if [[ -f "$LAST_UPGRADE_JSON" ]]; then
  LAST_ELAPSED="$(read_cfg_field "$LAST_UPGRADE_JSON" "elapsedSeconds")"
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

# A release is the web image plus its migrations & deploy scripts; never apply one without the other.
REGISTRY_IMAGE="${MESA_WEB_IMAGE_REPO:-}"
RELEASE_REPO="${MESA_RELEASE_REPO:-}"
COSIGN_PUB="${MESA_COSIGN_PUBLIC_KEY:-}"
MISSING_CONFIG=()
[[ -n "$REGISTRY_IMAGE" ]] || MISSING_CONFIG+=(MESA_WEB_IMAGE_REPO)
[[ -n "$RELEASE_REPO" ]] || MISSING_CONFIG+=(MESA_RELEASE_REPO)
if ((${#MISSING_CONFIG[@]})); then
  report_task "failed" "preflight" "0" "null" "false" "config_missing" "set on mesa-fleet-agent.service: ${MISSING_CONFIG[*]}"
  exit 0
fi
IMAGE_REF="${REGISTRY_IMAGE}:${TARGET_VER}"
STAGE_DIR="${MESA_HOME}/releases/${TARGET_VER}"

# Stage (background download + verify) — safe during open service.
if [[ "$TASK_STATUS" == "queued" || "$TASK_STATUS" == "downloading" ]]; then
  report_task "downloading" "pulling_image" "25"
  if ! docker pull "$IMAGE_REF" >/dev/null 2>&1; then
    report_task "failed" "download" "25" "null" "false" "image_pull_failed" "failed to pull ${IMAGE_REF}"
    exit 0
  fi
  # Enforce cosign signature verification when store public key is provisioned.
  if [[ -n "$COSIGN_PUB" ]]; then
    if ! command -v cosign >/dev/null 2>&1; then
      report_task "failed" "verify" "35" "null" "false" "cosign_missing" "cosign binary required when MESA_COSIGN_PUBLIC_KEY is set"
      exit 0
    fi
    if ! cosign verify --key "$COSIGN_PUB" "$IMAGE_REF" >/dev/null 2>&1; then
      report_task "failed" "verify" "35" "null" "false" "signature_invalid" "cosign verification failed for ${IMAGE_REF}"
      exit 0
    fi
  fi
  # Pull matching SQL migrations & deploy scripts OCI artifact.
  if ! command -v oras >/dev/null 2>&1; then
    report_task "failed" "download" "40" "null" "false" "oras_missing" "oras binary required to pull ${RELEASE_REPO}"
    exit 0
  fi
  rm -rf "$STAGE_DIR"
  mkdir -p "$STAGE_DIR"
  if ! oras pull "${RELEASE_REPO}:${TARGET_VER}" -o "$STAGE_DIR" >/dev/null 2>&1; then
    report_task "failed" "download" "40" "null" "false" "release_pull_failed" "failed to pull ${RELEASE_REPO}:${TARGET_VER}"
    exit 0
  fi
  report_task "staged" "awaiting_window" "50"
fi

# Apply only when no open/billing table sessions exist — unless Ops explicitly
# marked this task force_apply=true (immediate upgrade, bypass dining window).
if [[ "$FORCE_APPLY" != "true" ]] && has_active_sessions; then
  echo "mesa-fleet-agent: active dining sessions exist; staying staged."
  exit 0
fi

START_S=$SECONDS
report_task "applying" "switching_image" "75"
if MESA_HOME="$MESA_HOME" "${ONPREM_DIR}/scripts/upgrade.sh" --image "$IMAGE_REF" "$TARGET_VER" "$STAGE_DIR"; then
  ELAPSED_S=$((SECONDS - START_S))
  report_task "committed" "done" "100" "$ELAPSED_S" "true"
else
  # Compatible-window auto-rollback (P2): if the previous version is safe for this
  # schema, immediately switch back to the previous image and report rolled_back.
  if [[ -n "$ROLLBACK_VER" ]]; then
    ROLLBACK_REF="${REGISTRY_IMAGE}:${ROLLBACK_VER}"
    echo "mesa-fleet-agent: upgrade failed; auto-rolling back to ${ROLLBACK_REF}..." >&2
    if MESA_HOME="$MESA_HOME" "${ONPREM_DIR}/scripts/upgrade.sh" --SkipBackup --image "$ROLLBACK_REF" "$ROLLBACK_VER" "${MESA_HOME}/current"; then
      ELAPSED_S=$((SECONDS - START_S))
      report_task "rolled_back" "auto_rollback_done" "100" "$ELAPSED_S" "true" "upgrade_failed_auto_rolled_back" "auto-rolled back to ${ROLLBACK_VER}"
      exit 0
    fi
  fi
  ELAPSED_S=$((SECONDS - START_S))
  report_task "failed" "apply" "75" "$ELAPSED_S" "true" "upgrade_script_failed" "upgrade.sh exited non-zero"
fi
