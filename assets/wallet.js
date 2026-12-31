// Every contract an account's latest transactions ran, who can change each one now, and what
// changed since an earlier reading. Read in the browser from public Horizon and RPC; no DOM here.

import { decodeStrkey, instanceKey, codeKey, parseInstance, parseCode, pendingUpgrade, replaceVia, assetName, addresses, isRole, isPending, rpc, RPCS } from "./quick.js";
import { parseEnvelope, verdict } from "./guard.js";

const HORIZON = "https://horizon.stellar.org";
export const TRANSACTIONS = 200; // the most Horizon gives in one answer
export const MAX_CONTRACTS = 60;
const CODES_AT_ONCE = 8;

export const isAccount = (a) => Boolean(decodeStrkey(a, 6 << 3));
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

// Newest first in, newest first out. A transaction counts when the account sent it or approved a
// call in it; one that only paid the account does not.
export function contractsUsed(transactions, account) {
  const used = new Map();
  let calls = 0, unread = 0;
  for (const t of transactions) {
    let tx;
    try { tx = parseEnvelope(t.envelope_xdr); } catch { unread++; continue; }
    if (!tx.call || !(tx.source === account || tx.auth.some((a) => a.by === account))) continue;
    calls++;
    for (const id of new Set([tx.call.contract, ...(tx.contracts || [])].filter(Boolean))) {
      const u = used.get(id) || { id, last: t.created_at, times: 0, called: false };
      u.times++;
      u.called = u.called || id === tx.call.contract;
      used.set(id, u);
    }
  }
  return { contracts: [...used.values()], calls, unread };
}

async function transactionsOf(account, horizon) {
  let failed;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 700 * i));
    try {
      const r = await fetch(`${horizon}/accounts/${account}/transactions?order=desc&limit=${TRANSACTIONS}`, { signal: AbortSignal.timeout(25000) });
      if (r.status === 404) throw Object.assign(new Error("No account with this address on Stellar mainnet."), { final: true });
      if (r.ok) return (await r.json())._embedded.records;
      failed = `it answered ${r.status}`;
    } catch (e) {
      if (e.final) throw e;
      failed = e.name === "TimeoutError" ? "it took too long" : "the connection failed";
    }
  }
  throw new Error(`${new URL(horizon).host} could not be read: ${failed}. Try again in a moment.`);
}

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

async function entries(keys, size, rpcUrl) {
  const out = new Map();
  let ledger = 0;
  for (const part of chunks(keys, size)) {
    const r = await rpc(rpcUrl, "getLedgerEntries", { keys: part });
    ledger = r.latestLedger;
    for (const e of r.entries || []) out.set(e.key, e.xdr);
  }
  return { out, ledger };
}

// All contracts in a few requests. `codes` maps a code hash Lever has read before to the ways that
// code can replace itself, so only code it has never seen is downloaded.
export async function readContracts(ids, { rpcUrl = RPCS, codes = new Map(), known = () => null, now = Date.now() / 1000 } = {}) {
  const keyOf = new Map(ids.map((id) => [id, instanceKey(decodeStrkey(id, 2 << 3))]));
  const { out, ledger } = await entries([...keyOf.values()], 100, rpcUrl);
  const list = ids.map((id) => {
    const c = { id, now, known: known(id), code: null, pending: null };
    const xdr = out.get(keyOf.get(id));
    if (!xdr) return { ...c, error: "it is archived or no longer exists" };
    try {
      const i = parseInstance(xdr);
      return { ...c, sac: i.sac, asset: i.sac ? assetName(i.storage) : "", externalRef: i.externalRef, wasm: i.wasm, hash: i.wasm ? hex(i.wasm) : "", storage: i.storage };
    } catch (e) {
      return { ...c, error: String(e.message || e) };
    }
  });
  const missing = new Map(list.filter((c) => c.wasm && !codes.has(c.hash)).map((c) => [codeKey(c.wasm), c.hash]));
  const read = new Map(codes);
  const fetched = await entries([...missing.keys()], CODES_AT_ONCE, rpcUrl).catch(() => ({ out: new Map() }));
  for (const [key, xdr] of fetched.out) {
    try { read.set(missing.get(key), replaceVia(WebAssembly.Module.imports(new WebAssembly.Module(parseCode(xdr))))); } catch { /* stays not read */ }
  }
  const contracts = list.map(({ wasm, hash, storage, ...c }) => {
    if (hash && read.has(hash)) c.code = { hash, replaceVia: read.get(hash) };
    if (c.code && c.code.replaceVia.length) c.pending = pendingUpgrade(storage, hash, now);
    const roles = storage && !c.sac ? addresses(storage).filter((a) => isRole(a.path) && !isPending(a.path)).slice(0, 3) : [];
    return { ...c, hash: hash || "", roles, verdict: verdict(c) };
  });
  return { contracts, ledger };
}

const ORDER = { danger: 0, warn: 1, unknown: 2, fixed: 3, asset: 4 };

// `also` are contracts remembered from an earlier visit, read again even if they left the latest
// transactions.
export async function checkWallet(account, { horizon = HORIZON, also = [], ...opts } = {}) {
  if (!isAccount(account)) throw new Error("Enter a Stellar account address (56 characters, starting with G).");
  const transactions = await transactionsOf(account, horizon);
  const { contracts: used, calls, unread } = contractsUsed(transactions, account);
  const by = new Map(used.map((u) => [u.id, u]));
  const all = [...new Set([...by.keys(), ...also])];
  const ids = all.slice(0, MAX_CONTRACTS);
  const { contracts, ledger } = ids.length ? await readContracts(ids, opts) : { contracts: [], ledger: 0 };
  const list = contracts.map((c) => ({ ...c, last: null, times: 0, called: false, ...by.get(c.id) }));
  list.sort((a, b) => ORDER[a.verdict.level] - ORDER[b.verdict.level] || Number(Boolean(b.pending)) - Number(Boolean(a.pending)) || Number(b.called) - Number(a.called) || b.times - a.times);
  return { account, contracts: list, transactions: transactions.length, calls, unread, more: all.length - ids.length, ledger };
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const walletSummary = (r) => Object.values(walletParts(r)).filter(Boolean).join(" ");

/** The same sentences in three parts: how many contracts, what can change, and the rest. */
export function walletParts(r) {
  if (!r.contracts.length) return { total: `None of this account's last ${count(r.transactions, "transaction", "transactions")} ran a contract.`, change: "", rest: "" };
  const n = (f) => r.contracts.filter(f).length;
  const waiting = n((c) => c.pending);
  const oneKey = n((c) => !c.pending && c.verdict.level === "danger");
  const other = n((c) => c.verdict.level === "warn");
  const unknown = n((c) => c.verdict.level === "unknown");
  const total = `This account's latest transactions ran ${count(r.contracts.length + r.more, "contract", "contracts")}.`;
  const out = [];
  if (waiting) out.push(`${waiting} ${waiting === 1 ? "has" : "have"} new code waiting.`);
  if (oneKey) out.push(`${oneKey} can have ${oneKey === 1 ? "its" : "their"} code replaced at once by a single key.`);
  if (other) out.push(`${other}${waiting || oneKey ? " more" : ""} can have ${other === 1 ? "its" : "their"} code replaced.`);
  const skips = n((c) => !c.pending && c.verdict.level === "warn" && c.known && c.known.skippable);
  if (skips) out.push(`${skips} of those normally ${skips === 1 ? "waits" : "wait"} first, but the wait can be skipped.`);
  const rest = unknown ? `${unknown} could not be read.` : out.length ? "" : "None of them can have its code replaced.";
  return { total, change: out.join(" "), rest };
}

// ---------- what changed since an earlier reading ----------

// Who the upgrade asked for, as one comparable text. Empty when any part was not read, so a busy
// server never looks like a change.
export function signersOf(entry) {
  const needs = ((entry || {}).upgrade || []).flatMap((u) => u.needs || []);
  if (!needs.length || entry.error || needs.some((n) => !/^(\d+ of \d+|contract)$/.test(n.keys))) return "";
  return [...new Set(needs.map((n) => `${n.address} ${n.keys}`))].sort().join(", ");
}

// The part of a published directory entry, or of a live reading, that is worth comparing.
export const noted = (e) => ({ hash: e.wasm || "", ready: e.pending ? e.pending.ready_at : 0, signers: signersOf(e) });
export const notedLive = (c, entry) => ({ hash: c.hash, ready: c.pending ? c.pending.ready_at : 0, signers: signersOf(entry) });

const minute = (unix) => `${new Date(unix * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const brief = (signers) => signers.replace(/[CG][A-Z2-7]{55}/g, (a) => `${a.slice(0, 5)}…${a.slice(-4)}`).replace(/ (\d+ of \d+|contract)/g, " ($1)");

// Plain sentences for one contract, from two notes. Something missing on either side says nothing.
export function changes(before, after) {
  const out = [];
  const replaced = before.hash && after.hash && before.hash !== after.hash;
  if (replaced) out.push(`Its code was replaced: ${before.hash.slice(0, 8)}… is now ${after.hash.slice(0, 8)}…`);
  if (after.ready && after.ready !== before.ready) out.push(`New code was scheduled, ready from ${minute(after.ready)}`);
  if (before.ready && !after.ready && after.hash && !replaced) out.push("The scheduled upgrade was called off or cleared: the same code still runs");
  if (before.signers && after.signers && before.signers !== after.signers) out.push(`Who must sign an upgrade changed: ${brief(before.signers)} is now ${brief(after.signers)}`);
  return out;
}

// ---------- remembered in this browser only ----------

const KEY = "lever.wallets";
const MAX_WALLETS = 5, MAX_LOG = 30;

export function remembered(store) {
  try {
    const v = JSON.parse(store.getItem(KEY));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

const write = (store, all) => { try { store.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; } };

// Compares this reading with the last visit, or with `published` for a contract not seen on one,
// then remembers it. Changes found earlier stay in the log with the dates they fall between.
export function visit(store, r, { published = null, entry = () => null, name = (id) => id, now = new Date().toISOString() } = {}) {
  const all = remembered(store);
  const past = all[r.account] || null;
  const notes = { ...((past && past.notes) || {}) };
  const found = [];
  let compared = 0;
  for (const c of r.contracts) {
    if (!c.hash && !c.sac) continue; // not read now: keep the older note
    const after = notedLive(c, entry(c.id));
    const old = notes[c.id];
    const first = !old && published && published.notes.get(c.id);
    const before = old || first;
    if (before) {
      compared++;
      for (const text of changes(before, after)) found.push({ id: c.id, name: name(c.id), text, from: old ? past.at : published.at, to: now });
    }
    // a signer that could not be read this time does not erase the one read before
    notes[c.id] = { ...after, signers: after.signers || (old && old.signers) || "" };
  }
  const log = [...found, ...((past && past.log) || [])].slice(0, MAX_LOG);
  const kept = Object.entries(all).filter(([a]) => a !== r.account).sort((a, b) => (a[1].at < b[1].at ? 1 : -1)).slice(0, MAX_WALLETS - 1);
  const saved = write(store, Object.fromEntries([[r.account, { at: now, notes, log }], ...kept]));
  return { since: past ? past.at : published ? published.at : null, own: Boolean(past), compared, found, log, saved };
}

export function forget(store, account) {
  const all = remembered(store);
  delete all[account];
  write(store, all);
}
