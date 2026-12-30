#!/usr/bin/env bash
# Keeps the forecast of a scheduled upgrade fresh: each round reads mainnet, writes the forecast,
# records its SHA-256 on Stellar testnet and pushes it to the `forecast` branch. When new code goes
# live, the round puts the real answers beside the last forecast made before it.
# Needs: FORECAST_DIR (a checkout of that branch), FORECAST_BIN and FORECAST_TARGETS (from
# lever-contracts/forecast), STELLAR_ACCOUNT (a testnet key that does nothing else) and its address
# in PUBLISHER. UNTIL is when to stop, in Unix seconds; PUSH=no keeps everything local.
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
dir="${FORECAST_DIR:?}" bin="${FORECAST_BIN:?}" targets="${FORECAST_TARGETS:?}"
registry="CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ"
: "${PUBLISHER:?}" "${UNTIL:?}"
mkdir -p "$dir/forecasts"

total=$(node -pe 'JSON.parse(require("fs").readFileSync(process.argv[1])).contracts.length' "$targets")
ready=$(node -pe 'Math.min(...JSON.parse(require("fs").readFileSync(process.argv[1])).contracts.map((c) => c.ready_at))' "$targets")
live() { node -pe 'try { JSON.parse(require("fs").readFileSync(process.argv[1])).length } catch { 0 }' "$dir/results.json"; }

record() {
  local stamp file hash ledger log tx
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  file="forecasts/$stamp.json"
  hash=$(sha256sum "$dir/latest.json" | cut -c1-64)
  ledger=$(node -pe 'JSON.parse(require("fs").readFileSync(process.argv[1])).ledgers[0]' "$dir/latest.json")
  log=$(mktemp)
  if ! stellar contract invoke --id "$registry" --network testnet -- publish \
      --publisher "$PUBLISHER" --subject forecast --data_ledger "$ledger" \
      --report_hash "$hash" --uri "leverwatch/lever-web $file" >/dev/null 2>"$log"; then
    echo "this forecast was not recorded:" >&2
    grep -v -i secret "$log" | tail -3 >&2
    rm -f "$log"
    return 1
  fi
  tx=$(grep -oE '/tx/[0-9a-f]{64}' "$log" | tail -1 | cut -c5-)
  rm -f "$log"
  cp "$dir/latest.json" "$dir/$file"
  node -e '
    const fs = require("fs");
    const [path, file, sha256, tx] = process.argv.slice(1);
    const list = fs.existsSync(path) ? JSON.parse(fs.readFileSync(path)) : [];
    list.push({ file, sha256, tx, time: new Date().toISOString().replace(/\.\d+Z/, "Z") });
    fs.writeFileSync(path, JSON.stringify(list, null, 1));' "$dir/anchors.json" "$file" "$hash" "$tx"
  echo "recorded $file $tx"
}

push() {
  if [ "${PUSH:-yes}" = no ]; then return 0; fi
  git -C "$dir" add -A
  if git -C "$dir" diff --cached --quiet; then return 0; fi
  git -C "$dir" commit -q -m "forecast $(date -u +%Y-%m-%dT%H:%MZ)"
  for i in 1 2 3; do
    if git -C "$dir" push -q origin HEAD:forecast; then return 0; fi
    sleep $((i * 5))
  done
  echo "the push failed; the next round sends it" >&2
}

put_back() { if [ -f "$dir/.recorded" ]; then cp "$dir/.recorded" "$dir/latest.json"; else rm -f "$dir/latest.json"; fi; }

failed=0
while [ "$(live)" -lt "$total" ]; do
  # the forecast program never sees the key; a forecast that could not be recorded is not the one
  # that a later result is compared with
  [ -f "$dir/latest.json" ] && cp "$dir/latest.json" "$dir/.recorded"
  if env -i PATH="$PATH" HOME="$HOME" "$bin" round "$targets" "$dir"; then
    if ! cmp -s "$dir/latest.json" "$dir/.recorded" && ! record; then
      put_back
      failed=$((failed + 1))
    fi
    node "$site/scripts/forecast.mjs" upgrades "$dir" || echo "the upgrade transactions could not be read; the next round tries again" >&2
    push
  else
    put_back
    failed=$((failed + 1))
  fi
  rm -f "$dir/.recorded"
  now=$(date +%s)
  # every half hour, and every five minutes once the new code can go live
  pause=1800
  if [ "$now" -gt $((ready - 1800)) ]; then pause=300; fi
  if [ $((now + pause)) -ge "$UNTIL" ]; then break; fi
  sleep "$pause"
done
if [ -n "${GITHUB_OUTPUT:-}" ] && [ "$(live)" -lt "$total" ]; then echo "waiting=true" >> "$GITHUB_OUTPUT"; fi
[ "$failed" -lt 5 ]
