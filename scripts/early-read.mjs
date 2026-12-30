// What the early calls read from mainnet: an uploader's past, and the code of the contracts in it.
import { createHash } from "node:crypto";
import { called, functions, hex, preimage, replaceable } from "../assets/early.js";
import { codeKey, decodeStrkey, encodeStrkey, instanceKey, parseCode, parseInstance, rpc, RPCS } from "../assets/quick.js";

const HORIZON = "https://horizon.stellar.org";
export const UPDATED = "AAAADwAAABFleGVjdXRhYmxlX3VwZGF0ZQAAAA=="; // the symbol executable_update
const HISTORY = 3; // pages of 200 operations read for each uploader

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function horizon(path, tries = 6) {
  for (let i = 0; ; i++) {
    const r = await fetch(path.startsWith("http") ? path : HORIZON + path, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && r.status === 404) return null;
    if (i + 1 >= tries) throw new Error(`${path} did not answer (${r ? r.status : "no reply"})`);
    await sleep(r && r.status === 429 ? 5000 : 700 * (i + 1));
  }
}

async function entries(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 100) {
    const r = await rpc(RPCS, "getLedgerEntries", { keys: keys.slice(i, i + 100) });
    for (const e of r.entries || []) out.set(e.key, e.xdr);
  }
  return out;
}

const known = new Map();
const fixed = new Set();
export async function functionsOf(codes) {
  const need = codes.filter((c) => !known.has(c));
  const key = (c) => codeKey(Uint8Array.from(Buffer.from(c, "hex")));
  const got = await entries(need.map(key));
  for (const c of need) if (got.has(key(c))) {
    const wasm = parseCode(got.get(key(c)));
    known.set(c, functions(wasm));
    if (!replaceable(wasm)) fixed.add(c);
  }
  return codes.map((c) => known.get(c) || []);
}

/**
 * The contracts an account used or made before `op`, with the code each runs, the last used first.
 * `then(contract, code)` can put back the code a contract ran at that time.
 */
export async function candidates(op, then = (_, code) => code) {
  const ops = [];
  let next = `/accounts/${op.source_account}/operations?order=desc&limit=200&cursor=${op.paging_token}`;
  for (let i = 0; i < HISTORY && next; i++) {
    const page = await horizon(next);
    const list = page ? page._embedded.records : [];
    ops.push(...list);
    next = list.length === 200 ? page._links.next.href : null;
  }
  const made = ops.filter((o) => o.transaction_successful).map(preimage).filter(Boolean).map((p) => encodeStrkey(createHash("sha256").update(p).digest(), 2 << 3));
  const ids = [...new Set([...called(ops), ...made])];
  const keys = ids.map((id) => instanceKey(decodeStrkey(id, 2 << 3)));
  const got = await entries(keys);
  const list = ids.map((contract, i) => {
    const wasm = got.has(keys[i]) && parseInstance(got.get(keys[i])).wasm;
    return { contract, code: then(contract, wasm ? hex(wasm) : null) };
  }).filter((c) => c.code);
  const names = await functionsOf([...new Set(list.map((c) => c.code))]);
  const by = new Map([...new Set(list.map((c) => c.code))].map((c, i) => [c, names[i]]));
  return list.map((c) => ({ ...c, functions: by.get(c.code), fixed: fixed.has(c.code) }));
}
