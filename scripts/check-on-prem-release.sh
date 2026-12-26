#!/usr/bin/env bash
# Checks a commit before it is published as a store release (on-prem-release.yml). No network, no DB.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
FAILED=0
fail() { echo "FAIL: $*" >&2; FAILED=1; }

SCHEMA=deploy/on-prem/schema

# A new store starts from the baseline alone, so it must contain every migration.
PENDING="$(comm -23 <(ls supabase/migrations | grep '\.sql$' | sort) \
  <(grep -vE '^[[:space:]]*(#|$)' "$SCHEMA/baseline_covered_migrations.txt" | tr -d '[:blank:]\r' | sort))"
[[ -z "$PENDING" ]] || fail "baseline is behind these migrations; run deploy/on-prem/scripts/export-schema-baseline.sh:"$'\n'"$PENDING"

# Without exported privileges a new store opens every server-only function to the public API.
FN='FUNCTION public.clear_restaurant_business_data('
grep -q "^REVOKE ALL ON ${FN}.*FROM PUBLIC;" "$SCHEMA/baseline_public.sql" \
  || fail "baseline has no function privileges; run export-schema-baseline.sh"
! grep -Eq '^GRANT .* ON FUNCTION public\.clear_restaurant_business_data\(.* TO (anon|authenticated|PUBLIC);' "$SCHEMA/baseline_public.sql" \
  || fail "baseline lets the public API call clear_restaurant_business_data"

grep -Eq "ARRAY\[.*'print_jobs'" "$SCHEMA/ensure_realtime_publication.sql" \
  || fail "ensure_realtime_publication.sql must include print_jobs (print agent listens to it)"

# Passing process.env as an object stops Next.js from inlining NEXT_PUBLIC_* in the browser build.
HITS="$(grep -rn --include='*.ts' --include='*.tsx' 'menuImageSameOriginEnabled(process\.env)' apps/web/src packages/shared/src \
  | grep -v '\.test\.' | grep -vE ':[0-9]+:[[:space:]]*(\*|//)' || true)"
[[ -z "$HITS" ]] || fail "menuImageSameOriginEnabled(process.env):"$'\n'"$HITS"

# Server and browser clients must agree on the auth cookie name, or store Realtime has no session.
for client in client server middleware route-handler-auth; do
  grep -q getSupabaseAuthCookieOptions "apps/web/src/lib/supabase/${client}.ts" \
    || fail "apps/web/src/lib/supabase/${client}.ts must use getSupabaseAuthCookieOptions"
done
HITS="$(grep -rln --include='*.ts' --include='*.tsx' 'sb-kong-auth-token' apps/web/src \
  | grep -vE '\.test\.|lib/supabase/url\.ts' || true)"
[[ -z "$HITS" ]] || fail "sb-kong-auth-token is hardcoded outside url.ts:"$'\n'"$HITS"

for script in deploy/on-prem/linux/*.sh deploy/on-prem/scripts/*.sh deploy/on-prem/scripts/lib/*.sh; do
  bash -n "$script" || fail "$script"
done
for test in fleet-agent upgrade; do
  bash "scripts/test-on-prem-${test}.sh" || fail "test-on-prem-${test}.sh"
done

[[ "$FAILED" == 0 ]] && echo "PASS: release checks" || exit 1
