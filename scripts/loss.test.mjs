// The most a signature lets out, offline: real mainnet transactions (envelopes from Horizon, 26 Dec
// 2026) and made-up approvals for the cases they do not show.
// Run: node --test scripts/loss.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnvelope } from "../assets/guard.js";
import { units, approved, askedBack, explain, worstCase } from "../assets/loss.js";

const tx = Object.fromEntries(JSON.parse(readFileSync(new URL("./guard.fixtures.json", import.meta.url))).map((t) => [t.hash.slice(0, 8), t.xdr]));
const [ME, SHOP, XLM, USDC, POOL] = ["GME", "GSHOP", "CXLM", "CUSDC", "CPOOL"].map((x) => x.padEnd(56, "A"));
const addr = (id) => ({ t: "addr", v: { kind: id[0] === "G" ? "account" : "contract", id } });
const int = (v) => ({ t: "int", v: String(v) });
const call = (contract, fn, args, subs = []) => ({ call: { contract, function: fn, args }, subs });
const pay = (token, to, n, from = ME) => call(token, "transfer", [addr(from), addr(to), int(n)]);
const sac = (id) => ({ id, sac: true });
const contracts = (code = ["update_current_contract_wasm"], more = {}) => [sac(XLM), sac(USDC), { id: POOL, code: { hash: "aa", replaceVia: code }, ...more }];
const tokens = new Map([[XLM, { symbol: "XLM", decimals: 7 }], [USDC, { symbol: "USDC", decimals: 7 }]]);
const say = (root, { until = null, back = null, list = contracts(), yours = true, owner = ME } = {}) => explain({ owner, until, root }, { result: { contracts: list }, tokens, back, yours });

test("amounts are shown in whole tokens, exactly", () => {
  assert.equal(units("100000000", 7), "10");
  assert.equal(units("10850164", 7), "1.0850164");
  assert.equal(units("846297771562", 7), "84,629.7771562");
  assert.equal(units("5", 0), "5");
  assert.equal(units("1", 18), "0.000000000000000001");
});

test("a real swap lets 10 XLM out, to the contract it calls", () => {
  const t = parseEnvelope(tx["8d42e849"]);
  const a = approved(t.auth[0].root, t.source);
  assert.deepEqual(a.moves.map((m) => [m.amount, m.to]), [[100000000n, t.call.contract]]);
  assert.deepEqual(askedBack(t.call, ["user", "token_in", "amount_in", "token_out", "min_out", "routes", "partner"]), { name: "min_out", amount: 10850164n, token: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75" });
});

test("a transfer nested under other calls is found, and one from somebody else is not counted", () => {
  const t = parseEnvelope(tx["0291d74b"]);
  assert.deepEqual(approved(t.auth[0].root, t.source).moves.map((m) => m.amount), [846297771562n]);
  assert.equal(approved(call(POOL, "go", [], [pay(XLM, POOL, 5, SHOP)]), ME).moves.length, 0);
});

test("a real withdrawal approved separately lists no payment, and says when it ends", () => {
  const t = parseEnvelope(tx["920ccb0c"]);
  assert.equal(t.auth[0].until, 66199987);
  const a = approved(t.auth[0].root, t.auth[0].by);
  assert.deepEqual([a.moves.length, a.others], [0, [{ contract: t.call.contract, function: "withdraw" }]]);
});

test("payments of one token are added up and the parts are named", () => {
  const e = say(call(POOL, "swap", [], [pay(XLM, POOL, 30000000), pay(XLM, SHOP, 5000000), pay(USDC, POOL, 10000000)]));
  assert.equal(e.title, "At most 3.5 XLM and 1 USDC can leave your account.");
  const s = (id) => `${id.slice(0, 5)}…${id.slice(-4)}`;
  assert.deepEqual(e.lines.slice(1, 3), [`3 XLM and 1 USDC go to ${s(POOL)}.`, `0.5 XLM goes to ${s(SHOP)}.`]);
});

test("a transaction you sign yourself fails if the code changes; an approval sent later does not", () => {
  const root = call(POOL, "swap", [], [pay(XLM, POOL, 1)]);
  const own = say(root).lines.at(-1);
  assert.match(own, /normally fails, because it lists the code it may run/);
  const later = say(root, { until: 500 });
  assert.match(later.lines.at(-1), /until ledger 500, and it still works if the code or a setting/);
  assert.deepEqual([say(root).guard, later.guard], [false, true]);
  const fixed = say(root, { list: contracts([]), until: 500 });
  assert.deepEqual([fixed.lines.at(-1), fixed.guard], ["That code cannot be replaced.", false]);
  assert.match(say(root, { list: contracts(undefined, { known: { one_key: true, wasm: "aa" } }) }).lines.at(-1), /^One key can replace/);
  // confirmed on other code than it runs now: no longer said
  assert.match(say(root, { list: contracts(undefined, { known: { one_key: true, wasm: "bb" } }) }).lines.at(-1), /^That code can be replaced/);
});

test("code that was not read is never called safe", () => {
  const list = [sac(XLM), { id: POOL, error: "busy" }];
  assert.match(say(call(POOL, "swap", [], [pay(XLM, POOL, 1)]), { list }).lines.at(-1), /could not be read/);
});

test("what comes back is a promise of the contract, not of the signature", () => {
  const root = call(POOL, "swap", [], [pay(XLM, POOL, 1)]);
  const line = (back) => say(root, { back }).lines.find((l) => /back/.test(l));
  assert.match(line({ name: "min_out", amount: 10850164n, token: USDC }), /at least 1\.0850164 USDC back\. Your signature does not promise it/);
  assert.match(line({ name: "out_min", amount: 2001992500n, token: null }), /at least 2,001,992,500 \(out_min\) back/);
  for (const none of [null, { name: "min_out", amount: 0n, token: USDC }]) assert.match(line(none), /^What comes back is not in your signature/);
});

test("an allowance is money that can leave later", () => {
  const approve = (n) => call(XLM, "approve", [addr(ME), addr(POOL), int(n), int(900)]);
  const e = say(approve(20000000));
  assert.match(e.title, /Nothing leaves your account now, but this lets someone take money later/);
  assert.match(e.lines[0], /can take up to 2 XLM later, until ledger 900/);
  assert.match(say(approve(2n ** 127n - 1n)).lines[0], /up to any amount of XLM later/);
});

test("a plain payment has no contract to promise anything back", () => {
  const e = say(pay(XLM, SHOP, 70000000));
  assert.equal(e.title, "At most 7 XLM can leave your account.");
  assert.deepEqual(e.lines, ["The Stellar network enforces this limit, whatever the contracts do.", `It goes to ${SHOP.slice(0, 5)}…${SHOP.slice(-4)}.`]);
  assert.match(say(call(XLM, "burn", [addr(ME), int(70000000)])).lines[1], /destroyed/);
});

test("a token with its own code is not called a limit of the network", () => {
  const T = "CTOKEN".padEnd(56, "A");
  const list = [...contracts(), { id: T, code: { hash: "cc", replaceVia: ["update_current_contract_wasm"] } }];
  const e = say(call(POOL, "swap", [], [pay(T, POOL, 5)]), { list });
  assert.match(e.lines[0], /^A token's own code enforces this limit, and the code of CTOKE…AAAA can be replaced\.$/);
  assert.match(e.title, /5 of the smallest units of/);
});

test("without a payment in it, no limit is claimed", () => {
  const e = say(call(POOL, "withdraw", [addr(ME)]));
  assert.equal(e.title, "This signature sets no limit.");
  assert.match(e.lines[0], /approves withdraw on .* whatever that contract already holds for you/);
});

test("when several people sign, each limit names its owner", () => {
  const e = say(pay(XLM, POOL, 10000000, SHOP), { owner: SHOP, yours: false });
  assert.equal(e.title, `At most 1 XLM can leave ${SHOP.slice(0, 5)}…${SHOP.slice(-4)}.`);
});

test("a transaction that was not prepared, or approves nothing, is said to be so", async () => {
  const c = { contract: POOL, function: "swap", args: [] };
  const [a] = await worstCase({ tx: { call: c, auth: [], prepared: false }, contracts: [] });
  assert.match(a.title, /not known yet/);
  const [b] = await worstCase({ tx: { call: c, auth: [], prepared: true }, contracts: [] });
  assert.match(b.title, /approves no payment/);
  assert.equal(await worstCase({ tx: { call: null, auth: [] }, contracts: [] }), null);
});
