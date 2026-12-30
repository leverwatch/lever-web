// The pins a check hands to the guard, offline: a real contract's declared functions, and an RPC
// that answers from a table. Run: node --test scripts/pins.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declaredFunctions, worthHolding, readEnvelope, pinsFor, guardArgs, shown } from "../assets/pins.js";
import { parseEnvelope } from "../assets/guard.js";
import { b64, u32, codeKey } from "../assets/quick.js";

const file = (f) => readFileSync(new URL(`../assets/guard-test/${f}`, import.meta.url));
const PAY = file("pay.wasm");
const ID = "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4";
const OTHER = "CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK";
const HASH = "ab".repeat(32);

test("the functions a contract declares are read from its Wasm", () => {
  const [section] = WebAssembly.Module.customSections(new WebAssembly.Module(PAY), "contractspecv0");
  const fns = Object.fromEntries(declaredFunctions(new Uint8Array(section)).map((f) => [f.name, f.inputs]));
  assert.deepEqual(fns, { __constructor: 1, fee: 0, pay: 4, set_fee: 1, upgrade: 1 });
});

test("setters, running totals and anything that needs an argument are not held", () => {
  const f = (name, inputs = 0) => ({ name, inputs });
  assert.deepEqual(
    worthHolding([f("get_admin"), f("fee"), f("config"), f("set_fee"), f("fee_for", 1), f("accept_admin"), f("pause"), f("total_fees"), f("get_protocol_fees"), f("get_protocol_fee_fraction"), f("name")]),
    ["get_admin", "fee", "config", "get_protocol_fee_fraction"],
  );
});

test("the envelope made for a read is a plain call with no arguments", () => {
  for (const fn of ["fee", "admin", "get_config"]) {
    const t = parseEnvelope(readEnvelope(ID, fn));
    assert.deepEqual([t.call.contract, t.call.function, t.call.args.length, t.auth.length, t.operations], [ID, fn, 0, 0, 1]);
  }
});

const U32 = (n) => b64([...u32(3), ...u32(n)]);
const data = (writes) => b64([...u32(0), ...u32(0), ...u32(writes), ...Array(writes).fill([...u32(7), ...Array(32).fill(1)]).flat()]);
const codeEntry = () => b64([...u32(7), ...u32(0), ...Array(32).fill(0xab), ...u32(PAY.length), ...PAY, ...Array((4 - (PAY.length % 4)) % 4).fill(0)]);

async function withRpc(answer, run) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    const result = method === "getLedgerEntries" ? { entries: params.keys[0] === codeKey(Array(32).fill(0xab)) ? [{ xdr: codeEntry() }] : [] } : answer(parseEnvelope(params.transaction).call);
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  try { return await run(); } finally { globalThis.fetch = real; }
}
const c = (o) => ({ id: ID, called: false, sac: false, code: { hash: HASH, replaceVia: ["update_current_contract_wasm"] }, ...o });
const opts = { rpcUrl: "https://rpc.example" };

test("a pin holds the code and what the contract answers now", async () => {
  const got = await withRpc(() => ({ results: [{ xdr: U32(100), auth: [] }], transactionData: data(0) }), () => pinsFor({ contracts: [c({ called: true })] }, opts));
  assert.deepEqual(got, { left: 0, pins: [{ contract: ID, code: HASH, settings: [{ read: "fee", value: U32(100), shown: "100" }] }] });
});

test("a read that writes, asks for a signature or fails is not held", async () => {
  for (const bad of [
    { results: [{ xdr: U32(1), auth: [] }], transactionData: data(1) },
    { results: [{ xdr: U32(1), auth: ["AAAA"] }], transactionData: data(0) },
    { error: "it trapped" },
  ]) {
    const got = await withRpc(() => bad, () => pinsFor({ contracts: [c({ called: true })] }, opts));
    assert.deepEqual(got.pins, [{ contract: ID, code: HASH, settings: [] }]);
  }
});

test("the called contract is pinned even when its code is fixed; other fixed ones and assets are not", async () => {
  const fixed = { hash: HASH, replaceVia: [] };
  const contracts = [c({ called: true, code: fixed }), c({ id: OTHER, code: fixed }), c({ id: OTHER, sac: true, code: null }), c({ id: OTHER, code: null, externalRef: {} })];
  const got = await withRpc(() => ({ error: "no" }), () => pinsFor({ contracts }, opts));
  assert.deepEqual(got.pins.map((p) => p.contract), [ID]);
  // the one whose code another contract sets cannot be pinned, and that is said
  assert.equal(got.left, 1);
});

test("the guard's arguments carry the pins, in the order the contract stores its fields", () => {
  const S = {};
  // eslint-disable-next-line no-new-func -- the SDK's own browser build, checked by its hash in check-site.mjs
  new Function("exports", "module", file("stellar-sdk.min.js"))(S, { exports: S });
  const pins = [{ contract: ID, code: HASH, settings: [{ read: "fee", value: U32(100) }] }];
  const user = "GAYID3HFPR7XC7CIOYOEVEHZ6A2MDEYIUEA4BAWAB2OBSSYHQHRIPPER";
  const args = guardArgs(S, { user, pins, target: ID, fn: "pay", args: [S.nativeToScVal(7, { type: "u32" })] }).map((v) => S.scValToNative(v));
  const [who, [pin], target, fn, inner] = args;
  assert.deepEqual([who, target, fn, inner], [user, ID, "pay", [7]]);
  assert.deepEqual(Object.keys(pin), ["code", "contract", "settings"]);
  assert.equal(Buffer.from(pin.code).toString("hex"), HASH);
  assert.deepEqual([pin.contract, pin.settings], [ID, [{ args: [], read: "fee", value: [100] }]]);
});

test("a value is shown in words a person can check", () => {
  assert.equal(shown({ t: "map", v: [{ k: { t: "sym", v: "fee" }, v: { t: "int", v: "30" } }, { k: { t: "sym", v: "paused" }, v: { t: "bool", v: false } }] }), "{fee: 30, paused: false}");
  assert.equal(shown({ t: "vec", v: [{ t: "void" }, { t: "bytes", v: new Uint8Array([1, 255]) }] }), "[nothing, 01ff]");
});
