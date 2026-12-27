#!/usr/bin/env bash
# Return to the release that ran before the last upgrade: same steps as upgrade.sh, but nothing is
# downloaded or backed up and the database is left alone.
# Refuses when the database already has migrations that release does not know — older code would run
# on a newer schema. Then fix forward, or restore a backup with restore-local.sh.
#
# --check changes nothing and prints what Ops shows: {"releaseId": …, "block": null or a reason code}.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/release.sh
source "$SCRIPT_DIR/lib/release.sh"

FORCE=0
CHECK=0
case "${1:-}" in
  "") ;;
  --Force) FORCE=1 ;;
  --check) CHECK=1 ;;
  *)
    echo "Usage: sudo $0 [--check | --Force]   (--Force: accept older code on a newer schema)"
    [[ "$1" == -h || "$1" == --help ]] && exit 0
    exit 2 ;;
esac

# refuse <code> <exit code> <message>
refuse() {
  if [[ "$CHECK" == 1 ]]; then
    printf '{"releaseId": null, "block": "%s"}\n' "$1"
    exit 0
  fi
  echo "$3" >&2
  exit "$2"
}

PREV="$(json_field "$LAST_UPGRADE" previousRelease)"
[[ -n "$PREV" && -d "$PREV" ]] || refuse no_previous 1 "No previous release to return to."
load_release "$PREV" || refuse no_previous 1 "The previous release is incomplete."

if [[ "$CHECK" == 1 ]]; then
  # After a failed upgrade the way back is the installed version itself: nothing for Ops to offer.
  [[ "$RELEASE_ID" != "$(json_field "$CURRENT_JSON" version)" ]] || refuse no_previous 1 ""
  docker image inspect "$RELEASE_IMAGE" >/dev/null 2>&1 || refuse image_missing 1 ""
fi

if [[ "$FORCE" != 1 ]]; then
  LEDGER="$(installed_migrations)" || refuse db_unreadable 1 "Cannot read the migration ledger; not rolling back."
  # Only what the running files added counts: some stores' ledgers name migrations no release has any more.
  ADDED="$(comm -23 <(ls "$MESA_HOME/current/supabase/migrations" | sort) <(ls "$PREV/supabase/migrations" | sort))"
  NEWER="$(comm -12 <(sort <<<"$LEDGER") <(echo "$ADDED") | sed '/^$/d')"
  [[ -z "$NEWER" ]] || refuse new_migrations 3 "Refusing: the database has migrations ${RELEASE_ID} does not know:
$(sed 's/^/  /' <<<"$NEWER")
Release a fix, or restore: ./scripts/restore-local.sh --Force <backup-snapshot>"
fi

if [[ "$CHECK" == 1 ]]; then
  printf '{"releaseId": "%s", "block": null}\n' "$RELEASE_ID"
  exit 0
fi

echo "Rolling back to ${RELEASE_ID}"
exec "$SCRIPT_DIR/upgrade.sh" --rollback "$PREV"
