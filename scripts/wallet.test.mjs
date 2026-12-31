// The wallet check, offline: real transaction envelopes, and a stub network that serves contract
// entries built here. Run: node --test scripts/wallet.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { b64, u32, encodeStrkey, decodeStrkey, instanceKey, codeKey } from "../assets/quick.js";
import { parseEnvelope } from "../assets/guard.js";
import { val } from "../assets/next.js";
import { contractsUsed, checkWallet, readContracts, walletSummary, walletParts, signersOf, noted, changes, visit, remembered, forget, isAccount, MAX_CONTRACTS } from "../assets/wallet.js";

const real = JSON.parse(readFileSync(new URL("./guard.fixtures.json", import.meta.url)));
const swap = real.find((t) => t.hash.startsWith("8d42e849")).xdr;
const withdraw = real.find((t) => t.hash.startsWith("920ccb0c")).xdr;
const ME = parseEnvelope(swap).source;
const AGG = "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4";
const id = (n, v = 2 << 3) => encodeStrkey(new Uint8Array(32).fill(n), v);
const [KEY, OTHER] = [201, 202].map((n) => id(n, 6 << 3));
const at = (day) => `2026-12-${day}T10:00:00Z`;
const tx = (xdr, day = 28) => ({ envelope_xdr: xdr, created_at: at(day) });

const globalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = globalFetch; });

const hashOf = (n) => new Uint8Array(32).fill(n);
const hex = (n) => n.toString(16).padStart(2, "0").repeat(32);
const instance = (c, { wasm, sac, storage = [] }) => b64([...u32(6), ...u32(0), ...u32(1), ...decodeStrkey(c, 2 << 3), ...u32(20), ...u32(1), ...u32(19), ...(sac ? u32(1) : [...u32(0), ...hashOf(wasm)]), ...u32(1), ...u32(storage.length), ...storage.flatMap(([k, v]) => [...val.symbol(k), ...v])]);
const u64 = (n) => [...u32(5), ...u32(Math.floor(n / 2 ** 32)), ...u32(n % 2 ** 32)];
const bytes32 = (n) => [...u32(13), ...u32(32), ...hashOf(n)];
// the smallest Wasm that can (or cannot) replace its own code: one import, one empty type
const name = (s) => [s.length, ...new TextEncoder().encode(s)];
const wasm = (field) => { const imp = [1, ...name("l"), ...name(field), 0, 0]; return [0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, imp.length, ...imp]; };
const code = (n, field) => { const w = wasm(field); return b64([...u32(7), ...u32(0), ...hashOf(n), ...u32(w.length), ...w, ...Array((4 - (w.length % 4)) % 4).fill(0)]); };

// A network of contracts and codes; it also counts what it was asked for.
function network({ contracts = {}, codes = {}, transactions = [], horizon = 200 }) {
  const asked = [];
  const ledger = new Map([...Object.entries(contracts).map(([c, x]) => [instanceKey(decodeStrkey(c, 2 << 3)), instance(c, x)]), ...Object.entries(codes).map(([n, f]) => [codeKey(hashOf(Number(n))), code(Number(n), f)])]);
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!init || !init.method) { asked.push(u); return new Response(JSON.stringify({ _embedded: { records: transactions } }), { status: horizon }); }
    const { keys } = JSON.parse(init.body).params;
    asked.push(keys);
    return new Response(JSON.stringify({ result: { latestLedger: 7, entries: keys.filter((k) => ledger.has(k)).map((key) => ({ key, xdr: ledger.get(key) })) } }));
  };
  return asked;
}

test("a swap lists every contract it ran, not only the one that was called", () => {
  const r = contractsUsed([tx(swap, 28), tx(swap, 20), { envelope_xdr: "AAAA", created_at: at(19) }], ME);
  assert.deepEqual([r.contracts.length, r.calls, r.unread], [17, 2, 1]);
  const agg = r.contracts.find((c) => c.id === AGG);
  assert.deepEqual(agg, { id: AGG, last: at(28), times: 2, called: true });
  assert.equal(r.contracts.filter((c) => c.called).length, 1);
});

test("someone else's transaction that only touches the account is not counted", () => {
  assert.equal(contractsUsed([tx(withdraw)], ME).calls, 0);
  assert.equal(contractsUsed([tx(withdraw)], parseEnvelope(withdraw).source).calls, 1);
});

test("contracts are read live, and only code never seen before is downloaded", async () => {
  const [A, B, C, D, GONE] = [1, 2, 3, 4, 5].map((n) => id(n));
  const asked = network({ contracts: { [A]: { wasm: 11 }, [B]: { wasm: 12, storage: [["Admin", val.address(KEY)]] }, [C]: { wasm: 13 }, [D]: { sac: true } }, codes: { 12: "6", 13: "0" } });
  const r = await readContracts([A, B, C, D, GONE], { rpcUrl: ["https://rpc.test"], codes: new Map([[hex(11), []]]), known: (c) => (c === B ? { one_key: true, signers: "x", wasm: hex(12) } : null), now: 1_800_000_000 });
  assert.deepEqual(r.contracts.map((c) => c.verdict.level), ["fixed", "danger", "fixed", "asset", "unknown"]);
  assert.deepEqual(r.contracts[1].roles, [{ path: "Admin", address: KEY, kind: "account" }]);
  assert.match(r.contracts[4].verdict.text, /archived or no longer exists/);
  assert.equal(r.ledger, 7);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[1], [12, 13].map((n) => codeKey(hashOf(n))));
});

test("code that could not be downloaded is said to be unread, never fixed", async () => {
  network({ contracts: { [id(1)]: { wasm: 14 } } });
  const { contracts: [c] } = await readContracts([id(1)], { rpcUrl: ["https://rpc.test"] });
  assert.deepEqual([c.code, c.verdict.level], [null, "unknown"]);
});

test("an upgrade already waiting is found and comes first", async () => {
  const contracts = Object.fromEntries(parseEnvelope(swap).contracts.map((c) => [c, { wasm: 12 }]));
  const waiting = Object.keys(contracts).find((c) => c !== AGG);
  contracts[waiting] = { wasm: 12, storage: [["UpgradeDeadline", u64(1_700_000_000)], ["FutureWASM", bytes32(99)]] };
  network({ contracts, codes: { 12: "6" }, transactions: [tx(swap)] });
  const r = await checkWallet(ME, { rpcUrl: ["https://rpc.test"], known: (c) => (c === AGG ? { one_key: true, signers: "x" } : null) });
  assert.deepEqual(r.contracts.slice(0, 2).map((c) => c.id), [waiting, AGG]);
  assert.equal(walletSummary(r), "This account's latest transactions ran 17 contracts. 1 has new code waiting. 1 can have its code replaced at once by a single key. 15 more can have their code replaced.");
});

test("contracts from an earlier visit are read again, up to the limit", async () => {
  const old = Array.from({ length: MAX_CONTRACTS }, (_, i) => id(i + 1));
  network({ contracts: Object.fromEntries(old.map((c) => [c, { sac: true }])), transactions: [tx(swap)] });
  const r = await checkWallet(ME, { rpcUrl: ["https://rpc.test"], also: [...old, AGG] });
  assert.deepEqual([r.contracts.length, r.more], [MAX_CONTRACTS, 17]);
  assert.equal(r.contracts.find((c) => c.id === old[0]).times, 0);
});

test("wrong and unknown addresses are refused in plain words", async () => {
  assert.ok(isAccount(ME) && !isAccount(AGG) && !isAccount("GABC") && !isAccount(""));
  await assert.rejects(() => checkWallet(AGG), /starting with G/);
  network({ horizon: 404 });
  await assert.rejects(() => checkWallet(ME), /No account with this address/);
  network({ transactions: [] });
  assert.equal(walletSummary(await checkWallet(ME)), "None of this account's last 0 transactions ran a contract.");
});

test("the summary says how many waits can be skipped, and never calls an unread contract safe", () => {
  const c = (level, more = {}) => ({ verdict: { level }, ...more });
  const s = (contracts) => walletSummary({ contracts, more: 0, transactions: 9 });
  assert.match(s([c("warn", { known: { skippable: true } }), c("warn", { known: { skippable: false } })]), /2 can have their code replaced\. 1 of those normally waits first, but the wait can be skipped\.$/);
  assert.match(s([c("fixed"), c("asset")]), /None of them can have its code replaced\.$/);
  assert.match(s([c("fixed"), c("unknown")]), /ran 2 contracts\. 1 could not be read\.$/);
  // only what can change is set apart, so a calm answer never looks like a warning
  const change = (contracts) => walletParts({ contracts, more: 0, transactions: 9 }).change;
  assert.deepEqual([[c("warn"), c("unknown")], [c("fixed")], [c("unknown")], []].map(change), ["1 can have its code replaced.", "", "", ""]);
});

const needs = (address, keys = "1 of 1") => ({ upgrade: [{ needs: [{ address, keys }] }] });

test("a signer that was not read is never compared", () => {
  assert.equal(signersOf(needs(KEY)), `${KEY} 1 of 1`);
  for (const e of [null, {}, needs(KEY, "not read"), { ...needs(KEY), error: "http 429" }]) assert.equal(signersOf(e), "");
  assert.deepEqual(noted({ wasm: "aa", pending: { ready_at: 5 }, ...needs(KEY) }), { hash: "aa", ready: 5, signers: `${KEY} 1 of 1` });
});

test("each kind of change has its own sentence, and a missing reading says nothing", () => {
  const n = (hash, ready = 0, signers = "") => ({ hash, ready, signers });
  assert.deepEqual(changes(n("aa"), n("aa")), []);
  assert.deepEqual(changes(n("aa".repeat(32)), n("bb".repeat(32))), ["Its code was replaced: aaaaaaaa… is now bbbbbbbb…"]);
  assert.deepEqual(changes(n("aa"), n("aa", 1_800_000_000)), ["New code was scheduled, ready from 2027-01-15 08:00 UTC"]);
  assert.deepEqual(changes(n("aa", 1_800_000_000), n("aa")), ["The scheduled upgrade was called off or cleared: the same code still runs"]);
  assert.match(changes(n("aa", 5), n("bb"))[0], /replaced/);
  assert.equal(changes(n("aa", 5), n("bb")).length, 1);
  assert.match(changes(n("aa", 0, `${KEY} 1 of 1`), n("aa", 0, `${OTHER} 2 of 3`))[0], /^Who must sign an upgrade changed: G.{4}….{4} \(1 of 1\) is now G.{4}….{4} \(2 of 3\)$/);
  for (const [a, b] of [[n(""), n("bb")], [n("aa"), n("")], [n("aa", 5), n("")], [n("aa", 0, "x"), n("aa")]]) assert.deepEqual(changes(a, b), []);
});

const memory = (start) => { const m = new Map(start ? [["lever.wallets", start]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const reading = (hash, more = {}) => ({ account: ME, contracts: [{ id: AGG, hash, ...more }] });

test("a first visit is compared with the published reading, later ones with the last visit", () => {
  const s = memory();
  const published = { at: at(26), notes: new Map([[AGG, { hash: "aa", ready: 0, signers: "" }]]) };
  const first = visit(s, reading("bb"), { published, now: at(27) });
  assert.deepEqual([first.own, first.since, first.compared, first.found.length, first.saved], [false, at(26), 1, 1, true]);
  assert.deepEqual([first.found[0].from, first.found[0].to], [at(26), at(27)]);
  const second = visit(s, reading("bb"), { published, now: at(28) });
  assert.deepEqual([second.own, second.since, second.found.length, second.log.length], [true, at(27), 0, 1]);
  const third = visit(s, reading("cc"), { published, now: at(29) });
  assert.deepEqual([third.found[0].from, third.found[0].to, third.log.length], [at(28), at(29), 2]);
});

test("a contract that could not be read keeps its older note, and so does an unread signer", () => {
  const s = memory();
  visit(s, reading("aa"), { entry: () => needs(KEY), now: at(27) });
  assert.equal(visit(s, reading("", { error: "busy" }), { now: at(28) }).compared, 0);
  assert.deepEqual(visit(s, reading("aa"), { entry: () => null, now: at(28) }).found, []);
  assert.match(visit(s, reading("aa"), { entry: () => needs(OTHER), now: at(29) }).found[0].text, /Who must sign/);
});

test("only the five latest addresses are kept, and one can be forgotten", () => {
  const s = memory();
  const people = [1, 2, 3, 4, 5, 6].map((n) => id(n, 6 << 3));
  people.forEach((account, i) => visit(s, { ...reading("aa"), account }, { now: at(20 + i) }));
  assert.deepEqual(Object.keys(remembered(s)).sort(), people.slice(1).sort());
  forget(s, people[5]);
  assert.equal(remembered(s)[people[5]], undefined);
});

test("broken or blocked storage never stops the check", () => {
  for (const bad of ["{", "[]", "null", "7"]) assert.deepEqual(remembered(memory(bad)), {});
  const blocked = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  assert.equal(visit(blocked, reading("aa")).saved, false);
});
