// Check before you sign, offline: four real mainnet transactions (envelopes from Horizon, 26 Dec
// 2026). The contract lists were confirmed with the Stellar CLI's own decoder.
// Run: node --test scripts/guard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnvelope, verdict, summarize, checkTransaction, whatToDo } from "../assets/guard.js";
import { pendingUpgrade } from "../assets/quick.js";

const tx = Object.fromEntries(JSON.parse(readFileSync(new URL("./guard.fixtures.json", import.meta.url))).map((t) => [t.hash.slice(0, 8), t.xdr]));

test("one swap through the Soroswap aggregator can run 17 contracts", () => {
  const t = parseEnvelope(tx["8d42e849"]);
  assert.equal(t.call.contract, "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4");
  assert.equal(t.call.function, "swap_exact_in");
  assert.equal(t.contracts.length, 17);
  assert.ok(t.contracts.includes(t.call.contract));
  assert.equal(new Set(t.contracts).size, 17);
});

test("other real transactions give their call and every contract in the footprint", () => {
  const n = (h) => { const t = parseEnvelope(tx[h]); return [t.call.function, t.contracts.length]; };
  assert.deepEqual(n("4d351f5f"), ["swap_chained", 6]);
  assert.deepEqual(n("920ccb0c"), ["withdraw", 3]);
  assert.deepEqual(n("0291d74b"), ["exec", 16]);
});

test("text that is not a transaction is refused in plain words", async () => {
  assert.throws(() => parseEnvelope("hello world!"), /not a transaction|Could not read|cut short/);
  assert.throws(() => parseEnvelope(tx["920ccb0c"].slice(0, 200)), /cut short|Could not read/);
  await assert.rejects(() => checkTransaction("AAAA"), /cut short|Could not read/);
});

const fixed = { code: { replaceVia: [] } };
const open = { code: { replaceVia: ["update_current_contract_wasm"] } };
const v = (c) => ({ ...c, verdict: verdict({ now: 100, ...c }) });

test("one key is said only when Lever confirmed it; otherwise the signer is left open", () => {
  assert.equal(v(fixed).verdict.level, "fixed");
  assert.equal(v({ sac: true }).verdict.level, "asset");
  assert.match(v(open).verdict.text, /who must sign was not confirmed/);
  assert.equal(v({ ...open, known: { one_key: true } }).verdict.level, "danger");
  assert.equal(v({ ...open, known: { one_key: false, signers: "2 of 3 keys", wait: "3 days" } }).verdict.text, "Its code can be replaced, normally after 3 days");
  assert.equal(v({ ...open, pending: { ready_at: 1798304604 } }).verdict.text, "New code is scheduled, ready from 2026-12-26 17:03 UTC");
  assert.equal(v({ error: "x" }).verdict.level, "unknown");
});

test("the summary counts each kind once and never calls an unread contract safe", () => {
  const list = [v({ ...open, pending: { ready_at: 200 } }), v({ ...open, known: { one_key: true } }), v(open), v(fixed)];
  assert.equal(summarize(list), "This transaction can run 4 contracts. One already has new code scheduled. One can have its code replaced at once by a single key. One more can have its code replaced.");
  assert.equal(summarize([v(fixed), v({ sac: true })]), "This transaction can run 2 contracts. None of them can have its code replaced.");
  assert.match(summarize([v(fixed), v({ error: "x" })]), /One could not be read\.$/);
  assert.equal(summarize([]), "This transaction calls no contracts.");
});

test("a scheduled upgrade is read from storage by the same rule as the engine", () => {
  const sym = (s) => ({ t: "vec", v: [{ t: "sym", v: s }] });
  const waiting = new Uint8Array(32).fill(0xbb);
  const st = (deadline) => [{ k: sym("UpgradeDeadline"), v: { t: "int", v: String(deadline) } }, { k: sym("FutureWASM"), v: { t: "bytes", v: waiting } }];
  const now = 1798295700;
  assert.deepEqual(pendingUpgrade(st(1798304604), "aa", now), { ready_at: 1798304604, code: "bb".repeat(32) });
  assert.equal(pendingUpgrade(st(0), "aa", now), null);
  assert.equal(pendingUpgrade(st(1798304604), "bb".repeat(32), now), null);
  assert.ok(pendingUpgrade(st(now - 60), "aa", now));
});

test("a confirmed signer is dropped once the contract runs other code", () => {
  const known = { one_key: true, signers: "G", wasm: "old" };
  assert.equal(v({ code: { ...open.code, hash: "old" }, known }).verdict.level, "danger");
  assert.match(v({ code: { ...open.code, hash: "new" }, known }).verdict.text, /was since Lever last confirmed/);
});

test("an impossible operation count is an error, not a transaction without contracts", () => {
  const raw = Buffer.from(tx["8d42e849"], "base64");
  // the count sits before the operation: no source (0), then type 24
  const at = raw.indexOf(Buffer.from([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 24]));
  assert.ok(at > 0);
  for (const n of [0, 2, 4000000000]) {
    raw.writeUInt32BE(n, at);
    assert.throws(() => parseEnvelope(raw.toString("base64")), /Could not read this transaction/);
  }
});

test("code that still has to wait is not labelled as able to change now", () => {
  const at = (ready_at) => v({ code: { hash: "a", replaceVia: ["x"] }, pending: { ready_at } }).verdict;
  assert.deepEqual([at(200).level, at(200).label], ["danger", "New code waiting"]);
  assert.deepEqual([at(50).level, at(50).label], ["danger", undefined]);
});

test("the advice follows the worst finding", () => {
  const code = { hash: "a", replaceVia: ["x"] };
  const fixed = v({ code: { hash: "a", replaceVia: [] } });
  const waiting = v({ code, now: 100, pending: { ready_at: 1798792440 } });
  assert.match(whatToDo([fixed]), /^None of this code can change/);
  assert.match(whatToDo([fixed, v({ code })]), /^Nothing is waiting to change/);
  assert.match(whatToDo([v({ code }), waiting]), /check again on 1 January, when new code can go live/);
  assert.match(whatToDo([v({ code, pending: { ready_at: 50 } })]), /^New code can go live at any moment/);
  assert.match(whatToDo([waiting, v({ error: "busy" })]), /^Not everything could be read/);
  assert.equal(whatToDo([]), "");
});
