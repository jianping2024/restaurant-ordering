#!/usr/bin/env bash
# On-prem store -> Central HQ scheduled chain sync wrapper.
# - Default (15-min timer): syncs last 3 days (fast, idempotent).
# - First-time historical backfill: ./scripts/chain-sync.sh --backfill-months 6
#   (slices history into 15-day batches so half-year stores like Pirata never timeout).
# Non-fatal to local store operations; uses flock to prevent overlapping runs.
set -euo pipefail

ONPREM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ONPREM_DIR}/.env"
if [[ -n "${MESA_HOME:-}" && -f "${MESA_HOME}/current/deploy/on-prem/.env" ]]; then
  ENV_FILE="${MESA_HOME}/current/deploy/on-prem/.env"
fi

if [[ "${1:-}" == "install-timer" ]]; then
  if [[ "$(id -u)" -ne 0 ]]; then
    echo "install-timer requires root (use sudo)" >&2
    exit 1
  fi
  MESA_HOME_EFF="${MESA_HOME:-/opt/mesa}"
  SVC_TPL="${ONPREM_DIR}/systemd/mesa-chain-sync.service.in"
  TMR_SRC="${ONPREM_DIR}/systemd/mesa-chain-sync.timer"
  [[ -f "$SVC_TPL" && -f "$TMR_SRC" ]] || { echo "missing systemd templates" >&2; exit 1; }
  sed -e "s|__MESA_HOME__|${MESA_HOME_EFF}|g" -e "s|__ONPREM_DIR__|${ONPREM_DIR}|g" \
    "$SVC_TPL" >/etc/systemd/system/mesa-chain-sync.service
  cp "$TMR_SRC" /etc/systemd/system/mesa-chain-sync.timer
  systemctl daemon-reload
  systemctl enable --now mesa-chain-sync.timer >/dev/null
  echo "enabled mesa-chain-sync.timer (every 15 min)"
  exit 0
fi

LOCK_FILE="/tmp/mesa-chain-sync.lock"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another chain-sync run is already in progress — skipping."
  exit 0
fi

BASE_URL="${MESA_CHAIN_SYNC_BASE_URL:-http://127.0.0.1:3000}"
BASE_URL="${BASE_URL%/}"

CRON_SECRET="${CRON_SECRET:-}"
if [[ -z "$CRON_SECRET" && -f "$ENV_FILE" ]]; then
  CRON_SECRET=$(grep -E '^CRON_SECRET=' "$ENV_FILE" | head -1 | cut -d= -f2- || true)
fi

if [[ -z "$CRON_SECRET" ]]; then
  echo "CRON_SECRET missing in ${ENV_FILE}" >&2
  exit 1
fi

run_chunk() {
  local query="$1"
  local url="${BASE_URL}/api/cron/chain-sync?${query}"
  local out
  out=$(curl -fsS --max-time 25 -X POST \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    "$url")
  echo "[$(date -Iseconds)] ${query} -> ${out}"
}

if [[ "${1:-}" == "--backfill-months" ]]; then
  MONTHS="${2:-6}"
  TOTAL_DAYS=$(( MONTHS * 31 ))
  CHUNK_DAYS=15
  echo "Starting historical backfill: last ${MONTHS} months (~${TOTAL_DAYS} days) in ${CHUNK_DAYS}-day chunks..."
  offset="$TOTAL_DAYS"
  while (( offset > 0 )); do
    end_offset=$(( offset - CHUNK_DAYS + 1 ))
    if (( end_offset < 0 )); then end_offset=0; fi
    from_date="$(date -u -d "${offset} days ago" +%Y-%m-%d)"
    to_date="$(date -u -d "${end_offset} days ago" +%Y-%m-%d)"
    run_chunk "from=${from_date}&to=${to_date}"
    offset=$(( offset - CHUNK_DAYS ))
  done
  echo "Backfill complete."
else
  run_chunk "days=3"
fi
