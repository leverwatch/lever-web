#!/usr/bin/env bash
# First half of a track-record run, with no secrets: read mainnet and publish a new data
# version into this site. scripts/track-anchor.sh then anchors it.
# State lives in TRACK_DIR (watch state, run log, earlier versions, anchors) so runs build on each other.
# Needs: LEVER_DIR (built lever checkout). TRACK_REQUIRE_STATE=true makes a missing state an error.
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
lever="${LEVER_DIR:?set LEVER_DIR}"
track="${TRACK_DIR:?set TRACK_DIR}"
mkdir -p "$track/out" "$track/data"

if [ ! -f "$track/state.json" ]; then
  # once the record has started, a missing state means a lost cache: stop rather than restart it
  if [ "${TRACK_REQUIRE_STATE:-}" = true ]; then
    echo "no track state was restored; refusing to restart the record from the seed" >&2
    exit 1
  fi
  # the first run continues from the last local run (track-seed/) instead of starting over
  cp "$site/track-seed/state.json" "$track/state.json"
  cp "$site/track-seed/runs.json" "$site/track-seed/alerts.json" "$track/out/"
fi

# earlier versions and anchors from previous runs go back into the site first
cp -r --update=none "$track/data/." "$site/data/"
# anchors made outside the job (committed in the repo) and by earlier runs are merged, not replaced
if [ -f "$track/anchors.json" ]; then
  python3 -I - "$site/data/anchors.json" "$track/anchors.json" <<'PY'
import json, sys
site_path, track_path = sys.argv[1:]
merged = {}
for path in (site_path, track_path):
    for a in json.load(open(path)):
        if a.get("tx"):
            merged.setdefault(a["version"], a)
json.dump(sorted(merged.values(), key=lambda a: a["version"]), open(site_path, "w"), indent=2)
PY
fi
cp "$site/data/latest.json" "$track/last-good-latest.json"

(cd "$lever" && ./target/release/lever watch --state "$track/state.json" --out "$track/out")
# the latest directory census, made by its own workflow (census.yml)
if [ -f "${CENSUS_FILE:-}" ]; then cp "$CENSUS_FILE" "$track/out/census.json"; fi
# Lever's answers against every real upgrade the RPC keeps; a failed check is left out, not faked
rm -f "$track/out/upgrade-check.json"
(cd "$lever" && ./target/release/lever upgrades --out "$track/out/upgrade-check.json") || echo "upgrade check failed; publishing without it"
(cd "$lever" && ./target/release/lever publish --out "$site" --watch-out "$track/out")
