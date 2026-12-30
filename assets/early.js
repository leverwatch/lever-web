// New code on Stellar is uploaded before any contract can switch to it. Lever reads each upload on
// mainnet, works out which contract it is for, and records that on testnet before the switch.
// This file holds the rules, with no network access: the job, the checker and the page share them.

import { Reader, decodeStrkey, replaceVia, scval, unb64 } from "./quick.js";

export const PUBLISHER = "GDSHR5B43HJ4SEFTHS6L7WCMI62YWG2X5SZ5NSILEWMSYSHVQ6CGEMZG";
export const SUBJECT = "early";
export const SOURCE = "https://raw.githubusercontent.com/leverwatch/lever-web/early/";
export const NETWORK = "7ac33997544e3175d266bd022439b22cdb16508c01163f26e5cb2a3e1045a979";

/** How much of two function lists must be shared for the new code to count as the next version. */
export const ENOUGH = 0.5;

export const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const parameter = (p) => { try { return scval(new Reader(unb64(p.value))); } catch { return null; } };

export const isUpload = (op) => op.transaction_successful !== false && /UploadContractWasm/.test(op.function || "");

/** The uploaded code itself, out of the transaction that carried it. */
export function uploadedCode(envelope) {
  const b = unb64(envelope);
  const v = new DataView(b.buffer);
  for (let i = 4; i + 4 <= b.length; i += 4) {
    if (b[i] !== 0 || b[i + 1] !== 0x61 || b[i + 2] !== 0x73 || b[i + 3] !== 0x6d) continue;
    const n = v.getUint32(i - 4);
    if (n > 8 && i + n <= b.length) return b.slice(i, i + n);
  }
  return null;
}

/** What a contract made by `op` hashes to its address from; null when `op` makes none. */
export function createdFrom(op) {
  if (!/CreateContract/.test(op.function || "") || !op.address || !/^\d+$/.test(op.salt || "")) return null;
  let n = BigInt(op.salt);
  const salt = Array.from({ length: 32 }, () => { const x = Number(n & 255n); n >>= 8n; return x; }).reverse();
  return { address: op.address, salt };
}

/** Contracts an account called itself, latest first, from its operations, newest first. */
export function called(ops) {
  const out = [];
  for (const op of ops) {
    if (op.transaction_successful === false || !/InvokeContract/.test(op.function || "")) continue;
    const to = parameter(op.parameters[0] || {});
    if (to && to.t === "addr" && to.v.kind === "contract" && !out.includes(to.v.id)) out.push(to.v.id);
  }
  return out;
}

/** The functions a contract offers. */
export function functions(wasm) {
  try {
    return WebAssembly.Module.exports(new WebAssembly.Module(wasm)).filter((x) => x.kind === "function" && !x.name.startsWith("_")).map((x) => x.name).sort();
  } catch { return []; }
}

/** Whether code can replace itself. A contract that runs other code can never take an upgrade. */
export function replaceable(wasm) {
  try { return replaceVia(WebAssembly.Module.imports(new WebAssembly.Module(wasm))).length > 0; } catch { return false; }
}

export function shared(a, b) {
  const both = a.filter((x) => b.includes(x)).length;
  const all = a.length + b.length - both;
  return all ? both / all : 0;
}

/**
 * Which contracts the new code is for: those the uploader used before that run the code most like it.
 * `candidates`: [{ contract, code, functions, fixed }], the ones used last first.
 */
export function match(code, names, candidates) {
  let best = null;
  for (const c of candidates) {
    if (!c.code || c.code === code || c.fixed) continue;
    const s = shared(names, c.functions);
    if (s >= ENOUGH && (!best || s > best.shared)) best = { code: c.code, shared: s };
  }
  if (!best) return null;
  return { from: best.code, shared: Math.round(best.shared * 100) / 100, contracts: candidates.filter((c) => c.code === best.code).map((c) => c.contract) };
}

/** What the network hashes to get the address of a contract that `op` made; null when it made none. */
export function preimage(op) {
  const from = createdFrom(op);
  if (!from) return null;
  const account = from.address[0] === "G";
  const key = decodeStrkey(from.address, account ? 6 << 3 : 2 << 3);
  const network = NETWORK.match(/../g).map((x) => parseInt(x, 16));
  // ENVELOPE_TYPE_CONTRACT_ID, the network, CONTRACT_ID_PREIMAGE_FROM_ADDRESS, the maker, the salt
  return key && Uint8Array.from([0, 0, 0, 8, ...network, 0, 0, 0, 0, ...(account ? [0, 0, 0, 0, 0, 0, 0, 0] : [0, 0, 0, 1]), ...key, ...from.salt]);
}

/** An `executable_update` event: the contract that switched, the code it left and the code it took. */
export function switchOf(event) {
  const codes = event.topic.slice(1).map((x) => {
    const v = scval(new Reader(unb64(x)));
    const hash = v.t === "vec" && v.v.find((y) => y.t === "bytes" && y.v.length === 32);
    return hash ? hex(hash.v) : null;
  });
  return { contract: event.contractId, tx: event.txHash, ledger: event.ledger, time: event.ledgerClosedAt, from: codes[0] || null, code: codes[1] || null };
}

/** Without code that was put back in the same transaction: that moves a contract's data, no more. */
export function lasting(switches) {
  const groups = new Map();
  for (const s of switches) { const k = `${s.tx} ${s.contract}`; groups.set(k, [...(groups.get(k) || []), s]); }
  return [...groups.values()].flatMap((g) => (g.length > 1 && g[0].from === g.at(-1).code ? [] : g));
}

/**
 * How one call turned out. `call.recorded` is when testnet recorded it.
 * right: a named contract took the code after that. late: it took it before that.
 * wrong: only contracts that were not named took it. waiting: nobody has yet.
 */
export function outcome(call, switches) {
  const took = switches.filter((s) => s.code === call.code && s.from !== s.code && Date.parse(s.time) >= Date.parse(call.upload.time));
  const named = took.filter((s) => call.contracts.includes(s.contract)).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (named.length) {
    const early = named.find((s) => Date.parse(s.time) > Date.parse(call.recorded));
    return early ? { result: "right", at: early, ahead: (Date.parse(early.time) - Date.parse(call.recorded)) / 1000 } : { result: "late", at: named[0] };
  }
  return took.length ? { result: "wrong", at: took[0] } : { result: "waiting" };
}

/** Every call beside what happened, and every release on mainnet that no call was made for. */
export function score({ calls, switches: all, uploads }) {
  const switches = lasting(all);
  const rows = calls.map((c) => ({ ...c, ...outcome(c, switches) }));
  const count = (r) => rows.filter((x) => x.result === r).length;
  const releases = new Map();
  for (const s of switches) if (s.code && s.code !== s.from && !releases.has(s.code)) releases.set(s.code, s);
  const seen = new Set(uploads.map((u) => u.code));
  const uncalled = [...releases.values()].filter((s) => !calls.some((c) => c.code === s.code));
  return {
    rows, calls: rows.length, right: count("right"), late: count("late"), wrong: count("wrong"), waiting: count("waiting"),
    uploads: uploads.length, releases: releases.size,
    // code that was on the ledger before Lever started watching could not be called
    older: uncalled.filter((s) => !seen.has(s.code)).length, unmatched: uncalled.filter((s) => seen.has(s.code)).length,
  };
}

/** The calls and questions of one check, counted by what the new code changes. */
export function tally(items) {
  const count = (list) => Object.fromEntries(["same", "value", "money", "refused", "unusable"].map((k) => [k, list.filter((i) => i.change === k).length]));
  return { calls: count(items.filter((i) => i.tx)), questions: count(items.filter((i) => !i.tx)) };
}

/** After the switch: how many changes are the ones worked out before it. */
export function held(before, after) {
  const key = (i) => `${i.tx || ""} ${i.function}`;
  const was = new Map(before.items.map((i) => [key(i), i.change]));
  // a call that cannot be made any more, as its offer is gone or its money is spent, says nothing
  const both = after.items.filter((i) => i.change !== "unusable" && was.has(key(i)) && was.get(key(i)) !== "unusable");
  const same = both.filter((i) => was.get(key(i)) === i.change).length;
  return { same, other: both.length - same };
}
