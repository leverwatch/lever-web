// Lever's forecast of a scheduled upgrade, rechecked with no account and no keys:
//   1. every published forecast matches the hash recorded for it on Stellar testnet;
//   2. for every contract whose new code went live: the forecast it is compared with was recorded
//      before the upgrade's own mainnet transaction, and the verdict follows from the numbers;
//   3. the code each contract runs now, read from mainnet.
// Usage: node scripts/forecast.mjs [folder]          a folder instead of the published files
//        node scripts/forecast.mjs upgrades <folder> finds the upgrade transactions (used by the job)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { load, summary, swapOf, withdrawalOf, anchorProblems, anchorOperation, resultProblems, SOURCES, FEATURED } from "../assets/forecast.js";
import { decodeStrkey, instanceKey, parseInstance, rpc, RPCS } from "../assets/quick.js";

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r && (r.ok || r.status === 404)) return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    if (i === 5) throw new Error(`${url} did not answer`);
    await sleep(1000 * (i + 1));
  }
}
const bytes = (folder) => async (path) => (folder ? (existsSync(join(folder, path)) ? readFileSync(join(folder, path)) : null) : get(SOURCES[0] + path));

// a few at a time, so public servers are not flooded
async function each(list, n, f) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(...(await Promise.all(list.slice(i, i + n).map(f))));
  return out;
}

async function findUpgrades(folder) {
  const json = (p) => (existsSync(join(folder, p)) ? JSON.parse(readFileSync(join(folder, p))) : []);
  const [results, known, anchors] = [json("results.json"), json("upgrades.json"), json("anchors.json")];
  const missing = results.filter((r) => !known.some((u) => u.contract === r.contract));
  if (!missing.length) return;
  const health = await rpc(RPCS, "getHealth", {});
  const from = Math.max(health.oldestLedger + 10, Math.min(...missing.map((r) => r.ledger)) - 20_000);
  for (let i = 0; i < missing.length; i += 25) {
    const ids = missing.slice(i, i + 25).map((r) => r.contract);
    const filters = Array.from({ length: Math.ceil(ids.length / 5) }, (_, k) => ({ type: "system", contractIds: ids.slice(k * 5, k * 5 + 5) }));
    const seen = new Map();
    for (let cursor = null, pages = 0; pages < 40; pages++) {
      const r = await rpc(RPCS, "getEvents", cursor ? { filters, pagination: { cursor, limit: 1000 } } : { startLedger: from, filters, pagination: { limit: 1000 } });
      for (const e of r.events || []) {
        // the first replacement after the forecast is the one the result is about
        const result = missing.find((x) => x.contract === e.contractId);
        if (seen.has(e.contractId) || Date.parse(e.ledgerClosedAt) / 1000 <= result.forecast_time) continue;
        seen.set(e.contractId, { contract: e.contractId, tx: e.txHash, ledger: e.ledger, time: e.ledgerClosedAt });
      }
      const at = r.cursor ? Number(BigInt(r.cursor.split("-")[0]) >> 32n) : r.latestLedger;
      if (at >= r.latestLedger - 1 || r.cursor === cursor) break;
      cursor = r.cursor;
    }
    known.push(...seen.values());
  }
  writeFileSync(join(folder, "upgrades.json"), JSON.stringify(known));
  console.log(`${known.length} of ${results.length} upgrade transactions known, ${anchors.length} forecasts recorded`);
}

async function codeNow(ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const keys = part.map((id) => instanceKey(decodeStrkey(id, 2 << 3)));
    const r = await rpc(RPCS, "getLedgerEntries", { keys });
    for (const e of r.entries || []) out.set(part[keys.indexOf(e.key)], Buffer.from(parseInstance(e.xdr).wasm || []).toString("hex"));
  }
  return out;
}

async function check(folder) {
  const read = bytes(folder);
  const json = async (p) => { const b = await read(p); return b && JSON.parse(b); };
  const d = await load(json);
  if (!d) { console.log("FAIL no forecast is published"); process.exit(1); }
  const fail = [];
  const files = new Map();
  await each(d.anchors, 6, async (a) => {
    const [file, ops] = await Promise.all([read(a.file), get(anchorOperation(a.tx))]);
    const op = ops && JSON.parse(ops)._embedded.records[0];
    const bad = file ? anchorProblems(a, createHash("sha256").update(file).digest("hex"), op) : ["the file is missing"];
    if (file) files.set(a.file, { anchor: { ...a, time: op ? op.created_at : a.time }, doc: JSON.parse(file) });
    for (const b of bad) fail.push(`${a.file}: ${b}`);
  });
  const s = summary(d);
  console.log(`${d.anchors.length} forecast${d.anchors.length === 1 ? "" : "s"}, first recorded ${s.first.time}, last ${s.last.time}\n  https://stellar.expert/explorer/testnet/tx/${s.first.tx}\n`);
  console.log(`Forecast: the waiting code installs on ${s.installs} of ${s.contracts} contracts, and ${s.same} of the ${s.pools} pools that hold money pay the same after it.`);
  const pools = [...d.latest.contracts, ...d.results.map((r) => r.forecast).filter(Boolean)];
  for (const id of FEATURED) {
    const f = pools.find((x) => x.contract === id);
    const r = d.results.find((x) => x.contract === id);
    const [now, next, real] = f ? [f.now, f.next, r && r.real].map((a) => swapOf(f, a)) : [];
    if (now && next) console.log(`  ${now.gives}: ${now.gets} before, ${next.gets} forecast${real ? `, ${real.gets} really (${r.verdict})` : ""}`);
  }
  const example = pools.find((f) => f.exit);
  if (example) console.log(`  a real depositor leaving through Lever Exit: ${withdrawalOf(example, example.exit.paid)}, one of ${s.exits}`);

  const byTime = [...files.values()];
  for (const r of d.results) {
    const at = byTime.find((f) => f.doc.contracts.some((x) => x.contract === r.contract && x.time === r.forecast_time));
    for (const b of resultProblems(r, at && at.anchor, at && at.doc, d.upgrades.find((u) => u.contract === r.contract))) fail.push(`${r.contract}: ${b}`);
  }
  const code = await codeNow([...new Set([...d.latest.contracts, ...d.results].map((x) => x.contract))]).catch(() => null);
  if (code) {
    const waiting = new Map([...d.latest.contracts.map((f) => [f.contract, f.waiting]), ...d.results.map((r) => [r.contract, r.code])]);
    const live = [...waiting].filter(([id, hash]) => code.get(id) === hash).length;
    console.log(`\nMainnet now: ${live} of ${waiting.size} run the new code.`);
  } else console.log("\nMainnet could not be read just now.");
  if (d.results.length) {
    console.log(`Compared so far: ${s.live}. As forecast: ${s.exact + s.codeOnly + s.moved} (${s.exact} pools to the last digit, ${s.moved} that traded in between, ${s.codeOnly} with no money). Not as forecast: ${s.missed}. No forecast: ${s.unforecast}.`);
    for (const r of d.results.filter((x) => x.verdict === "miss")) console.log(`  missed: ${r.name} ${r.contract}`);
  }
  // a miss is a result, not a broken record: only a record that does not hold up fails
  console.log(fail.length ? `${fail.join("\n")}\nFAIL ${fail.length} problem${fail.length === 1 ? "" : "s"}` : `PASS every forecast matches its hash on testnet${d.results.length ? ", and every result follows from a forecast recorded before the upgrade" : ""}`);
  process.exit(fail.length ? 1 : 0);
}

if (args[0] === "upgrades") await findUpgrades(args[1]);
else await check(args[0]);
