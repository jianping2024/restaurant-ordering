#!/usr/bin/env bash
# Switch this store to a release: backup → sync files → incremental migrations → new web image → health.
# Normally run by fleet-agent.sh when Ops dispatches an upgrade; rollback.sh runs it with --rollback.
# Does NOT upgrade the Supabase vendor's major versions (see images.lock).
# E: a failure inside a function is recorded too.
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/release.sh
source "$SCRIPT_DIR/lib/release.sh"

usage() {
  cat <<USAGE
Usage: sudo $0 [--rollback] <release-dir>

  release-dir   A downloaded release (oras pull ghcr.io/jianping2024/mesa-release:<id> -o <dir>)
  --rollback    Used by rollback.sh: return to this release without backup or migrations

Env: MESA_HOME (default /opt/mesa), BACKUP_ROOT (passed to backup-local.sh)
USAGE
}

ROLLBACK=0
SOURCE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --rollback) ROLLBACK=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      [[ -z "$SOURCE" ]] || { echo "Unexpected: $1" >&2; usage >&2; exit 2; }
      SOURCE="$1"; shift ;;
  esac
done
[[ -n "$SOURCE" && -d "$SOURCE" ]] || { usage >&2; exit 2; }
SOURCE="$(cd "$SOURCE" && pwd)"
load_release "$SOURCE"

mkdir -p "$(dirname "$LAST_UPGRADE")" "$RELEASES_DIR"
FROM_VERSION="$(json_field "$CURRENT_JSON" version)"
STAGE="${RELEASES_DIR}/${RELEASE_ID}"
# What rollback.sh returns to. While rolling back it stays the target, so a failed one can be repeated.
PREV_RELEASE="$(json_field "$CURRENT_JSON" releaseDir)"
[[ "$ROLLBACK" != 1 ]] || PREV_RELEASE="$STAGE"
MIGRATIONS_APPLIED=false

# write_upgrade <status> <phase> <detail>
write_upgrade() {
  python3 -c '
import datetime, json, sys
out, status, phase, detail, applied, elapsed, frm, to, prev = sys.argv[1:]
json.dump({
    "schemaVersion": 1, "status": status, "phase": phase, "detail": detail,
    "migrationsApplied": applied == "true", "elapsedSeconds": int(elapsed),
    "fromVersion": frm, "toVersion": to, "previousRelease": prev,
    "finishedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}, open(out, "w"), indent=2)
' "$LAST_UPGRADE" "$1" "$2" "$3" "$MIGRATIONS_APPLIED" "$SECONDS" "$FROM_VERSION" "$RELEASE_ID" "$PREV_RELEASE"
}

abort() {
  trap - ERR
  write_upgrade failed "$1" "$2"
  echo "Upgrade aborted ($1): $2" >&2
  exit "${3:-1}"
}

[[ -f "$CURRENT_ONPREM/.env" ]] || abort preflight "missing ${CURRENT_ONPREM}/.env — install first"
write_upgrade running started "upgrade begun"
trap 'write_upgrade failed aborted "upgrade aborted"' ERR

if [[ "$ROLLBACK" != 1 ]]; then
  verify_release "$SOURCE" || abort verify "release signature is not valid"
  echo "== backup =="
  write_upgrade running backup "running local backup"
  (cd "$CURRENT_ONPREM" && MESA_HOME="$MESA_HOME" ./scripts/backup-local.sh)
fi

stage_release "$SOURCE" "$STAGE"

echo "== sync → ${CURRENT_ONPREM} =="
write_upgrade running sync "syncing release files"
sync_release "$STAGE"
cd "$CURRENT_ONPREM"

# Missing platform.json must NOT block an upgrade (recovery is /setup); an incomplete one fails.
./scripts/verify-on-prem-ready.sh upgrade || abort preflight "verify-on-prem-ready upgrade failed"

# Both images must be on this machine before the database changes.
EDGE_IMAGE="$(./scripts/stack.sh config --images | grep '^caddy:')"
for image in "$RELEASE_IMAGE" "$EDGE_IMAGE"; do
  docker image inspect "$image" >/dev/null 2>&1 || docker pull -q "$image" \
    || abort preflight "cannot pull ${image}; DB unchanged"
done

if [[ "$ROLLBACK" != 1 ]]; then
  echo "== migrate =="
  write_upgrade running migrate "applying incremental migrations"
  LEDGER_BEFORE="$(installed_migrations || true)"
  migrate_rc=0
  MESA_MIGRATE_INCREMENTAL_ONLY=1 ./scripts/apply-migrations.sh || migrate_rc=$?
  LEDGER_AFTER="$(installed_migrations || true)"
  # An unreadable ledger counts as changed.
  [[ -n "$LEDGER_BEFORE" && "$LEDGER_AFTER" == "$LEDGER_BEFORE" ]] || MIGRATIONS_APPLIED=true
  case "$migrate_rc" in
    0) ;;
    3) abort migrate-precheck "data precheck found violations; no migration applied — clean data, then re-run" 3 ;;
    *) abort migrate "apply-migrations exited ${migrate_rc}" "$migrate_rc" ;;
  esac
fi

echo "== web → ${RELEASE_IMAGE} =="
write_upgrade running stack "bringing stack up"
# One `up`, with the new image already chosen: the web container is replaced exactly once.
select_web_image "$RELEASE_IMAGE"
./scripts/stack.sh up
# A gateway that was just recreated has the new config already and may not answer yet.
./scripts/stack.sh reload-edge || echo "WARN: edge kept its previous config; retry with ./scripts/stack.sh reload-edge" >&2

echo "== health =="
write_upgrade running health "waiting for health"
wait_web_ready || abort health "health check failed after upgrade"

record_installed "$STAGE"
trap - ERR
[[ ! "$PREV_RELEASE" -ef "$STAGE" ]] || PREV_RELEASE=""
write_upgrade ok done "upgrade succeeded"

# Keep only the running release and the one rollback.sh returns to, files and web image. After a rollback or a re-install
# of the same version there is none, so nothing is removed then.
prune_releases() {
  if [[ ! -d "$PREV_RELEASE" ]]; then
    echo "No previous release — keeping all of ${RELEASES_DIR}"
    return 0
  fi
  local dir removed=0
  for dir in "$RELEASES_DIR"/*/; do
    dir="${dir%/}"
    if [[ -L "$dir" || "$dir" -ef "$STAGE" || "$dir" -ef "$PREV_RELEASE" ]]; then
      continue
    fi
    rm -rf -- "$dir" || return 1
    removed=$((removed + 1))
  done
  local image keep
  keep="$(json_field "$PREV_RELEASE/manifest.json" imageRef)"
  while read -r image; do
    [[ "$image" == *@sha256:* && "$image" != "$RELEASE_IMAGE" && "$image" != "$keep" ]] || continue
    docker rmi "$image" >/dev/null || return 1
    removed=$((removed + 1))
  done < <(docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "${RELEASE_IMAGE%@*}")
  echo "Old releases and images pruned → removed ${removed}, kept $(basename "$STAGE") and $(basename "$PREV_RELEASE")"
}
prune_releases || echo "WARN: could not remove all old releases and images" >&2

install_timers

echo "Upgrade OK → ${RELEASE_ID} (${SECONDS}s)"
echo "Details → ${CURRENT_JSON}, ${LAST_UPGRADE}"
