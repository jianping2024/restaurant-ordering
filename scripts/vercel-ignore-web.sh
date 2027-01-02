#!/usr/bin/env bash
# Vercel Ignored Build Step for @mesa/web (mesa-web project).
# ignoreCommand runs with cwd = apps/web when Root Directory is apps/web.
# Exit 0 → skip; exit 1 → build.
# Allowlist: only builds when web, shared packages, or root manifests change.
# Recommended Fiscal Agent version is resolved at runtime (GitHub fiscal-agent-v*)
# or via NEXT_PUBLIC_PRINT_AGENT_VERSION (farvoo-fatura releases).

set -euo pipefail

PREV="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
CURR="${VERCEL_GIT_COMMIT_SHA:-HEAD}"

if ! git rev-parse "$PREV" >/dev/null 2>&1; then
  echo "vercel-ignore-web: no previous SHA ($PREV), building"
  exit 1
fi

diff_out=$(git diff --name-only "$PREV" "$CURR" 2>/dev/null || true)
if [[ -z "$diff_out" ]]; then
  echo "vercel-ignore-web: empty diff, building"
  exit 1
fi

while IFS= read -r f; do
  [[ -z "$f" ]] && continue
  case "$f" in
    apps/web/*|packages/*|package.json|package-lock.json)
      echo "vercel-ignore-web: relevant change: $f → building"
      exit 1
      ;;
  esac
done <<<"$diff_out"

# When VERCEL_GIT_PREVIOUS_SHA is missing we only diffed HEAD^..HEAD; guard against
# skipping if the parent commit touched web-relevant paths still waiting for Production.
if [[ -z "${VERCEL_GIT_PREVIOUS_SHA:-}" ]] && git rev-parse "${PREV}^" >/dev/null 2>&1; then
  parent_web=$(git diff --name-only "${PREV}^" "$PREV" 2>/dev/null | grep -E '^(apps/web/|packages/|package(-lock)?\.json$)' || true)
  if [[ -n "$parent_web" ]]; then
    echo "vercel-ignore-web: fallback parent commit had web changes → building"
    exit 1
  fi
fi

echo "vercel-ignore-web: no web/packages/manifest changes → skip web build"
exit 0
