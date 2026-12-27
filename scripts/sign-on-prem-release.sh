#!/usr/bin/env bash
# Sign a release directory: SHA256SUMS lists every file, SHA256SUMS.sig is what stores check with
# deploy/on-prem/release-signing.pub (verify_release). Needs COSIGN_PRIVATE_KEY and COSIGN_PASSWORD.
set -euo pipefail

: "${COSIGN_PRIVATE_KEY:?a release cannot be published unsigned}"
cd "${1:?usage: $0 <release dir>}"
find manifest.json supabase/migrations deploy/on-prem ! -type d -print0 | LC_ALL=C sort -z \
  | xargs -0 sha256sum >SHA256SUMS
cosign sign-blob --yes --key env://COSIGN_PRIVATE_KEY \
  --tlog-upload=false --use-signing-config=false --new-bundle-format=false \
  --output-signature SHA256SUMS.sig SHA256SUMS
