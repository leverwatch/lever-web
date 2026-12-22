#!/usr/bin/env bash
# One track-record run: read mainnet, publish a new data version into this site, anchor
# the hash of its SHA256SUMS on the testnet registry, and append the anchor to data/anchors.json.
# State lives in TRACK_DIR (watch state, run log, earlier versions, anchors) so runs build on each other.
# Needs: LEVER_DIR (built lever checkout), stellar CLI on PATH, STELLAR_ACCOUNT (testnet signing
# key, from a secret), LEVER_ANCHOR_ADDRESS (its public address).
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
lever="${LEVER_DIR:?set LEVER_DIR}"
track="${TRACK_DIR:?set TRACK_DIR}"
registry="CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ"
: "${LEVER_ANCHOR_ADDRESS:?set LEVER_ANCHOR_ADDRESS}"
mkdir -p "$track/out" "$track/data"

# the first run continues from the last local run (track-seed/) instead of starting over
if [ ! -f "$track/state.json" ]; then
  cp "$site/track-seed/state.json" "$track/state.json"
  cp "$site/track-seed/runs.json" "$site/track-seed/alerts.json" "$track/out/"
fi

# earlier versions and anchors from previous runs go back into the site first
cp -r --update=none "$track/data/." "$site/data/"
[ -f "$track/anchors.json" ] && cp "$track/anchors.json" "$site/data/anchors.json"

(cd "$lever" && ./target/release/lever watch --state "$track/state.json" --out "$track/out")
(cd "$lever" && ./target/release/lever publish --out "$site" --watch-out "$track/out")

version=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['version'])" "$site/data/latest.json")
hash=$(sha256sum "$site/data/$version/SHA256SUMS" | cut -c1-64)
ledger=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))[0]['ledger'])" "$track/out/runs.json")

# an anchor that fails is recorded as such and the run fails, but the version is still kept
log=$(mktemp)
if stellar contract invoke --id "$registry" --network testnet -- publish \
    --publisher "$LEVER_ANCHOR_ADDRESS" --subject site --data_ledger "$ledger" \
    --report_hash "$hash" --uri "leverwatch/lever-web data/$version/SHA256SUMS" >/dev/null 2>"$log"; then
  tx=$(grep -oE '/tx/[0-9a-f]{64}' "$log" | tail -1 | cut -c5-)
else
  tx=""
  echo "anchor failed:" >&2; grep -v -i secret "$log" | tail -5 >&2
fi
rm -f "$log"

python3 -I - "$site/data/anchors.json" "$version" "$hash" "$registry" "$LEVER_ANCHOR_ADDRESS" "$ledger" "$tx" <<'EOF'
import json, os, sys, datetime
path, version, h, registry, publisher, ledger, tx = sys.argv[1:]
anchors = json.load(open(path)) if os.path.exists(path) else []
anchors.append({
    "version": version, "sha256": h, "registry": registry, "publisher": publisher,
    "data_ledger": int(ledger), "tx": tx or None,
    "time": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
})
json.dump(anchors, open(path, "w"), indent=2)
EOF

# keep the last 40 versions for the next run; older ones stay checkable through their anchors
cp "$site/data/anchors.json" "$track/anchors.json"
cp -r "$site/data/$version" "$track/data/"
ls -1d "$track"/data/2*/ 2>/dev/null | sort | head -n -40 | xargs -r rm -rf

node "$site/scripts/check-site.mjs" "$site"
[ -n "$tx" ] || exit 1
echo "anchored $version $hash $tx"
