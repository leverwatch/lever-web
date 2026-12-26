// One daily check that the demo is still usable during judging.
// Usage: node scripts/status.mjs [site URL or folder] [--testers path/to/log.md]
// Reads only public endpoints. With GH_TOKEN set it also reports the last scheduled track run.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { instanceKey, codeKey, decodeStrkey } from "../assets/quick.js";

const args = process.argv.slice(2);
const testersAt = args.indexOf("--testers");
const testers = testersAt >= 0 ? args[testersAt + 1] : null;
const site = args.find((a, i) => !a.startsWith("--") && !(testersAt >= 0 && i === testersAt + 1)) || ".";
const problems = [];
const lines = [];
const say = (ok, text) => { lines.push(`${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) problems.push(text); };

async function read(path) {
  if (/^https?:\/\//.test(site)) {
    const r = await fetch(`${site.replace(/\/$/, "")}/${path}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`${path} answered ${r.status}`);
    return r.json();
  }
  return JSON.parse(readFileSync(join(site, path), "utf8"));
}
async function rpc(url, method, params = {}) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
const hoursSince = (t) => (Date.now() - Date.parse(t)) / 3.6e6;
const hex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));

// 1. the published data and its age: GitHub starts a run every few hours, so 13 hours means several missed runs
try {
  const latest = await read("data/latest.json");
  const index = await read(latest.path);
  const age = hoursSince(index.generated);
  const failed = index.contracts.filter((c) => !c.ok).length;
  say(age < 13, `data ${latest.version}: ${index.contracts.length - failed} of ${index.contracts.length} contracts read, published ${age.toFixed(1)} h ago`);
} catch (e) {
  say(false, `published data not readable: ${e.message}`);
}

// 2. the track record: anchored versions, and the latest anchor checked on Horizon
try {
  const anchors = (await read("data/anchors.json")).filter((a) => a.tx);
  const last = anchors[anchors.length - 1];
  const r = await fetch(`https://horizon-testnet.stellar.org/transactions/${last.tx}`);
  const tx = r.ok ? await r.json() : null;
  say(Boolean(tx && tx.successful), `track record: ${anchors.length} anchored version${anchors.length === 1 ? "" : "s"}, latest ${last.version} in tx ${last.tx.slice(0, 8)}… (${tx && tx.successful ? "successful on testnet" : "not found on testnet"})`);
} catch (e) {
  say(false, `track record not readable: ${e.message}`);
}

// 3. what the live quick check depends on
for (const [name, url] of [["mainnet RPC rpc.lightsail.network", "https://rpc.lightsail.network"]]) {
  try {
    const l = await rpc(url, "getLatestLedger");
    say(true, `${name} answers (ledger ${l.sequence})`);
  } catch (e) {
    say(false, `${name}: ${e.message}`);
  }
}
try {
  const r = await fetch("https://horizon.stellar.org/");
  say(r.ok, `mainnet Horizon answers (${r.status})`);
} catch (e) {
  say(false, `mainnet Horizon: ${e.message}`);
}

// 4. the testnet contracts stay usable: instance and code time to live, in days at about 5 s a ledger
try {
  const testnet = "https://soroban-testnet.stellar.org";
  const now = (await rpc(testnet, "getLatestLedger")).sequence;
  const contracts = [
    ["registry", "CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ", "d75eea310d2481eac9495a264e13164dc8fa731fc25fcbe5c3271a73a2ff0aa5"],
    ["demo protocol", "CDEFOOEGJMAV5XWDHXKSLEYQJXWORA3TI7VGKGCIBQZPWNNX4PRQQE3Z", "dcda28b9981fcb530fcf62a23ef2ac08f2fb725ca7847e88127aa3bfae124de7"],
  ];
  for (const [name, id, wasm] of contracts) {
    const res = await rpc(testnet, "getLedgerEntries", { keys: [instanceKey(decodeStrkey(id, 16)), codeKey(hex(wasm))] });
    const ttl = (res.entries || []).map((e) => e.liveUntilLedgerSeq);
    const days = Math.min(...ttl.map((l) => ((l - now) * 5) / 86400));
    say(ttl.length === 2 && days > 14, `testnet ${name}: instance and code live for at least ${days.toFixed(0)} more days`);
  }
} catch (e) {
  say(false, `testnet contracts: ${e.message}`);
}

// 5. the scheduled job itself, when a token is available
if (process.env.GH_TOKEN) {
  try {
    const r = await fetch("https://api.github.com/repos/leverwatch/lever-web/actions/workflows/track.yml/runs?per_page=1", { headers: { authorization: `Bearer ${process.env.GH_TOKEN}` } });
    const run = (await r.json()).workflow_runs[0];
    say(run.conclusion === "success" || run.status !== "completed", `last track run: ${run.status} ${run.conclusion || ""} at ${run.created_at}`);
  } catch (e) {
    say(false, `track runs not readable: ${e.message}`);
  }
}

// 6. outside users who completed the core action, from the tester log (rows of its table)
if (testers && existsSync(testers)) {
  const rows = readFileSync(testers, "utf8").split("\n").filter((l) => /^\|\s*\d+\s*\|/.test(l));
  lines.push(`info outside testers logged: ${rows.length} (goal: 5, at least 24 h before the deadline)`);
}

console.log(lines.join("\n"));
console.log(problems.length ? `NOT USABLE: ${problems.length} problem${problems.length === 1 ? "" : "s"}` : "USABLE");
process.exit(problems.length ? 1 : 0);
