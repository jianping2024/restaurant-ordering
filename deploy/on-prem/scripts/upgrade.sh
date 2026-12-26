#!/usr/bin/env bash
# Mode B / on-prem upgrade (step ⑦a).
# Flow: preflight → local backup → stage release → apply incremental migrations → rebuild web → health.
# Does NOT auto-upgrade Supabase vendor major versions (see images.lock).
set -euo pipefail

UPGRADE_START_SECONDS=$SECONDS
format_elapsed() {
  local s="${1:-0}"
  if (( s >= 60 )); then
    printf '%dm %ds' "$(( s / 60 ))" "$(( s % 60 ))"
  else
    printf '%ds' "$s"
  fi
}

ONPREM_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SKIP_BACKUP=0
SKIP_BUILD=0
IMAGE_REF=""
IMAGE_VERSION=""
SOURCE=""

usage() {
  cat <<EOF
Usage: $0 [--SkipBackup] [--SkipBuild] [--image <ref> <version>] <source-pack-dir>

  --image <ref> <ver>  Switch web to a prebuilt image/digest (skips local next build).
  source-pack-dir      Unpacked mesa-on-prem-<ver>/ (has manifest.json + deploy/on-prem/)
                       or a deploy/on-prem tree itself.

Env:
  MESA_HOME     If set, stage under \$MESA_HOME/releases/<ver> and sync to current/
  BACKUP_ROOT   Passed through to backup-local.sh
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --SkipBackup) SKIP_BACKUP=1; shift ;;
    --SkipBuild) SKIP_BUILD=1; shift ;;
    --image)
      IMAGE_REF="${2:?--image requires image ref}"
      IMAGE_VERSION="${3:?--image requires version}"
      shift 3
      ;;
    -h|--help) usage; exit 0 ;;
    *)
      if [[ -z "$SOURCE" ]]; then SOURCE=$1; shift
      else echo "Unexpected: $1" >&2; usage; exit 2
      fi
      ;;
  esac
done

if [[ -z "$SOURCE" || ! -d "$SOURCE" ]]; then
  usage
  exit 2
fi
SOURCE="$(cd "$SOURCE" && pwd)"

# Resolve pack root vs on-prem dir
SRC_ONPREM=""
MANIFEST=""
if [[ -f "$SOURCE/manifest.json" && -d "$SOURCE/deploy/on-prem" ]]; then
  SRC_ONPREM="$SOURCE/deploy/on-prem"
  MANIFEST="$SOURCE/manifest.json"
elif [[ -f "$SOURCE/compose.yaml" && -d "$SOURCE/scripts" ]]; then
  SRC_ONPREM="$SOURCE"
  if [[ -f "$SOURCE/../../manifest.json" ]]; then
    MANIFEST="$(cd "$SOURCE/../.." && pwd)/manifest.json"
  fi
else
  echo "Unrecognized source layout: $SOURCE" >&2
  exit 2
fi

if [[ -n "${MESA_HOME:-}" ]]; then
  TARGET_ONPREM="${MESA_HOME}/current/deploy/on-prem"
  LOG_DIR="${MESA_HOME}/logs"
  RELEASES="${MESA_HOME}/releases"
  CURRENT_JSON="${MESA_HOME}/config/current.json"
else
  TARGET_ONPREM="$ONPREM_DIR"
  LOG_DIR="${ONPREM_DIR}/logs"
  RELEASES="${ONPREM_DIR}/.releases"
  CURRENT_JSON="${ONPREM_DIR}/current.json"
fi
mkdir -p "$LOG_DIR" "$RELEASES"
LAST_UPGRADE="${LOG_DIR}/LAST_UPGRADE.json"

json_str() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

write_upgrade() {
  local status="$1"
  local phase="$2"
  local detail="$3"
  local migrations="${4:-false}"
  local elapsed_s=$(( SECONDS - UPGRADE_START_SECONDS ))
  cat >"$LAST_UPGRADE" <<JSON
{
  "schemaVersion": 1,
  "status": "$(json_str "$status")",
  "phase": "$(json_str "$phase")",
  "detail": "$(json_str "$detail")",
  "migrationsApplied": ${migrations},
  "elapsedSeconds": ${elapsed_s},
  "fromVersion": "$(json_str "${FROM_VERSION:-}")",
  "toVersion": "$(json_str "${TO_VERSION:-}")",
  "previousRelease": "$(json_str "${PREV_RELEASE:-}")",
  "finishedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
}

read_version_from_manifest() {
  local f="$1"
  if [[ -f "$f" ]] && command -v python3 >/dev/null 2>&1; then
    python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version",""))' "$f" 2>/dev/null || true
  elif [[ -f "$f" ]]; then
    grep -E '"version"' "$f" | head -1 | sed 's/.*: *"\([^"]*\)".*/\1/' || true
  fi
}

migrations_head() {
  local dir="$1"
  ls -1 "$dir"/supabase/migrations/*.sql 2>/dev/null | xargs -n1 basename 2>/dev/null | sort | tail -1 || true
}

FROM_VERSION=""
PREV_RELEASE=""
if [[ -f "$CURRENT_JSON" ]]; then
  FROM_VERSION=$(read_version_from_manifest "$CURRENT_JSON")
  if command -v python3 >/dev/null 2>&1; then
    PREV_RELEASE=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("releaseDir") or "")' "$CURRENT_JSON" 2>/dev/null || true)
  fi
fi
if [[ -n "$IMAGE_VERSION" ]]; then
  TO_VERSION="$IMAGE_VERSION"
else
  TO_VERSION=$(read_version_from_manifest "$MANIFEST")
fi
if [[ -z "$TO_VERSION" ]]; then
  TO_VERSION="$(date -u +%Y%m%dT%H%M%SZ)"
fi

MIGRATIONS_APPLIED=false

if [[ ! -f "${TARGET_ONPREM}/.env" ]]; then
  write_upgrade "failed" "preflight" "missing target .env — install first" "false"
  echo "Missing ${TARGET_ONPREM}/.env" >&2
  exit 1
fi

write_upgrade "running" "started" "upgrade begun" "false"
on_err() {
  write_upgrade "failed" "aborted" "upgrade aborted" "${MIGRATIONS_APPLIED}"
}
trap on_err ERR

if [[ "$SKIP_BACKUP" != "1" ]]; then
  write_upgrade "running" "backup" "running local backup" "false"
  echo "== backup =="
  if [[ -x "${TARGET_ONPREM}/scripts/backup-local.sh" ]]; then
    (cd "$TARGET_ONPREM" && MESA_HOME="${MESA_HOME:-}" ./scripts/backup-local.sh)
  else
    (cd "$ONPREM_DIR" && MESA_HOME="${MESA_HOME:-}" ./scripts/backup-local.sh)
  fi
fi

STAGE="${RELEASES}/${TO_VERSION}"
echo "== stage ${STAGE} =="
# fleet-agent pulls the release artifact straight into the stage dir; wiping it would delete the source.
if [[ "$SRC_ONPREM" -ef "$STAGE/deploy/on-prem" ]]; then
  echo "Source is already the stage dir — using it in place."
else
  rm -rf "$STAGE"
  mkdir -p "$STAGE"

  if [[ -f "$SOURCE/manifest.json" ]]; then
    # Full pack: copy pack root essentials
    rsync -a --delete \
      --exclude '.env' \
      --exclude 'vendor/supabase-docker/volumes/db/data' \
      --exclude 'vendor/supabase-docker/volumes/storage' \
      --exclude 'backups' \
      --exclude 'data' \
      "$SOURCE/" "$STAGE/"
  else
    mkdir -p "$STAGE/deploy"
    rsync -a --delete \
      --exclude '.env' \
      --exclude 'vendor/supabase-docker/volumes/db/data' \
      --exclude 'vendor/supabase-docker/volumes/storage' \
      --exclude 'backups' \
      "$SRC_ONPREM/" "$STAGE/deploy/on-prem/"
    cat >"$STAGE/manifest.json" <<EOF
{"name":"mesa-on-prem","version":"${TO_VERSION}","kind":"7a-upgrade-stage","createdAt":"$(date -u +%Y-%m-%dT%H:%M:%SZ)"}
EOF
  fi
fi

STAGED_ONPREM="$STAGE/deploy/on-prem"
if [[ ! -d "$STAGED_ONPREM" ]]; then
  write_upgrade "failed" "stage" "staged deploy/on-prem missing" "false"
  exit 1
fi

# Preserve live .env + durable license check-in state (claim writes platform.json here)
ENV_BAK=""
LICENSE_STATE_BAK=""
if [[ -f "${TARGET_ONPREM}/.env" ]]; then
  ENV_BAK=$(mktemp)
  cp "${TARGET_ONPREM}/.env" "$ENV_BAK"
fi
if [[ -d "${TARGET_ONPREM}/license-state" ]]; then
  LICENSE_STATE_BAK=$(mktemp -d)
  cp -a "${TARGET_ONPREM}/license-state/." "${LICENSE_STATE_BAK}/"
fi

echo "== sync staged → ${TARGET_ONPREM} =="
write_upgrade "running" "sync" "syncing release files" "false"
# Keep vendor volumes / data junctions intact: exclude volume data paths
rsync -a \
  --exclude '.env' \
  --exclude 'license-state' \
  --exclude 'vendor/supabase-docker/volumes/db/data' \
  --exclude 'vendor/supabase-docker/volumes/storage' \
  --exclude 'backups' \
  "${STAGED_ONPREM}/" "${TARGET_ONPREM}/"
if [[ -n "$ENV_BAK" ]]; then
  cp "$ENV_BAK" "${TARGET_ONPREM}/.env"
  rm -f "$ENV_BAK"
fi
mkdir -p "${TARGET_ONPREM}/license-state"
if [[ -n "$LICENSE_STATE_BAK" ]]; then
  cp -a "${LICENSE_STATE_BAK}/." "${TARGET_ONPREM}/license-state/"
  rm -rf "$LICENSE_STATE_BAK"
fi
# web 容器 USER nextjs (uid/gid 1001) 写 /mesa-license-state/platform.json；sudo 建目录默认 root → EACCES
chown -R 1001:1001 "${TARGET_ONPREM}/license-state"
chmod 775 "${TARGET_ONPREM}/license-state"

# After sync: new verify script is on target. Missing platform.json must NOT block upgrade
# (recovery is /setup claim). Incomplete existing file still fails closed.
write_upgrade "running" "preflight" "verify-on-prem-ready upgrade" "false"
(cd "$TARGET_ONPREM" && ./scripts/verify-on-prem-ready.sh upgrade) || {
  write_upgrade "failed" "preflight" "verify-on-prem-ready upgrade failed" "false"
  exit 1
}

# apply-migrations reads MESA_HOME/current/supabase/migrations. OCI releases and full
# packs both ship migrations; only full packs ship apps/web.
if [[ -n "${MESA_HOME:-}" && -d "$STAGE/supabase/migrations" ]]; then
  mkdir -p "${MESA_HOME}/current/supabase/migrations"
  rsync -a --delete "$STAGE/supabase/migrations/" "${MESA_HOME}/current/supabase/migrations/"
fi

# If pack includes apps/web, sync into MESA_HOME/current for image rebuild context
if [[ -n "${MESA_HOME:-}" && -d "$STAGE/apps/web" ]]; then
  mkdir -p "${MESA_HOME}/current/apps" "${MESA_HOME}/current/packages"
  rsync -a --delete --exclude node_modules --exclude .next "$STAGE/apps/web/" "${MESA_HOME}/current/apps/web/"
  [[ -d "$STAGE/packages/shared" ]] && rsync -a --delete --exclude node_modules "$STAGE/packages/shared/" "${MESA_HOME}/current/packages/shared/"
  [[ -d "$STAGE/packages/ui" ]] && rsync -a --delete --exclude node_modules "$STAGE/packages/ui/" "${MESA_HOME}/current/packages/ui/"
  [[ -f "$STAGE/package.json" ]] && cp "$STAGE/package.json" "${MESA_HOME}/current/package.json"
  [[ -f "$STAGE/package-lock.json" ]] && cp "$STAGE/package-lock.json" "${MESA_HOME}/current/package-lock.json"
  [[ -f "$STAGE/.dockerignore" ]] && cp "$STAGE/.dockerignore" "${MESA_HOME}/current/.dockerignore"
fi

cd "$TARGET_ONPREM"
export MESA_REPO_ROOT
if [[ -n "${MESA_HOME:-}" ]]; then
  export MESA_REPO_ROOT="${MESA_HOME}/current"
else
  export MESA_REPO_ROOT="$(cd "${TARGET_ONPREM}/../.." && pwd)"
fi

read_ledger_count() {
  local env_file="${TARGET_ONPREM}/.env"
  [[ -f "$env_file" ]] || return 1
  local pg_pass pg_db
  pg_pass=$(grep -E '^POSTGRES_PASSWORD=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=$(grep -E '^POSTGRES_DB=' "$env_file" | head -1 | cut -d= -f2- || true)
  pg_db=${pg_db:-postgres}
  [[ -n "$pg_pass" ]] || return 1
  docker exec -e PGPASSWORD="$pg_pass" "${MESA_DB_CONTAINER:-supabase-db}" \
    psql -U postgres -d "$pg_db" -v ON_ERROR_STOP=1 -q -tAc \
    "SELECT count(*) FROM public.mesa_schema_migrations;" 2>/dev/null | tr -d '[:space:]'
}

# The gateway image must be on this machine before the database changes.
EDGE_IMAGE="$(./scripts/stack.sh config --images | grep '^caddy:' || true)"
if ! docker image inspect "$EDGE_IMAGE" >/dev/null 2>&1 && ! docker pull "$EDGE_IMAGE"; then
  write_upgrade "failed" "preflight" "cannot pull ${EDGE_IMAGE}; DB unchanged" "false"
  echo "Upgrade aborted: cannot pull ${EDGE_IMAGE} (DB unchanged)." >&2
  exit 1
fi

write_upgrade "running" "migrate" "applying incremental migrations" "false"
echo "== migrate =="
LEDGER_BEFORE="$(read_ledger_count || true)"
migrate_rc=0
MESA_MIGRATE_INCREMENTAL_ONLY=1 ./scripts/apply-migrations.sh || migrate_rc=$?
if [[ "$migrate_rc" == "3" ]]; then
  # Data precheck failed before any SQL ran: DB unchanged, running web untouched.
  trap - ERR
  write_upgrade "failed" "migrate-precheck" "data precheck found violations; no migration applied — clean data, then re-run upgrade" "false"
  echo "Upgrade aborted at migrate precheck (DB unchanged). See violations above." >&2
  exit 3
elif [[ "$migrate_rc" != "0" ]]; then
  # D1 fix: check actual ledger count instead of blindly writing false.
  # If any earlier file committed (or ledger cannot be read), mark true so
  # rollback.sh refuses unsafe file rollback.
  LEDGER_AFTER="$(read_ledger_count || true)"
  if [[ -n "$LEDGER_BEFORE" && -n "$LEDGER_AFTER" && "$LEDGER_AFTER" == "$LEDGER_BEFORE" ]]; then
    MIGRATIONS_APPLIED=false
  else
    MIGRATIONS_APPLIED=true
  fi
  write_upgrade "failed" "migrate" "apply-migrations exited ${migrate_rc}" "${MIGRATIONS_APPLIED}"
  exit "$migrate_rc"
fi
MIGRATIONS_APPLIED=true
write_upgrade "running" "migrate" "migrations applied" "true"

write_upgrade "running" "stack" "bringing stack up" "true"
echo "== stack =="
# Baked into a locally built web image; a pulled image already carries its version.
export MESA_WEB_VERSION="$TO_VERSION"
ENV_FILE="${TARGET_ONPREM}/.env"
if [[ -f "$ENV_FILE" ]]; then
  if grep -q '^MESA_WEB_VERSION=' "$ENV_FILE"; then
    if [[ "$(uname)" == "Darwin" ]]; then
      sed -i.bak -e "s|^MESA_WEB_VERSION=.*|MESA_WEB_VERSION=${TO_VERSION}|" "$ENV_FILE"
      rm -f "${ENV_FILE}.bak"
    else
      sed -i -e "s|^MESA_WEB_VERSION=.*|MESA_WEB_VERSION=${TO_VERSION}|" "$ENV_FILE"
    fi
  else
    printf 'MESA_WEB_VERSION=%s\n' "$TO_VERSION" >>"$ENV_FILE"
  fi
fi
# One `up`, with the new image already chosen: the web container is replaced exactly once.
if [[ -n "$IMAGE_REF" ]]; then
  echo "== switch prebuilt web image → ${IMAGE_REF} =="
  export MESA_WEB_IMAGE="$IMAGE_REF"
  if [[ -f "$ENV_FILE" ]]; then
    if grep -q '^MESA_WEB_IMAGE=' "$ENV_FILE"; then
      if [[ "$(uname)" == "Darwin" ]]; then
        sed -i.bak -e "s|^MESA_WEB_IMAGE=.*|MESA_WEB_IMAGE=${IMAGE_REF}|" "$ENV_FILE"
        rm -f "${ENV_FILE}.bak"
      else
        sed -i -e "s|^MESA_WEB_IMAGE=.*|MESA_WEB_IMAGE=${IMAGE_REF}|" "$ENV_FILE"
      fi
    else
      printf 'MESA_WEB_IMAGE=%s\n' "$IMAGE_REF" >>"$ENV_FILE"
    fi
  fi
  ./scripts/stack.sh pull web || true
  ./scripts/stack.sh up --no-build
elif [[ "$SKIP_BUILD" != "1" ]]; then
  ./scripts/stack.sh up --build
else
  ./scripts/stack.sh up
fi
# A gateway that was just recreated has the new config already and may not answer yet.
./scripts/stack.sh reload-edge || echo "WARN: edge kept its previous config; retry with ./scripts/stack.sh reload-edge" >&2

write_upgrade "running" "health" "waiting for health" "true"
echo "== health =="
ok=0
for i in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:3000/api/health/live" >/dev/null 2>&1 \
    && curl -sf "http://127.0.0.1:3000/api/health/ready" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 3
done
if [[ "$ok" != "1" ]]; then
  write_upgrade "failed" "health" "health check failed after upgrade" "true"
  echo "Health check failed. migrationsApplied=true — use restore-local if needed." >&2
  exit 1
fi

MIG_HEAD=$(migrations_head "${MESA_REPO_ROOT}")
VENDOR_COMMIT=""
if [[ -f "${TARGET_ONPREM}/vendor/SUPABASE_DOCKER_VENDOR.md" ]]; then
  VENDOR_COMMIT=$(grep -E 'commit|Commit' "${TARGET_ONPREM}/vendor/SUPABASE_DOCKER_VENDOR.md" | head -1 | sed 's/.*\([0-9a-f]\{7,\}\).*/\1/' || true)
fi
PRINT_AGENT=""
if [[ -f "$MANIFEST" ]] && command -v python3 >/dev/null 2>&1; then
  PRINT_AGENT=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("printAgentMinVersion") or "")' "$MANIFEST" 2>/dev/null || true)
fi

cat >"$CURRENT_JSON" <<JSON
{
  "schemaVersion": 1,
  "version": "$(json_str "$TO_VERSION")",
  "releaseDir": "$(json_str "$STAGE")",
  "migrationsHead": "$(json_str "$MIG_HEAD")",
  "supabaseVendorCommit": "$(json_str "$VENDOR_COMMIT")",
  "printAgentMinVersion": "$(json_str "$PRINT_AGENT")",
  "updatedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "note": "Supabase vendor major upgrades are manual; this path upgrades Mesa web + incremental SQL."
}
JSON

trap - ERR
write_upgrade "ok" "done" "upgrade succeeded" "true"

# Keep only the running release and the one rollback.sh returns to. Re-installing the same version
# leaves no distinct previous release, so nothing is removed then.
prune_releases() {
  if [[ ! -d "$PREV_RELEASE" || "$PREV_RELEASE" -ef "$STAGE" ]]; then
    echo "No distinct previous release — keeping all of ${RELEASES}"
    return 0
  fi
  local dir removed=0
  for dir in "$RELEASES"/*/; do
    dir="${dir%/}"
    if [[ -L "$dir" || "$dir" -ef "$STAGE" || "$dir" -ef "$PREV_RELEASE" ]]; then
      continue
    fi
    rm -rf -- "$dir" || return 1
    removed=$((removed + 1))
  done
  echo "Releases pruned → removed ${removed}, kept $(basename "$STAGE") and $(basename "$PREV_RELEASE")"
}
prune_releases || echo "WARN: could not remove old releases under ${RELEASES}" >&2

# Idempotent: enable tunnel health + chain sync timers when systemd is available (existing stores).
if [[ -n "${MESA_HOME:-}" ]] && command -v systemctl >/dev/null 2>&1 \
  && [[ -x "${TARGET_ONPREM}/scripts/tunnel-health.sh" ]]; then
  if [[ "$(id -u)" -eq 0 ]]; then
    MESA_HOME="$MESA_HOME" "${TARGET_ONPREM}/scripts/tunnel-health.sh" install-timer \
      || echo "WARN: mesa-tunnel-health.timer install failed" >&2
  else
    echo "NOTE: run as root to enable tunnel timer:"
    echo "  sudo MESA_HOME=${MESA_HOME} ${TARGET_ONPREM}/scripts/tunnel-health.sh install-timer"
  fi
fi

if [[ -n "${MESA_HOME:-}" ]] && command -v systemctl >/dev/null 2>&1 \
  && [[ -x "${TARGET_ONPREM}/scripts/chain-sync.sh" ]]; then
  if [[ "$(id -u)" -eq 0 ]]; then
    MESA_HOME="$MESA_HOME" "${TARGET_ONPREM}/scripts/chain-sync.sh" install-timer \
      || echo "WARN: mesa-chain-sync.timer install failed" >&2
  fi
fi

if [[ -n "${MESA_HOME:-}" ]] && command -v systemctl >/dev/null 2>&1 \
  && [[ -x "${TARGET_ONPREM}/scripts/fleet-agent.sh" ]]; then
  if [[ "$(id -u)" -eq 0 ]]; then
    MESA_HOME="$MESA_HOME" "${TARGET_ONPREM}/scripts/fleet-agent.sh" install-timer \
      || echo "WARN: mesa-fleet-agent.timer install failed" >&2
  fi
fi

echo "Upgrade OK → ${TO_VERSION}"
echo "Total elapsed → $(format_elapsed "$(( SECONDS - UPGRADE_START_SECONDS ))") ($(( SECONDS - UPGRADE_START_SECONDS ))s)"
echo "CURRENT → ${CURRENT_JSON}"
echo "LAST_UPGRADE → ${LAST_UPGRADE}"
echo "Tunnel logs → ${MESA_HOME:-/opt/mesa}/logs/tunnel/"
