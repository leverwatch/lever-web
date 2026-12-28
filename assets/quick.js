// The live quick check: any mainnet contract, read in the browser from public RPC and Horizon.
// It answers two questions without Lever's backend: can the contract replace its own code
// (its Wasm imports l.6 or l.j), and who is stored under a role-like name, with how many keys.
// No calls are simulated and contract holders are not followed; the full report does both.

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

// strkey <-> 32 raw bytes, with the version byte and checksum checked
export function decodeStrkey(key, version) {
  if (typeof key !== "string" || key.length !== 56) return null;
  let bits = 0, value = 0;
  const out = [];
  for (const ch of key) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  if (out[0] !== version) return null;
  const crc = crc16(out.slice(0, 33));
  if (out[33] !== (crc & 0xff) || out[34] !== crc >> 8) return null;
  return new Uint8Array(out.slice(1, 33));
}

export function encodeStrkey(bytes, version) {
  const data = [version, ...bytes];
  const crc = crc16(data);
  data.push(crc & 0xff, crc >> 8);
  let bits = 0, value = 0, out = "";
  for (const b of data) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

const VERSION = { G: 6 << 3, C: 2 << 3 };
export const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// LedgerKey CONTRACT_DATA(contract, LEDGER_KEY_CONTRACT_INSTANCE, PERSISTENT) and CONTRACT_CODE(hash)
export const instanceKey = (contractBytes) => b64([...u32(6), ...u32(1), ...contractBytes, ...u32(20), ...u32(1)]);
export const codeKey = (hashBytes) => b64([...u32(7), ...hashBytes]);

// A small XDR reader: enough of ScVal for instance storage.
export class Reader {
  constructor(bytes) { this.b = bytes; this.o = 0; this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  u32() { const x = this.v.getUint32(this.o); this.o += 4; return x; }
  u64() { const x = this.v.getBigUint64(this.o); this.o += 8; return x; }
  i64() { const x = this.v.getBigInt64(this.o); this.o += 8; return x; }
  bytes(n) { const x = this.b.slice(this.o, this.o + n); this.o += n + ((4 - (n % 4)) % 4); return x; }
  var() { return this.bytes(this.u32()); }
  text() { return new TextDecoder().decode(this.var()); }
}

export function address(r) {
  const t = r.u32();
  if (t === 0) { r.u32(); return { kind: "account", id: encodeStrkey(r.bytes(32), VERSION.G) }; }
  if (t === 1) return { kind: "contract", id: encodeStrkey(r.bytes(32), VERSION.C) };
  if (t === 2) { r.u64(); return { kind: "account", id: encodeStrkey(r.bytes(32), VERSION.G) }; }
  if (t === 3) { r.u32(); r.bytes(32); return { kind: "other" }; }
  if (t === 4) { r.bytes(32); return { kind: "other" }; }
  throw new Error(`unknown address type ${t}`);
}

export function scval(r) {
  const t = r.u32();
  switch (t) {
    case 0: return { t: "bool", v: r.u32() === 1 };
    case 1: return { t: "void" };
    case 2: r.u32(); r.u32(); return { t: "error" };
    case 3: return { t: "int", v: String(r.u32()) };
    case 4: return { t: "int", v: String(r.v.getInt32((r.o += 4) - 4)) };
    case 5: case 7: case 8: return { t: "int", v: String(r.u64()) };
    case 6: return { t: "int", v: String(r.i64()) };
    case 9: { const hi = r.u64(), lo = r.u64(); return { t: "int", v: String((hi << 64n) | lo) }; }
    case 10: { const hi = r.i64(), lo = r.u64(); return { t: "int", v: String((hi << 64n) | lo) }; }
    case 11: case 12: r.bytes(32); return { t: "big" };
    case 13: return { t: "bytes", v: r.var() };
    case 14: case 15: return { t: t === 15 ? "sym" : "str", v: r.text() };
    case 16: { if (!r.u32()) return { t: "vec", v: [] }; const n = r.u32(); return { t: "vec", v: Array.from({ length: n }, () => scval(r)) }; }
    case 17: { if (!r.u32()) return { t: "map", v: [] }; const n = r.u32(); return { t: "map", v: Array.from({ length: n }, () => ({ k: scval(r), v: scval(r) })) }; }
    case 18: return { t: "addr", v: address(r) };
    case 19: {
      // ContractExecutable: Wasm hash (0), Stellar asset (1), or a code reference that
      // another address owns and can repoint (2, protocol 28)
      const exec = r.u32();
      if (exec > 2) throw new Error(`unknown contract executable type ${exec}`);
      const wasm = exec === 0 ? r.bytes(32) : null;
      const externalRef = exec === 2 ? { owner: address(r).id, tag: r.text() } : null;
      const storage = r.u32() ? Array.from({ length: r.u32() }, () => ({ k: scval(r), v: scval(r) })) : [];
      return { t: "instance", wasm, sac: exec === 1, externalRef, storage };
    }
    case 20: return { t: "instance_key" };
    case 21: r.i64(); return { t: "nonce" };
    default: throw new Error(`unknown ScVal type ${t}`);
  }
}

// RPC returns LedgerEntryData: CONTRACT_DATA (6) holds the instance; CONTRACT_CODE (7) the Wasm.
export function parseInstance(xdrB64) {
  const r = new Reader(unb64(xdrB64));
  if (r.u32() !== 6) throw new Error("not contract data");
  r.u32(); address(r); scval(r); r.u32();
  const v = scval(r);
  if (v.t !== "instance") throw new Error("not a contract instance");
  return v;
}

export function parseCode(xdrB64) {
  const r = new Reader(unb64(xdrB64));
  if (r.u32() !== 7) throw new Error("not contract code");
  // ext v1: ExtensionPoint, then ContractCodeCostInputs (its own ExtensionPoint and 10 counters)
  if (r.u32() === 1) for (let i = 0; i < 12; i++) r.u32();
  r.bytes(32);
  return r.var();
}

// storage paths in the same form as Lever's reports (Config.admin, Role(pauser), A[0])
function keyText(v) {
  if (v.t === "sym" || v.t === "str") return v.t === "str" ? JSON.stringify(v.v) : v.v;
  if (v.t === "vec" && v.v.length) return v.v.length === 1 ? keyText(v.v[0]) : `${keyText(v.v[0])}(${v.v.slice(1).map(keyText).join(", ")})`;
  if (v.t === "map" && v.v.length) return v.v.map((e) => `${keyText(e.k)}=${keyText(e.v)}`).join(",");
  if (v.t === "addr") return v.v.id || "address";
  if (v.t === "int" || v.t === "bool") return String(v.v);
  return "...";
}

export function addresses(storage) {
  const out = [];
  const walk = (path, v) => {
    if (v.t === "addr" && v.v.id) out.push({ path, address: v.v.id, kind: v.v.kind });
    else if (v.t === "map") v.v.forEach((e) => walk(`${path}.${keyText(e.k)}`, e.v));
    else if (v.t === "vec") v.v.forEach((e, i) => walk(`${path}[${i}]`, e));
  };
  storage.forEach((e) => walk(keyText(e.k), e.v));
  return out;
}

// A Stellar asset contract keeps its name in METADATA: "native", or "USDC:G...".
export function assetName(storage) {
  const m = storage.find((e) => keyText(e.k) === "METADATA");
  const n = m && m.v.t === "map" && m.v.v.find((e) => keyText(e.k) === "name");
  const name = n && n.v.t === "str" ? n.v.v : "";
  return name === "native" ? "XLM" : name.split(":")[0];
}

// same word list as Lever's report.rs ROLE_WORDS, and the same pending rule
const ROLE_WORDS = ["admin", "owner", "manager", "operator", "controller", "guardian", "govern", "keeper", "upgrader", "dao", "multisig", "timelock", "council", "emergency", "pause", "setter", "authority", "privileged", "signer", "role"];
const last = (p) => p.split(/[.[]/).pop().toLowerCase();
export const isRole = (path) => ROLE_WORDS.some((w) => path.toLowerCase().includes(w));
export const isPending = (path) => ["future", "pending", "proposed", "candidate"].some((w) => last(path).includes(w));

// Keys a G account needs for a contract call: the fewest positive-weight ed25519 keys reaching
// the medium threshold, at least one, at most 20 (as the Soroban host checks it).
export function keysNeeded(account) {
  const th = account.thresholds.med_threshold;
  const weights = account.signers.filter((s) => s.type === "ed25519_public_key" && s.weight > 0).map((s) => s.weight).sort((a, b) => b - a).slice(0, 20);
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    sum += weights[i];
    if (sum >= th && i + 1 >= 1) return { n: i + 1, of: weights.length, threshold: th };
  }
  return weights.length ? { locked: true, of: weights.length, threshold: th } : { locked: true, of: 0, threshold: th };
}

// An upgrade already scheduled, by the same rule as Lever's pending.rs: a stored upgrade deadline
// ahead of now, or one that has passed while different code is still waiting.
export function pendingUpgrade(storage, running, now) {
  let ready = null, code = null;
  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  const walk = (path, v) => {
    const p = path.toLowerCase();
    if (v.t === "map") return v.v.forEach((e) => walk(`${path}.${keyText(e.k)}`, e.v));
    if (v.t === "int" && p.includes("upgrade") && /deadline|time|eta|ready|unlock/.test(p) && Number(v.v) > 1577836800 && Number(v.v) < 1e10) ready = ready || Number(v.v);
    if (v.t === "bytes" && v.v.length === 32 && /future|pending|proposed|next|new/.test(p) && /wasm|hash|code/.test(p)) code = code || hex(v.v);
    return undefined;
  };
  storage.forEach((e) => walk(keyText(e.k), e.v));
  if (!ready || code === running) return null;
  return (ready > now && ready <= now + 400 * 86400) || (ready <= now && code) ? { ready_at: ready, code } : null;
}

export const replaceVia = (imports) => imports.filter((i) => i.module === "l" && (i.name === "6" || i.name === "j")).map((i) => (i.name === "6" ? "update_current_contract_wasm" : "update_current_contract_executable_ref"));

// Public mainnet RPCs, in the order they are asked.
export const RPCS = ["https://rpc.lightsail.network", "https://soroban-rpc.mainnet.stellar.gateway.fm"];

// Public endpoints refuse or drop requests when they are busy: ask the next one, then the first again.
async function ask(urls, init, wait) {
  let failed;
  for (const [i, url] of [...urls, urls[0]].entries()) {
    if (i) await new Promise((r) => setTimeout(r, wait * i));
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
      if (r.ok || (r.status === 404 && !init.method)) return { status: r.status, body: await r.json() };
      failed = `it answered ${r.status}`;
    } catch (e) {
      failed = e.name === "TimeoutError" ? "it took too long" : "the connection failed";
    }
  }
  throw new Error(`${new URL(urls[0]).host} could not be read: ${failed}. Try again in a moment.`);
}

export async function rpc(url, method, params, wait = 600) {
  const { body } = await ask([url].flat(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, wait);
  if (body.error) throw new Error(body.error.message || "RPC error");
  return body.result;
}

export async function quickCheck(id, { rpcUrl = RPCS, horizon = "https://horizon.stellar.org" } = {}) {
  const raw = decodeStrkey(id, VERSION.C);
  if (!raw) throw new Error("Not a valid Stellar contract address.");
  const inst = await rpc(rpcUrl, "getLedgerEntries", { keys: [instanceKey(raw)] });
  if (!inst.entries || !inst.entries.length) throw new Error("No contract with this address on mainnet (or it is archived).");
  const instance = parseInstance(inst.entries[0].xdr);
  const result = { id, ledger: inst.latestLedger, sac: instance.sac, asset: instance.sac ? assetName(instance.storage) : "", externalRef: instance.externalRef, code: null, roles: [] };
  if (instance.wasm) {
    const code = await rpc(rpcUrl, "getLedgerEntries", { keys: [codeKey(instance.wasm)] });
    if (code.entries && code.entries.length) {
      const imports = WebAssembly.Module.imports(new WebAssembly.Module(parseCode(code.entries[0].xdr)));
      result.code = { hash: [...instance.wasm].map((b) => b.toString(16).padStart(2, "0")).join(""), replaceVia: replaceVia(imports) };
    }
  }
  const roles = addresses(instance.storage).filter((a) => isRole(a.path));
  for (const role of roles.slice(0, 8)) {
    const entry = { ...role, pending: isPending(role.path), keys: null };
    if (role.kind === "account") {
      const r = await ask([horizon + "/accounts/" + role.address], {}, 600).catch(() => null);
      entry.keys = !r ? null : r.status === 404 ? { missing: true } : keysNeeded(r.body);
    }
    result.roles.push(entry);
  }
  result.pending = result.code && result.code.replaceVia.length ? pendingUpgrade(instance.storage, result.code.hash, Date.now() / 1000) : null;
  result.moreRoles = Math.max(0, roles.length - 8);
  return result;
}
