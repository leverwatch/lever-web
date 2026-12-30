// Check before you sign: every contract a transaction would call, and who could change each one.
//
//   import { checkTransaction } from "https://<this site>/assets/guard.js";
//   const { summary, contracts } = await checkTransaction(envelopeXdr);
//
// A Soroban transaction lists every ledger entry it may touch (its footprint). The contract
// instances in that list are the contracts whose code it can run, nested ones included. A
// transaction that was not prepared yet has no footprint, so it is simulated first; nothing is
// signed or sent. Plain browser code with no dependencies.

import { Reader, address, scval, quickCheck, encodeStrkey, unb64, rpc, RPCS } from "./quick.js";

const G = 6 << 3;
const MAX_CONTRACTS = 40;
const AT_ONCE = 6; // reads in flight, to stay polite to a public RPC

const many = (r, f) => Array.from({ length: r.u32() }, () => f(r));
const maybe = (r, f) => (r.u32() ? f(r) : null);
const accountId = (r) => { r.u32(); return encodeStrkey(r.bytes(32), G); };

function muxed(r) {
  const t = r.u32();
  if (t === 0) return encodeStrkey(r.bytes(32), G);
  if (t === 0x100) { r.u64(); return encodeStrkey(r.bytes(32), G); }
  throw new Error("unknown account type");
}

function asset(r, trustline = false) {
  const t = r.u32();
  if (t === 1) { r.bytes(4); accountId(r); } else if (t === 2) { r.bytes(12); accountId(r); } else if (t === 3 && trustline) r.bytes(32);
  else if (t !== 0) throw new Error("unknown asset type");
}

function preconditions(r) {
  const t = r.u32();
  const time = (x) => { x.u64(); x.u64(); };
  if (t === 1) time(r);
  else if (t === 2) {
    maybe(r, time);
    maybe(r, (x) => { x.u32(); x.u32(); });
    maybe(r, (x) => x.i64());
    r.u64(); r.u32();
    many(r, (x) => { const k = x.u32(); x.bytes(32); if (k === 3) x.var(); });
  } else if (t !== 0) throw new Error("unknown preconditions");
}

function memo(r) {
  const t = r.u32();
  if (t === 1) r.var(); else if (t === 2) r.u64(); else if (t === 3 || t === 4) r.bytes(32);
}

const invocation = (r) => ({ contract: address(r).id, function: r.text(), args: many(r, scval) });

function createContract(r, withArgs) {
  if (r.u32() === 0) { address(r); r.bytes(32); } else asset(r);
  const exec = r.u32();
  if (exec === 0) r.bytes(32); else if (exec === 2) { address(r); r.text(); }
  if (withArgs) many(r, scval);
}

function authorized(r) {
  const t = r.u32();
  const call = t === 0 ? invocation(r) : (createContract(r, t === 2), null);
  return { call, subs: many(r, authorized) };
}

// Who approved, and the last ledger the approval works in. The transaction's own source signs the
// whole transaction instead, so it has neither.
function credentials(r) {
  const t = r.u32();
  if (t === 0) return { by: null, until: null };
  if (t > 3) throw new Error("unknown credential type");
  const who = address(r);
  r.i64();
  const until = r.u32();
  scval(r);
  const delegate = (x) => { address(x); scval(x); many(x, delegate); };
  if (t === 3) many(r, delegate);
  return { by: who.id || null, until };
}

function hostFunction(r) {
  const t = r.u32();
  if (t === 0) {
    const from = r.o;
    const call = invocation(r);
    // the argument list as it came, to make the same call again
    const args = new Reader(r.b.slice(from, r.o));
    address(args); args.text();
    return { kind: "call", ...call, xdr: args.b.slice(args.o) };
  }
  if (t === 2) { r.var(); return { kind: "upload" }; }
  if (t === 1 || t === 3) { createContract(r, t === 3); return { kind: "create" }; }
  throw new Error("unknown host function");
}

function ledgerKey(r) {
  const t = r.u32();
  if (t === 0) { accountId(r); return null; }
  if (t === 1) { accountId(r); asset(r, true); return null; }
  if (t === 7) { r.bytes(32); return null; }
  if (t !== 6) throw new Error("unexpected ledger key in the footprint");
  const c = address(r);
  const k = scval(r);
  r.u32();
  return k.t === "instance_key" ? c.id : null;
}

// SorobanTransactionData: the contracts whose instances are in the footprint, and how many entries
// the call may write
export function footprint(r) {
  if (r.u32() === 1) many(r, (x) => x.u32());
  const [reads, writes] = [many(r, ledgerKey), many(r, ledgerKey)];
  return { contracts: [...new Set([...reads, ...writes].filter(Boolean))], writes: writes.length };
}
const footprintContracts = (r) => footprint(r).contracts;

// The first contract operation of a transaction envelope, and the contracts it can run.
export function parseEnvelope(xdr) {
  let bytes;
  try { bytes = unb64(String(xdr).replace(/\s+/g, "")); } catch { throw new Error("This is not a transaction: it should be one block of base64 text (XDR)."); }
  const r = new Reader(bytes);
  try {
    let t = r.u32();
    if (t === 5) { muxed(r); r.i64(); t = r.u32(); }
    if (t !== 2) throw new Error("only current transaction envelopes are read");
    const source = muxed(r);
    r.u32(); r.i64();
    preconditions(r); memo(r);
    const n = r.u32();
    if (n < 1 || n > 100) throw new Error(`it says it holds ${n} operations`);
    const opSource = maybe(r, muxed);
    const op = r.u32();
    if (op !== 24) return { source, call: null, contracts: null, operations: n, prepared: false };
    if (n !== 1) throw new Error("a contract call must be the only operation");
    const call = hostFunction(r);
    const auth = many(r, (x) => ({ ...credentials(x), root: authorized(x) }));
    const contracts = r.u32() === 1 ? footprintContracts(r) : null;
    return { source: opSource || source, call, auth, contracts, operations: n, prepared: Boolean(contracts) };
  } catch (e) {
    throw new Error(e instanceof RangeError ? "This transaction is cut short or not in the expected format." : `Could not read this transaction: ${e.message}.`);
  }
}

async function simulatedContracts(xdr, rpcUrl) {
  const out = await rpc(rpcUrl, "simulateTransaction", { transaction: xdr }).catch((e) => ({ error: e.message })) || {};
  if (out.error || !out.transactionData) throw new Error(`The network could not simulate it, so its contracts are not known: ${String(out.error || "no answer").split("\n")[0]}`);
  return footprintContracts(new Reader(unb64(out.transactionData)));
}

// What Lever confirmed earlier still counts only while the contract runs the code it was confirmed on.
export const stillKnown = (c) => (c.known && !(c.known.wasm && c.code && c.code.hash && c.known.wasm !== c.code.hash) ? c.known : null);

// How much a contract can change under you. `known` is what Lever confirmed by simulation.
export function verdict(c) {
  if (c.error) return { level: "unknown", text: `Could not be read: ${c.error}` };
  if (c.sac) return { level: "asset", text: "A Stellar asset contract: its code is part of the network" };
  // still waiting is not the same as ready: `label` says which
  if (c.pending) return { level: "danger", ...(c.pending.ready_at > c.now && { label: "New code waiting" }), text: `New code is scheduled, ready ${c.pending.ready_at > c.now ? "from" : "since"} ${new Date(c.pending.ready_at * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` };
  if (c.externalRef) return { level: "warn", text: "Its code is set by another contract, which can change it" };
  if (!c.code) return { level: "unknown", text: "Its code could not be read" };
  if (!c.code.replaceVia.length) return { level: "fixed", text: "Its code cannot be replaced" };
  const k = stillKnown(c);
  if (c.known && !k) return { level: "warn", text: "Its code can be replaced, and was since Lever last confirmed who must sign" };
  if (k && k.one_key) return { level: "danger", text: "One key can replace its code at once" };
  if (k && k.signers) return { level: "warn", text: `Its code can be replaced${k.wait ? `, normally after ${k.wait}` : ""}` };
  return { level: "warn", text: "Its code can be replaced; who must sign was not confirmed" };
}

const ORDER = { danger: 0, warn: 1, unknown: 2, fixed: 3, asset: 4 };
const NUMBERS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const word = (n) => NUMBERS[n] || String(n);
const Word = (n) => word(n)[0].toUpperCase() + word(n).slice(1);

// One or two plain sentences: how many contracts it can run, and the worst thing found.
export function summarize(contracts, total = contracts.length) {
  if (!contracts.length) return "This transaction calls no contracts.";
  const n = (f) => contracts.filter(f).length;
  const scheduled = n((c) => c.pending);
  const oneKey = n((c) => !c.pending && c.verdict.level === "danger");
  const other = n((c) => c.verdict.level === "warn");
  const unread = n((c) => c.verdict.level === "unknown") + (total - contracts.length);
  const out = [`This transaction can run ${total} contract${total === 1 ? "" : "s"}.`];
  if (scheduled) out.push(`${Word(scheduled)} already ${scheduled === 1 ? "has" : "have"} new code scheduled.`);
  if (oneKey) out.push(`${Word(oneKey)} can have ${oneKey === 1 ? "its" : "their"} code replaced at once by a single key.`);
  if (other) out.push(`${Word(other)}${scheduled || oneKey ? " more" : ""} can have ${other === 1 ? "its" : "their"} code replaced.`);
  if (unread) out.push(`${Word(unread)} could not be read.`);
  if (out.length === 1) out.push(contracts.length === 1 ? "Its code cannot be replaced." : "None of them can have its code replaced.");
  return out.join(" ");
}

// What the findings mean for this signature, in one line. Not whether the project is honest.
export function whatToDo(contracts) {
  if (!contracts.length) return "";
  const some = (f) => contracts.some(f);
  if (some((c) => c.verdict.level === "unknown")) return "Not everything could be read. Try again before you sign.";
  const waiting = contracts.filter((c) => c.pending);
  const day = (c) => new Date(c.pending.ready_at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  if (waiting.some((c) => c.pending.ready_at > c.now)) return `For this one call, the worst case below is what you risk. Before you leave money in these contracts, check again on ${day(waiting.reduce((a, b) => (a.pending.ready_at < b.pending.ready_at ? a : b)))}, when new code can go live.`;
  if (waiting.length) return "New code can go live at any moment. If you are leaving money in these contracts, wait until it has, then check again.";
  if (some((c) => c.verdict.level === "danger")) return "Sign only if you accept that one key can change what happens. Do not leave more money there than you can afford to lose.";
  if (some((c) => c.verdict.level === "warn")) return "Nothing is waiting to change. For this one call, the worst case below is what you risk. If you leave money there, check again from time to time.";
  return "None of this code can change. What is left is the worst case below, and any bug in the code.";
}

// `known(id)` may return { name, one_key, signers, wait, wasm } from Lever's published data; wasm is
// the code hash it was confirmed on.
export async function checkTransaction(xdr, { rpcUrl = RPCS, horizon, known = () => null } = {}) {
  const clean = String(xdr).replace(/\s+/g, "");
  const tx = parseEnvelope(clean);
  if (!tx.call) return { tx, contracts: [], summary: "This transaction calls no contracts, so no contract's code can run in it." };
  const ids = tx.contracts || (await simulatedContracts(clean, rpcUrl));
  const now = Date.now() / 1000;
  const contracts = [];
  const queue = ids.slice(0, MAX_CONTRACTS);
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const base = { id, now, called: id === tx.call.contract, known: known(id) };
      try {
        const opts = { rpcUrl, ...(horizon ? { horizon } : {}) };
        Object.assign(base, await quickCheck(id, opts));
      } catch (e) {
        base.error = String(e.message || e);
      }
      contracts.push({ ...base, verdict: verdict(base) });
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  contracts.sort((a, b) => ORDER[a.verdict.level] - ORDER[b.verdict.level] || Number(b.called) - Number(a.called) || (a.id < b.id ? -1 : 1));
  return { tx, contracts, more: Math.max(0, ids.length - MAX_CONTRACTS), summary: summarize(contracts, ids.length) };
}
