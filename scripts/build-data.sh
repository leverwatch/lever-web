#!/usr/bin/env bash
# Reads mainnet live and publishes a new data version into this site.
# Needs a built lever checkout: LEVER_DIR (default ../lever).
# The watcher state and run log live outside the site, in WATCH_DIR.
set -euo pipefail
site="$(cd "$(dirname "$0")/.." && pwd)"
lever_dir="${LEVER_DIR:-$site/../lever}"
watch_dir="${WATCH_DIR:-$site/../watch}"
bin="$lever_dir/target/release/lever"
[ -x "$bin" ] || { echo "build lever first: cargo build --release -p lever-cli in $lever_dir" >&2; exit 2; }
mkdir -p "$watch_dir/out"
cd "$lever_dir"   # protocols.json, manifests and the Wasm cache are read from here
"$bin" watch --state "$watch_dir/state.json" --out "$watch_dir/out"
"$bin" publish --out "$site" --watch-out "$watch_dir/out"
node "$site/scripts/check-site.mjs" "$site"
