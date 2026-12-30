// From a check to a guard: what to hold each contract to before you approve a call.
//
//   import { checkTransaction } from "./guard.js";
//   import { pinsFor, guardArgs } from "./pins.js";
//   const pins = await pinsFor(await checkTransaction(envelopeXdr));
//
// A pin is a contract, the code it runs now, and what its own read functions answer now, such as
// fee() or get_admin(). Lever's guard contract refuses the call if any of it is different when the
// call arrives. Reads are simulated; nothing is signed or sent.

import { Reader, scval, unb64, b64, u32, rpc, RPCS, codeKey, parseCode, decodeStrkey } from "./quick.js";
import { footprint } from "./guard.js";

const C = 2 << 3;
const MAX_PINS = 8;
const MAX_SETTINGS = 6;

const many = (r, f) => Array.from({ length: r.u32() }, () => f(r));

function skipType(r) {
  const t = r.u32();
  if (t === 1000 || t === 1002) skipType(r);
  else if (t === 1001 || t === 1004) { skipType(r); skipType(r); } else if (t === 1005) many(r, skipType);
  else if (t === 1006) r.u32();
  else if (t === 2000) r.var();
}
const field = (r) => { r.var(); const name = r.text(); skipType(r); return name; };

// The functions a contract declares in its Wasm: name, number of arguments and their names.
export const declaredFunctions = (section) => declared(section).functions;
// The names it gives its own errors, by number.
export const declaredErrors = (section) => declared(section).errors;

function declared(section) {
  const r = new Reader(section);
  const out = [];
  const errors = new Map();
  while (r.o < section.length) {
    const kind = r.u32();
    r.var(); // the doc text, first in every entry
    if (kind === 0) {
      const name = r.text();
      const args = many(r, field);
      many(r, skipType);
      out.push({ name, inputs: args.length, args });
      continue;
    }
    r.var(); r.var(); // library and name
    if (kind === 1) many(r, field);
    else if (kind === 2) many(r, (x) => { const tuple = x.u32(); x.var(); x.var(); if (tuple) many(x, skipType); });
    else if (kind === 3 || kind === 4) many(r, (x) => { x.var(); const name = x.text(); const n = x.u32(); if (kind === 4 && !errors.has(n)) errors.set(n, name); });
    else if (kind === 5) { many(r, (x) => x.var()); many(r, (x) => { field(x); x.u32(); }); r.u32(); } else throw new Error(`unknown spec entry ${kind}`);
  }
  return { functions: out, errors };
}

// Reads worth holding: who is in charge, what it charges, what it relies on. Running totals are left
// out, they change by themselves. Names only pick what to try: a read must also prove it writes nothing.
const HOLD = /admin|owner|fee|oracle|config|paus|delay|treasury|guardian/i;
const NOT = /^(set|update|accept|claim|collect|withdraw|revoke|pause|unpause|apply|commit|transfer|renounce|cancel|init|kill|unkill)|total|accrued|collected|unclaimed|balance|reserve|reward|pending|future|(protocol|admin)_fees$/i;
export const worthHolding = (fns) => fns.filter((f) => f.inputs === 0 && HOLD.test(f.name) && !NOT.test(f.name)).map((f) => f.name);

// A transaction that calls contract.fn() with no arguments, for simulation only: the source is the
// all-zero account and there is no signature.
export function readEnvelope(contract, fn) {
  const name = new TextEncoder().encode(fn);
  const text = [...u32(name.length), ...name, ...Array((4 - (name.length % 4)) % 4).fill(0)];
  return b64([
    ...u32(2), ...u32(0), ...Array(32).fill(0), ...u32(100), ...u32(0), ...u32(1), ...u32(0), ...u32(0),
    ...u32(1), ...u32(0), ...u32(24), ...u32(0), ...u32(1), ...decodeStrkey(contract, C), ...text, ...u32(0), ...u32(0),
    ...u32(0), ...u32(0),
  ]);
}

export function shown(v) {
  if (v.t === "addr") return v.v.id || "an address";
  if (v.t === "int" || v.t === "bool" || v.t === "sym" || v.t === "str") return String(v.v);
  if (v.t === "void") return "nothing";
  if (v.t === "vec") return `[${v.v.map(shown).join(", ")}]`;
  if (v.t === "map") return `{${v.v.map((e) => `${shown(e.k)}: ${shown(e.v)}`).join(", ")}}`;
  if (v.t === "bytes") return [...v.v].map((b) => b.toString(16).padStart(2, "0")).join("");
  return v.t;
}

export async function readSetting(contract, fn, rpcUrl) {
  const out = await rpc(rpcUrl, "simulateTransaction", { transaction: readEnvelope(contract, fn) });
  const answer = !out.error && out.results && out.results[0];
  if (!answer || (answer.auth || []).length || footprint(new Reader(unb64(out.transactionData))).writes) return null;
  return { read: fn, value: answer.xdr, shown: shown(scval(new Reader(unb64(answer.xdr)))) };
}

// The functions declared by the code with this hash.
export const functionsOf = async (hash, rpcUrl = RPCS) => (await sectionsOf(hash, rpcUrl)).flatMap(declaredFunctions);
export async function errorName(hash, number, rpcUrl = RPCS) {
  return (await sectionsOf(hash, rpcUrl)).map((s) => declaredErrors(s).get(number)).find(Boolean) || null;
}

async function sectionsOf(hash, rpcUrl) {
  const code = await rpc(rpcUrl, "getLedgerEntries", { keys: [codeKey(hash.match(/../g).map((x) => parseInt(x, 16)))] });
  const module = new WebAssembly.Module(parseCode(code.entries[0].xdr));
  return WebAssembly.Module.customSections(module, "contractspecv0").map((s) => new Uint8Array(s));
}

async function settingsOf(c, rpcUrl) {
  const fns = await functionsOf(c.code.hash, rpcUrl);
  const found = await Promise.all(worthHolding(fns).slice(0, MAX_SETTINGS).map((f) => readSetting(c.id, f, rpcUrl).catch(() => null)));
  return found.filter(Boolean);
}

// Pins for the contract you call and every other one whose code can be replaced. `left` counts
// contracts that could not be pinned, because their code is set elsewhere or could not be read.
export async function pinsFor(result, { rpcUrl = RPCS } = {}) {
  const open = result.contracts.filter((c) => !c.sac && (c.called || !c.code || c.code.replaceVia.length));
  const can = open.filter((c) => c.code && c.code.hash).slice(0, MAX_PINS);
  const pins = [];
  const queue = [...can.entries()];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [i, c] = next;
      pins[i] = { contract: c.id, code: c.code.hash, settings: await settingsOf(c, rpcUrl).catch(() => []) };
    }
  };
  await Promise.all([worker(), worker(), worker()]); // a few at a time, to stay polite to a public RPC
  return { pins, left: open.length - pins.length };
}

// The guard's arguments as ScVals, for @stellar/stellar-sdk (pass the SDK in):
//   Operation.invokeContractFunction({ contract: GUARD, function: "call", args: guardArgs(sdk, ...) })
export function guardArgs(S, { user, pins, target, fn, args }) {
  const { scvVec, scvMap } = S.xdr.ScVal;
  const symbol = (s) => S.nativeToScVal(s, { type: "symbol" });
  const address = (a) => new S.Address(a).toScVal();
  const map = (o) => scvMap(Object.entries(o).map(([k, val]) => new S.xdr.ScMapEntry({ key: symbol(k), val })));
  const parse = (x) => S.xdr.ScVal.fromXDR(x, "base64");
  const pin = (p) => map({
    code: S.nativeToScVal(Uint8Array.from(p.code.match(/../g), (x) => parseInt(x, 16))),
    contract: address(p.contract),
    settings: scvVec(p.settings.map((s) => map({ args: scvVec([]), read: symbol(s.read), value: scvVec([parse(s.value)]) }))),
  });
  return [address(user), scvVec(pins.map(pin)), address(target), symbol(fn), scvVec(args)];
}
