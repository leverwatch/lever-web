#!/usr/bin/env bash
# Puts the npm package together in npm/dist from the same files the site uses, and tries it.
# To publish: scripts/pack-npm.sh && cd npm/dist && npm publish
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf npm/dist && mkdir npm/dist
cp npm/package.json npm/index.js npm/index.d.ts npm/README.md LICENSE assets/guard.js assets/quick.js assets/pins.js assets/loss.js assets/next.js npm/dist/
cd npm/dist
npm pack --dry-run --silent > /dev/null
node --input-type=module -e '
import { readFileSync } from "node:fs";
const m = await import(`file://${process.cwd()}/index.js`);
const [tx] = JSON.parse(readFileSync("../../scripts/guard.fixtures.json"));
const n = m.parseEnvelope(tx.xdr).contracts.length;
if (!n || typeof m.pinsFor !== "function" || typeof m.guardArgs !== "function" || typeof m.worstCase !== "function" || typeof m.nextVersion !== "function") throw new Error("the package does not work");
console.log(`package ok: ${Object.keys(m).join(", ")}`);'
