// Tests the worst case against what really happened: takes mainnet transactions spread evenly over
// the last 7 days whose signature lists a payment, works out the most it lets leave the signer's
// account, and compares that with what Horizon says left it. Read only, about a minute.
// usage: node scripts/check-limits.mjs [samples of 200 transactions, default 100]
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { parseEnvelope } from "../assets/guard.js";
import { approved } from "../assets/loss.js";
import { rpc, RPCS, instanceKey, parseInstance, decodeStrkey, assetName } from "../assets/quick.js";

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const HORIZON = "https://horizon.stellar.org";
const samples = Number(process.argv[2] || 100);
const WEEK = 7 * 17280; // ledgers, at one every 5 seconds
const get = async (url) => {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (r?.ok) return r.json();
    if (i === 3) throw new Error(`${url} answered ${r ? r.status : "nothing"}`);
    await new Promise((done) => setTimeout(done, 1500 * 2 ** i));
  }
};

const latest = (await get(`${HORIZON}/ledgers?order=desc&limit=1`))._embedded.records[0].sequence;
const found = [];
let calls = 0;
function read(t) {
  let tx;
  try { tx = parseEnvelope(t.envelope_xdr); } catch { return; } // an old envelope type
  if (!tx.call?.contract) return;
  calls++;
  const limits = new Map(); // owner -> token -> most
  for (const a of tx.auth) {
    const owner = a.by || tx.source;
    for (const m of approved(a.root, owner).moves) {
      const mine = limits.get(owner) || limits.set(owner, new Map()).get(owner);
      mine.set(m.token, (mine.get(m.token) || 0n) + m.amount);
    }
  }
  if (limits.size) found.push({ hash: t.hash, contract: tx.call.contract, limits });
}
const starts = Array.from({ length: samples }, (_, i) => latest - Math.floor((i * WEEK) / samples));
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let ledger = starts.shift(); ledger; ledger = starts.shift()) {
    // a paging token is the ledger number in the upper 32 bits
    (await get(`${HORIZON}/transactions?order=desc&limit=200&cursor=${BigInt(ledger) << 32n}`))._embedded.records.forEach(read);
  }
}));

const names = new Map(); // token -> what Horizon calls it, for tokens that are Stellar assets
const nameOf = async (token) => {
  if (!names.has(token)) {
    const e = (await rpc(RPCS, "getLedgerEntries", { keys: [instanceKey(decodeStrkey(token, 2 << 3))] })).entries?.[0];
    const i = e && parseInstance(e.xdr);
    names.set(token, i?.sac ? assetName(i.storage) : null);
  }
  return names.get(token);
};
const stroops = (s) => BigInt(s.replace(".", ""));

const checked = new Set();
let compared = 0, exact = 0, less = 0;
const over = [];
const queue = [...found];
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let f = queue.shift(); f; f = queue.shift()) {
    const effects = (await get(`${HORIZON}/transactions/${f.hash}/effects?limit=200`))._embedded.records;
    for (const [owner, tokens] of f.limits) {
      if (owner[0] !== "G") continue; // Horizon reports balances of accounts only
      for (const [token, most] of tokens) {
        const name = await nameOf(token);
        if (!name) continue;
        const left = effects
          .filter((e) => e.type === "account_debited" && e.account === owner && (e.asset_type === "native" ? "XLM" : e.asset_code) === name)
          .reduce((n, e) => n + stroops(e.amount), 0n);
        compared++;
        checked.add(f.hash);
        if (left > most) over.push({ tx: f.hash, owner, name, left: String(left), most: String(most) });
        else if (left === most) exact++;
        else less++;
      }
    }
  }
}));
console.log(`${calls} contract calls over 7 days up to ledger ${latest}; ${found.length} of them, to ${new Set(found.map((f) => f.contract)).size} contracts, list a payment out of a signer's account`);
console.log(`${checked.size} could be compared (Stellar assets held by accounts), with ${compared} limits: ${exact} exactly the limit left, ${less} less, ${over.length} more`);
for (const o of over) console.log(JSON.stringify(o));
process.exit(over.length ? 1 : 0);
