import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { called, functions, held, isUpload, lasting, match, outcome, preimage, replaceable, score, shared, switchOf, tally, uploadedCode } from "../assets/early.js";
import { encodeStrkey } from "../assets/quick.js";
import { transactionsOf } from "./early-effects.mjs";

const real = JSON.parse(readFileSync(new URL("early.fixtures.json", import.meta.url)));
const TARGET = "CBI5TAWZE6IIVIA7IXVZBA43O6CSN7NLOGK44Y5F3NVEZPUXVM2EIZO3";
// (module (func (export "a")) (func (export "_b"))
const WASM = Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 7, 10, 2, 1, 0x61, 0, 0, 2, 0x5f, 0x62, 0, 0, 10, 4, 1, 2, 0, 0x0b]);
const T = (minutes) => new Date(Date.UTC(2026, 11, 30, 12, minutes)).toISOString();

test("the address of a contract an account made is worked out from its operation", () => {
  const hash = createHash("sha256").update(preimage(real.create)).digest();
  assert.match(encodeStrkey(hash, 2 << 3), /^C[A-Z2-7]{55}$/);
  assert.equal(encodeStrkey(hash, 2 << 3), TARGET);
  assert.equal(preimage(real.call), null);
});

test("a call names the contract, and a failed one is not counted", () => {
  assert.equal(called([real.call]).length, 1);
  assert.deepEqual(called([{ ...real.call, transaction_successful: false }]), []);
  assert.equal(called([real.call, real.call]).length, 1);
  assert.deepEqual(called([real.create]), []);
});

test("the uploaded code is taken out of its transaction", () => {
  const n = WASM.length;
  const pad = new Uint8Array((4 - (n % 4)) % 4);
  const envelope = Buffer.from([0, 0, 0, 2, 9, 9, 9, 9, 0, 0, 0, n, ...WASM, ...pad, 1, 2, 3, 4]).toString("base64");
  assert.deepEqual(uploadedCode(envelope), WASM);
  assert.equal(uploadedCode(Buffer.from([0, 0, 0, 2, 0, 0x61, 0x73, 0x6d]).toString("base64")), null);
  assert.ok(isUpload({ function: "HostFunctionTypeHostFunctionTypeUploadContractWasm", transaction_successful: true }));
  assert.ok(!isUpload({ function: "HostFunctionTypeHostFunctionTypeUploadContractWasm", transaction_successful: false }));
});

test("private functions are left out of the comparison", () => {
  assert.deepEqual(functions(WASM), ["a"]);
  assert.deepEqual(functions(new Uint8Array([1, 2, 3])), []);
  assert.equal(shared(["a", "b"], ["b", "c"]), 1 / 3);
  assert.equal(shared([], []), 0);
});

test("the code goes to the contracts that run the most similar code", () => {
  const list = [
    { contract: "C1", code: "x", functions: ["a", "q"] }, { contract: "C2", code: "y", functions: ["a", "b", "c"] },
    { contract: "C3", code: "y", functions: ["a", "b", "c"] }, { contract: "C4", code: null, functions: [] },
  ];
  assert.deepEqual(match("new", ["a", "b", "c", "d"], list), { from: "y", shared: 0.75, contracts: ["C2", "C3"] });
  assert.equal(match("new", ["z"], list), null);
  // a contract that cannot change its code is never named
  assert.equal(match("new", ["a", "b", "c", "d"], [{ ...list[1], fixed: true }]), null);
  // a contract that runs the code already is not waiting for it
  assert.equal(match("y", ["a", "b", "c"], [list[1]]), null);
});

test("a switch event is read from the chain's own format", () => {
  const s = switchOf(real.event);
  assert.equal(s.contract, TARGET);
  assert.equal(s.from, "69b6bbf1858fb2062e05e28d528a9cc38500a817e752c98e7681c71985f83cc3");
  assert.equal(s.code, "771438cc5af94e386ece251679013e443351a3571376da3c05f47618fdce1d45");
});

test("a call is right only when a named contract switches after it was recorded", () => {
  const call = { code: "n", contracts: ["C1"], upload: { time: T(0) }, recorded: T(1) };
  const to = (contract, minutes, code = "n") => ({ contract, code, from: "o", time: T(minutes) });
  assert.deepEqual(outcome(call, []), { result: "waiting" });
  assert.equal(outcome(call, [to("C1", 3)]).result, "right");
  assert.equal(outcome(call, [to("C1", 3)]).ahead, 120);
  assert.equal(outcome(call, [to("C1", 1)]).result, "late");
  assert.equal(outcome(call, [to("C2", 3)]).result, "wrong");
  assert.equal(outcome(call, [to("C2", 2), to("C1", 3)]).result, "right");
  assert.equal(outcome(call, [to("C1", 3, "other")]).result, "waiting");
  assert.equal(outcome(call, [{ ...to("C1", 3), from: "n" }]).result, "waiting");
});

test("code put back in the same transaction is not an upgrade", () => {
  const s = (tx, from, code) => ({ tx, contract: "C1", from, code, time: T(5) });
  assert.deepEqual(lasting([s("t1", "a", "m"), s("t1", "m", "a")]), []);
  assert.equal(lasting([s("t1", "a", "m"), s("t1", "m", "b")]).length, 2);
  assert.equal(lasting([s("t1", "a", "m"), s("t2", "m", "a")]).length, 2);
  assert.equal(replaceable(WASM), false);
});

test("releases that were not called are counted too", () => {
  const call = (code) => ({ code, contracts: ["C1"], upload: { time: T(0) }, recorded: T(1) });
  const s = score({
    calls: [call("a"), call("b")],
    uploads: [{ code: "a" }, { code: "b" }, { code: "c" }],
    switches: [{ contract: "C1", from: "o", code: "a", time: T(5) }, { contract: "C5", from: "o", code: "c", time: T(6) }, { contract: "C6", from: "o", code: "d", time: T(7) }, { contract: "C7", from: "o", code: "d", time: T(8) }],
  });
  assert.deepEqual([s.right, s.waiting, s.wrong, s.releases, s.unmatched, s.older], [1, 1, 0, 3, 1, 1]);
});

test("changes are counted, and compared again after the switch", () => {
  const item = (tx, f, change) => ({ ...(tx && { tx }), function: f, change });
  const before = { items: [item("t1", "swap", "same"), item("t2", "swap", "money"), item("t3", "swap", "same"), item(null, "fee", "value")] };
  assert.deepEqual(tally(before.items).calls, { same: 2, value: 0, money: 1, refused: 0, unusable: 0 });
  assert.equal(tally(before.items).questions.value, 1);
  const after = { items: [item("t1", "swap", "same"), item("t2", "swap", "same"), item("t3", "swap", "unusable"), item(null, "fee", "value"), item(null, "new", "same")] };
  assert.deepEqual(held(before, after), { same: 2, other: 1 });
});

test("a contract's transactions come latest first, once each, without the failed ones", async () => {
  const pages = [{ events: [{ txHash: "a" }, { txHash: "b" }, { txHash: "a" }], cursor: `${100n << 32n}-1`, latestLedger: 200 }, { events: [{ txHash: "c" }], cursor: `${200n << 32n}-1`, latestLedger: 200 }];
  const ask = async (method, p) => method === "getHealth" ? { oldestLedger: 1, latestLedger: 200 } : method === "getEvents" ? pages.shift() : { status: p.hash === "a" ? "FAILED" : "SUCCESS", envelopeXdr: p.hash };
  assert.deepEqual(await transactionsOf("C", ask), [{ tx: "c", envelope: "c" }, { tx: "b", envelope: "b" }]);
});
