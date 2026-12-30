// Lever's early calls, rechecked with no account and no keys:
//   1. every call and every user check matches the hash recorded for it on Stellar testnet;
//   2. the code of every call was really uploaded in the mainnet transaction it names, before it;
//   3. every call counted as right was recorded before the contract's own switch on mainnet.
// Usage: node scripts/early.mjs [folder]    a folder instead of the published files
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { PUBLISHER, SOURCE, SUBJECT, isUpload, score, switchOf, tally, uploadedCode } from "../assets/early.js";
import { anchorOperation, anchorProblems } from "../assets/forecast.js";
import { rpc, RPCS } from "../assets/quick.js";

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const folder = process.argv[2];
const HORIZON = "https://horizon.stellar.org";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

async function get(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r && (r.ok || r.status === 404)) return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    if (i === 5) throw new Error(`${url} did not answer`);
    await sleep(1000 * (i + 1));
  }
}
const read = async (path) => (folder ? (existsSync(join(folder, path)) ? readFileSync(join(folder, path)) : null) : get(SOURCE + path));
const json = async (path, or = null) => { const b = await read(path); return b ? JSON.parse(b) : or; };
const operation = async (url) => { const b = await get(url); return b && JSON.parse(b)._embedded.records[0]; };
async function each(list, n, f) { for (let i = 0; i < list.length; i += n) await Promise.all(list.slice(i, i + n).map(f)); }

const state = await json("state.json");
if (!state) { console.log("FAIL nothing is published"); process.exit(1); }
const [uploads, calls, switches, checks] = await Promise.all(["uploads.json", "calls.json", "switches.json", "effects.json"].map((f) => json(f, [])));
const fail = [];

async function anchored(a) {
  const [body, op] = await Promise.all([read(a.file), operation(anchorOperation(a.tx))]);
  if (!body) return void fail.push(`${a.file}: the file is missing`);
  for (const p of anchorProblems(a, sha256(body), op, PUBLISHER, SUBJECT)) fail.push(`${a.file}: ${p}`);
  if (op && op.created_at !== a.recorded) fail.push(`${a.file}: testnet recorded it at ${op.created_at}, not ${a.recorded}`);
  return JSON.parse(body);
}
await each(calls, 5, async (c) => {
  const doc = await anchored(c);
  if (!doc) return;
  if (["code", "contracts", "upload"].some((k) => JSON.stringify(doc[k]) !== JSON.stringify(c[k]))) fail.push(`${c.file}: the list says something else than the recorded file`);
  const [op, tx] = await Promise.all([operation(`${HORIZON}/transactions/${c.upload.tx}/operations`), get(`${HORIZON}/transactions/${c.upload.tx}`)]);
  const wasm = tx && uploadedCode(JSON.parse(tx).envelope_xdr);
  if (!op || !isUpload(op) || !wasm || sha256(wasm) !== c.code) fail.push(`${c.file}: that mainnet transaction did not upload this code`);
  else if (op.created_at !== c.upload.time) fail.push(`${c.file}: the upload was at ${op.created_at}`);
});
await each(checks, 5, anchored);

const s = score({ calls, switches, uploads });
// public servers keep a switch's own event for about a week
const oldest = (await rpc(RPCS, "getHealth", {})).oldestLedger;
await each(s.rows.filter((r) => r.result === "right"), 4, async (r) => {
  const tx = await get(`${HORIZON}/transactions/${r.at.tx}`);
  if (!tx || !JSON.parse(tx).successful || JSON.parse(tx).created_at !== r.at.time) return void fail.push(`${r.file}: its switch is not on mainnet as published`);
  if (r.at.ledger <= oldest) return;
  const e = await rpc(RPCS, "getEvents", { startLedger: r.at.ledger, endLedger: r.at.ledger + 1, filters: [{ type: "system", contractIds: [r.at.contract] }], pagination: { limit: 100 } });
  if (!(e.events || []).map(switchOf).some((x) => x.tx === r.at.tx && x.code === r.code)) fail.push(`${r.file}: mainnet shows no such switch of ${r.at.contract}`);
});

const span = (n) => (n < 120 ? `${Math.round(n)} seconds` : n < 7200 ? `${Math.round(n / 60)} minutes` : `${Math.round(n / 3600)} hours`);
console.log(`Watched mainnet from ${state.since} to ${state.read}${state.gaps.length ? `, except ${state.gaps.map((g) => `${g.from} to ${g.to}`).join(", ")}` : ""}`);
console.log(`${s.uploads} new codes uploaded, ${s.calls} matched to a contract and called.\n`);
for (const r of s.rows) {
  const how = { right: r.at && `right, ${span(r.ahead)} before ${r.at.contract} switched`, late: "too late, the contract had switched already", wrong: r.at && `wrong, ${r.at.contract} took it`, waiting: "no switch yet" }[r.result];
  console.log(`  ${r.recorded}  ${r.code.slice(0, 8)}  for ${r.contracts.length === 1 ? r.contracts[0] : `one of ${r.contracts.length} contracts`}: ${how}`);
  for (const c of checks.filter((x) => x.call === r.file)) {
    const { calls: a, questions: q } = tally((await json(c.file, { items: [] })).items);
    console.log(`      users of ${c.contract.slice(0, 8)}: ${a.same} real calls the same, ${a.value + a.money + a.refused} changed, ${a.unusable} could not be tried; ${q.same} questions the same, ${q.value + q.money + q.refused} changed${c.after ? `; after the switch ${c.after.same} as expected, ${c.after.other} not` : ""}`);
  }
}
console.log(`\nRight ${s.right}, wrong ${s.wrong}, too late ${s.late}, no switch yet ${s.waiting}.`);
console.log(`Mainnet releases in that time: ${s.releases}. Not called: ${s.unmatched} had no match, ${s.older} used code uploaded before the watch started or while it was not reading.`);
console.log(fail.length ? `${fail.join("\n")}\nFAIL ${fail.length} problem${fail.length === 1 ? "" : "s"}` : `PASS ${calls.length ? "every call matches its hash on testnet and its upload on mainnet" : "nothing has been called yet"}`);
process.exit(fail.length ? 1 : 0);
