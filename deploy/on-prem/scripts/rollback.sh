#!/usr/bin/env bash
# Return to the release that ran before the last upgrade: same steps as upgrade.sh, but the database
# is left alone.
# Refuses when the database already has migrations that release does not know — older code would run
# on a newer schema. Then fix forward, or restore a backup with restore-local.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/release.sh
source "$SCRIPT_DIR/lib/release.sh"

FORCE=0
case "${1:-}" in
  "") ;;
  --Force) FORCE=1 ;;
  *)
    echo "Usage: sudo $0 [--Force]   (--Force: accept older code on a newer schema)"
    [[ "$1" == -h || "$1" == --help ]] && exit 0
    exit 2 ;;
esac

PREV="$(json_field "$LAST_UPGRADE" previousRelease)"
[[ -n "$PREV" && -d "$PREV" ]] || { echo "No previous release to return to." >&2; exit 1; }
load_release "$PREV"

if [[ "$FORCE" != 1 ]]; then
  LEDGER="$(installed_migrations)" || { echo "Cannot read the migration ledger; not rolling back." >&2; exit 1; }
  # Only what the running files added counts: some stores' ledgers name migrations no release has any more.
  ADDED="$(comm -23 <(ls "$MESA_HOME/current/supabase/migrations" | sort) <(ls "$PREV/supabase/migrations" | sort))"
  NEWER="$(comm -12 <(sort <<<"$LEDGER") <(echo "$ADDED") | sed '/^$/d')"
  if [[ -n "$NEWER" ]]; then
    echo "Refusing: the database has migrations ${RELEASE_ID} does not know:" >&2
    sed 's/^/  /' <<<"$NEWER" >&2
    echo "Release a fix, or restore: ./scripts/restore-local.sh --Force <backup-snapshot>" >&2
    exit 3
  fi
fi

echo "Rolling back to ${RELEASE_ID}"
exec "$SCRIPT_DIR/upgrade.sh" --rollback "$PREV"
