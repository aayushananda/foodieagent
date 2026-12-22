#!/usr/bin/env bash
# Keep the caller's Twiggy cwd for private sockets, input files and the one
# persistent ledger. Only committed source is unpacked in the temporary directory.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-offline}" in
  offline|groq|gemini) ;;
  *) echo 'Expected offline, groq or gemini' >&2; exit 2 ;;
esac
umask 077
mkdir -p .local
revision=9571d9e9c3f0969898a990aceccc4a144c5b321a
scratch=$(mktemp -d .local/run1-source-XXXXXXXX)
trap 'rm -rf -- "$scratch"' EXIT
git archive "$revision" -- src scripts test package.json | tar -xf - -C "$scratch"
# Preserve the original controller, tool schemas and cases. Apply current
# transport and authorization rules, sharing the existing attempt ledger.
cp src/genie/{config,allowance,provider}.ts "$scratch/src/genie/"
cp scripts/qualify.ts "$scratch/scripts/"
sha256sum --check --status <<'HASHES'
4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08  data/twiggy_genie_v1/restaurants.json
c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23  data/twiggy_genie_v1/dishes.json
785a460dcd7bb84cdc644cca2d3a4210a7c010f672ab75ef25ebe5e37d49ae26  fixtures/synthetic/catalog.json
HASHES
node "$scratch/scripts/qualify.ts" "${1:-offline}" "${@:2}"
