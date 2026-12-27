# Sole reader of a release and writer of what is installed. Sourced by install-mesa.sh,
# upgrade.sh, rollback.sh and fleet-agent.sh.
#
# A release is one directory, published by CI as ghcr.io/…/mesa-release:<id>:
#   manifest.json          releaseId, imageRef (web image pinned by digest), migrationsHead
#   supabase/migrations/   every migration of that version
#   deploy/on-prem/        compose files and scripts
#   SHA256SUMS(.sig)       every file above, signed by CI (scripts/sign-on-prem-release.sh)

MESA_HOME="${MESA_HOME:-/opt/mesa}"
CURRENT_ONPREM="${MESA_HOME}/current/deploy/on-prem"
RELEASES_DIR="${MESA_HOME}/releases"
CURRENT_JSON="${MESA_HOME}/config/current.json"
LAST_UPGRADE="${MESA_HOME}/logs/LAST_UPGRADE.json"

# json_field <file> <key>: value as text, empty when the file or key is missing.
json_field() {
  python3 -c '
import json, sys
try:
    v = json.load(open(sys.argv[1])).get(sys.argv[2])
except Exception:
    v = None
print("" if v is None else str(v).lower() if isinstance(v, bool) else v)
' "$1" "$2"
}

# load_release <dir>: sets RELEASE_ID and RELEASE_IMAGE, or fails when it is not a complete release.
load_release() {
  local dir="$1"
  RELEASE_ID="$(json_field "$dir/manifest.json" releaseId)"
  RELEASE_IMAGE="$(json_field "$dir/manifest.json" imageRef)"
  if [[ -z "$RELEASE_ID" || -z "$RELEASE_IMAGE" \
    || ! -f "$dir/deploy/on-prem/compose.yaml" || ! -d "$dir/supabase/migrations" ]]; then
    echo "ERROR: ${dir} is not a complete release (manifest.json with releaseId + imageRef, supabase/migrations, deploy/on-prem)." >&2
    return 1
  fi
}

# verify_release <dir>: exactly the files CI signed, checked with the key of the installed version.
# The manifest pins the web image by digest, so this covers the image too.
verify_release() {
  local dir="$1" sig rc=0
  sig="$(mktemp)"
  { base64 -d <"$dir/SHA256SUMS.sig" >"$sig" \
    && openssl dgst -sha256 -verify "$CURRENT_ONPREM/release-signing.pub" -signature "$sig" "$dir/SHA256SUMS" \
    && (cd "$dir" && sha256sum --quiet -c SHA256SUMS) \
    && diff <(cut -c67- "$dir/SHA256SUMS" | LC_ALL=C sort) \
      <(cd "$dir" && find . ! -type d ! -path ./SHA256SUMS ! -path ./SHA256SUMS.sig | cut -c3- | LC_ALL=C sort)
  } >/dev/null 2>&1 || rc=1
  rm -f "$sig"
  [[ "$rc" == 0 ]] || echo "ERROR: ${dir} is not signed by us, or was changed after signing." >&2
  return "$rc"
}

# stage_release <source> <dir>: keep a copy under releases/. Owned by root, whoever downloaded it.
stage_release() {
  [[ ! "$1" -ef "$2" ]] || return 0
  mkdir -p "$2"
  rsync -a --no-o --no-g --delete "$1/" "$2/"
}

# sync_release <dir>: copy its files into current/. Settings, licence and data stay as they are.
sync_release() {
  local dir="$1"
  mkdir -p "$CURRENT_ONPREM/license-state" "${MESA_HOME}/current/supabase/migrations"
  rsync -a --no-o --no-g \
    --exclude '.env' \
    --exclude 'license-state' \
    --exclude 'vendor/supabase-docker/volumes/db/data' \
    --exclude 'vendor/supabase-docker/volumes/storage' \
    "$dir/deploy/on-prem/" "$CURRENT_ONPREM/"
  rsync -a --no-o --no-g --delete "$dir/supabase/migrations/" "${MESA_HOME}/current/supabase/migrations/"
  # The web container (uid 1001) writes platform.json here at /setup.
  chown -R 1001:1001 "$CURRENT_ONPREM/license-state"
  chmod 775 "$CURRENT_ONPREM/license-state"
}

# select_web_image <image>: the image compose.yaml starts from now on.
select_web_image() {
  local env_file="$CURRENT_ONPREM/.env" rest
  rest="$(grep -v '^MESA_WEB_IMAGE=' "$env_file")"
  printf '%s\nMESA_WEB_IMAGE=%s\n' "$rest" "$1" >"$env_file"
}

# installed_migrations: file names the database has applied, one per line. Fails when it cannot be read.
installed_migrations() {
  docker exec supabase-db psql -U postgres -v ON_ERROR_STOP=1 -tAc \
    "SELECT filename FROM public.mesa_schema_migrations WHERE filename <> '__baseline_public__'" 2>/dev/null
}

wait_web_ready() {
  local _
  for _ in $(seq 1 60); do
    if curl -sf http://127.0.0.1:3000/api/health/live >/dev/null 2>&1 \
      && curl -sf http://127.0.0.1:3000/api/health/ready >/dev/null 2>&1; then
      return 0
    fi
    sleep 3
  done
  return 1
}

# record_installed <release dir>: current.json, the version this store reports to Ops.
record_installed() {
  mkdir -p "$(dirname "$CURRENT_JSON")"
  python3 -c '
import datetime, json, os, re, sys
release, out = sys.argv[1:]
manifest = json.load(open(os.path.join(release, "manifest.json")))
vendor = open(os.path.join(release, "deploy/on-prem/vendor/SUPABASE_DOCKER_VENDOR.md")).read()
commit = re.search(r"\b[0-9a-f]{40}\b", vendor)
json.dump({
    "schemaVersion": 1,
    "version": manifest["releaseId"],
    "releaseDir": release,
    "migrationsHead": max(f for f in os.listdir(os.path.join(release, "supabase/migrations")) if f.endswith(".sql")),
    "supabaseVendorCommit": commit.group(0) if commit else "",
    "updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}, open(out, "w"), indent=2)
' "$1" "$CURRENT_JSON"
  chmod 644 "$CURRENT_JSON"
}

install_timers() {
  local script
  for script in tunnel-health chain-sync fleet-agent; do
    MESA_HOME="$MESA_HOME" "$CURRENT_ONPREM/scripts/${script}.sh" install-timer \
      || echo "WARN: ${script} timer install failed" >&2
  done
}
