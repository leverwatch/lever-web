// The live quick check's decoding, offline: a real instance entry recorded from mainnet
// (Soroswap aggregator v3, ledger 66,132,261, from lever's fixtures/rpc) and a stand-in Wasm.
// Run: node --test scripts/quick.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeStrkey, encodeStrkey, instanceKey, parseInstance, addresses, isRole, isPending, keysNeeded, replaceVia, rpc } from "../assets/quick.js";

const AGG = "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4";
const AGG_INSTANCE = "AAAABgAAAAAAAAABI1hcr+JL0i13oyHhgXHfPYqYLIOOHhGg/KVbgwAN1hEAAAAUAAAAAQAAABMAAAAAchONcgwtiYMZBqX26I3Pgyq9oCEl+jLp8OvxcUBBkB8AAAABAAAAAQAAABAAAAABAAAAAQAAAA8AAAAGQ29uZmlnAAAAAAARAAAAAQAAAAgAAAAPAAAABWFkbWluAAAAAAAAEgAAAAAAAAAAMIHs5Xx/cXxIdhxKkPnwNMGTCKEBwILADpwZSweB4ocAAAAPAAAAC2FxdWFfcm91dGVyAAAAABIAAAABYDO0JQ5wTjFPsGSXPRhduSLK4L0nK6W/8ZqsVw8SrC8AAAAPAAAAD21pbl9wYXJ0bmVyX2JwcwAAAAADAAAAGQAAAA8AAAAGcGF1c2VkAAAAAAAAAAAAAAAAAA8AAAAKcGVuZF9hZG1pbgAAAAAAAQAAAA8AAAAMcHJvdG9jb2xfYnBzAAAAAwAAAAoAAAAPAAAAD3Nvcm9zd2FwX3JvdXRlcgAAAAASAAAAAQ3VxxDqakojsyIH/RMOrfnJzomfQwjpPk/+U/uvEIoEAAAADwAAAAh0cmVhc3VyeQAAABIAAAABkGLERFN3vDjN3+kWPeKy083TQbtOJaj/Wql0pBSaWFo=";

test("strkeys round-trip and bad checksums are refused", () => {
  const raw = decodeStrkey(AGG, 16);
  assert.equal(encodeStrkey(raw, 16), AGG);
  assert.equal(decodeStrkey(AGG.slice(0, 55) + "A", 16), null);
  assert.equal(decodeStrkey(AGG, 48), null, "a C key is not a G key");
  assert.equal(instanceKey(raw), "AAAABgAAAAEjWFyv4kvSLXejIeGBcd89ipgsg44eEaD8pVuDAA3WEQAAABQAAAAB");
});

test("the aggregator's stored admin is found at Config.admin", () => {
  const inst = parseInstance(AGG_INSTANCE);
  assert.equal([...inst.wasm].map((b) => b.toString(16).padStart(2, "0")).join(""), "72138d720c2d89831906a5f6e88dcf832abda02125fa32e9f0ebf1714041901f");
  const roles = addresses(inst.storage).filter((a) => isRole(a.path));
  assert.deepEqual(roles.map((r) => [r.path, r.address]), [["Config.admin", "GAYID3HFPR7XC7CIOYOEVEHZ6A2MDEYIUEA4BAWAB2OBSSYHQHRIPPER"]]);
  assert.ok(isPending("FutureEmergencyAdmin") && !isPending("EmergencyAdmin"));
});

test("keys needed follow the medium threshold, at least one key", () => {
  const signer = (w) => ({ type: "ed25519_public_key", weight: w });
  assert.deepEqual(keysNeeded({ thresholds: { med_threshold: 0 }, signers: [signer(1)] }), { n: 1, of: 1, threshold: 0 });
  assert.deepEqual(keysNeeded({ thresholds: { med_threshold: 2 }, signers: [signer(1), signer(1), signer(1)] }), { n: 2, of: 3, threshold: 2 });
  assert.equal(keysNeeded({ thresholds: { med_threshold: 1 }, signers: [signer(0)] }).locked, true);
});

test("code that imports l.6 can replace itself; other imports cannot", () => {
  // (module (import "l" "6" (func (param i64) (result i64)))) assembled by hand
  const wasm = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 126, 1, 126, 2, 7, 1, 1, 108, 1, 54, 0, 0]);
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(wasm));
  assert.deepEqual(replaceVia(imports), ["update_current_contract_wasm"]);
  assert.deepEqual(replaceVia([{ module: "x", name: "1", kind: "function" }]), []);
});

test("map-shaped storage keys read like Lever's paths (role=blocklister)", () => {
  const sym = (v) => ({ t: "sym", v });
  const storage = [{ k: { t: "vec", v: [sym("Role"), { t: "map", v: [{ k: sym("role"), v: sym("blocklister") }] }] }, v: { t: "addr", v: { kind: "account", id: "GDXX" } } }];
  assert.deepEqual(addresses(storage), [{ path: "Role(role=blocklister)", address: "GDXX", kind: "account" }]);
});

test("a code reference owned by another address is read, and storage after it still is (R2-H3)", () => {
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const str = (t) => { const b = [...new TextEncoder().encode(t)]; while (b.length % 4) b.push(0); return [...u32(t.length), ...b]; };
  const owner = decodeStrkey("GAYID3HFPR7XC7CIOYOEVEHZ6A2MDEYIUEA4BAWAB2OBSSYHQHRIPPER", 48);
  const account = [...u32(0), ...u32(0), ...owner];
  const instance = [
    ...u32(19), ...u32(2), ...account, ...str("v1"),
    ...u32(1), ...u32(1), ...u32(15), ...str("Admin"), ...u32(18), ...account,
  ];
  const entry = [...u32(6), ...u32(0), ...u32(1), ...decodeStrkey(AGG, 16), ...u32(20), ...u32(1), ...instance];
  const inst = parseInstance(Buffer.from(entry).toString("base64"));
  assert.deepEqual(inst.externalRef, { owner: "GAYID3HFPR7XC7CIOYOEVEHZ6A2MDEYIUEA4BAWAB2OBSSYHQHRIPPER", tag: "v1" });
  assert.equal(inst.wasm, null);
  assert.deepEqual(addresses(inst.storage).map((a) => a.path), ["Admin"]);
});

test("a busy RPC is asked again elsewhere, and an answer is final", async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const asked = [];
  const serve = (replies) => { asked.length = 0; globalThis.fetch = async (url) => { asked.push(url); const r = replies.shift(); if (!r) throw new TypeError("Failed to fetch"); return { ok: r[0] < 300, status: r[0], json: async () => r[1] }; }; };
  serve([[429, {}], [200, { result: { latestLedger: 7 } }]]);
  assert.deepEqual(await rpc(["https://a.test", "https://b.test"], "getLatestLedger", {}, 1), { latestLedger: 7 });
  assert.deepEqual(asked, ["https://a.test", "https://b.test"]);
  serve([null, [503, {}], [200, { result: 1 }]]);
  assert.equal(await rpc(["https://a.test", "https://b.test"], "m", {}, 1), 1);
  assert.deepEqual(asked, ["https://a.test", "https://b.test", "https://a.test"]);
  serve([[200, { error: { message: "bad request" } }]]);
  await assert.rejects(rpc("https://a.test", "m", {}, 1), /bad request/);
  assert.equal(asked.length, 1);
  serve([[429, {}], [429, {}]]);
  await assert.rejects(rpc("https://a.test", "m", {}, 1), /a\.test could not be read: it answered 429/);
});
