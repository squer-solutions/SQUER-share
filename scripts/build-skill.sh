#!/usr/bin/env bash
# Packs the Claude skill skill/squer-share-export as a zip for upload as an organization skill
# in Claude (docs/02-BETRIEB.md §7). Usage: scripts/build-skill.sh [output folder, default dist-skill]
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mkdir -p "${1:-$root/dist-skill}" && cd "${1:-$root/dist-skill}" && pwd)"
rm -f "$out/squer-share-export.zip"
(cd "$root/skill" && zip -q -r -X "$out/squer-share-export.zip" squer-share-export -x '*/__pycache__/*' '*.pyc')
echo "$out/squer-share-export.zip"
