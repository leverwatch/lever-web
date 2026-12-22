#!/usr/bin/env bash
# Second half of a track-record run: anchor the SHA-256 of the new version's SHA256SUMS on the
# testnet registry and append it to data/anchors.json. If the anchor fails, the new version is
# removed and data/latest.json goes back to the last anchored one, so the site never shows
# unanchored data. The only step that holds the signing key.
# Needs: TRACK_DIR, stellar CLI on PATH, STELLAR_ACCOUNT (testnet key, from a secret),
# LEVER_ANCHOR_ADDRESS (its public address).
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
track="${TRACK_DIR:?set TRACK_DIR}"
registry="CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ"
: "${LEVER_ANCHOR_ADDRESS:?set LEVER_ANCHOR_ADDRESS}"

version=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['version'])" "$site/data/latest.json")
hash=$(sha256sum "$site/data/$version/SHA256SUMS" | cut -c1-64)
ledger=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))[0]['ledger'])" "$track/out/runs.json")

log=$(mktemp)
if ! stellar contract invoke --id "$registry" --network testnet -- publish \
    --publisher "$LEVER_ANCHOR_ADDRESS" --subject site --data_ledger "$ledger" \
    --report_hash "$hash" --uri "leverwatch/lever-web data/$version/SHA256SUMS" >/dev/null 2>"$log"; then
  echo "anchor failed; keeping the last anchored version:" >&2
  grep -v -i secret "$log" | tail -5 >&2
  rm -f "$log"
  rm -rf "$site/data/$version"
  cp "$track/last-good-latest.json" "$site/data/latest.json"
  exit 1
fi
tx=$(grep -oE '/tx/[0-9a-f]{64}' "$log" | tail -1 | cut -c5-)
rm -f "$log"

python3 -I - "$site/data/anchors.json" "$version" "$hash" "$registry" "$LEVER_ANCHOR_ADDRESS" "$ledger" "$tx" <<'PY'
import json, os, sys, datetime
path, version, h, registry, publisher, ledger, tx = sys.argv[1:]
anchors = json.load(open(path)) if os.path.exists(path) else []
anchors.append({
    "version": version, "sha256": h, "registry": registry, "publisher": publisher,
    "data_ledger": int(ledger), "tx": tx,
    "time": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
})
json.dump(anchors, open(path, "w"), indent=2)
PY

# keep the last 40 versions for the next run; older ones stay checkable through their anchors
cp "$site/data/anchors.json" "$track/anchors.json"
cp -r "$site/data/$version" "$track/data/"
ls -1d "$track"/data/2*/ 2>/dev/null | sort | head -n -40 | xargs -r rm -rf
echo "anchored $version $hash $tx"
