// The forecast's words, counts and checks, offline. The recorded transaction is a real one.
// Run: node --test scripts/forecast.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { amount, load, reader, summary, swapOf, withdrawalOf, verdictOf, anchorProblems, resultProblems } from "../assets/forecast.js";

const { anchor, operation } = JSON.parse(readFileSync(new URL("forecast.fixtures.json", import.meta.url)));
const answers = (swap, withdraw = ["500"], version = 2) => ({ swap, back: "3", withdraw, version });
const pool = (contract, more = {}) => ({
  time: 100, contract, name: "Pool", ready_at: 900, running: "aa", waiting: "bb", installs: "bb",
  question: { symbols: ["native", "USDC"], decimals: [7, 7], amounts: ["100000000", "5"], tokens: ["X", "Y"], depositor: null },
  reserves: ["9", "9"], now: answers("10982175"), next: answers("10982175", ["500"], 3), ...more,
});
const empty = (c) => { const { question, now, next, ...f } = pool(c); return { ...f, reserves: ["0", "0"] }; };
const landed = (f, more = {}) => ({ contract: f.contract, name: f.name, code: "bb", time: 1000, ledger: 5, forecast_time: f.time, forecast: f, reserves: f.reserves, real: f.next, old: f.now, verdict: "exact", ...more });
const data = (contracts, results = [], upgrades = []) => ({ anchors: [anchor], latest: { time: 100, ledgers: [1, 2], contracts }, results, upgrades });

test("amounts are exact, however large", () => {
  assert.equal(amount("10982175", 7), "1.0982175");
  assert.equal(amount("1373698708071", 7), "137,369.8708071");
  assert.equal(amount("100000000", 7), "10");
  assert.equal(amount("2311", 8), "0.00002311");
  assert.equal(amount("123456789012345678901234567890", 0), "123,456,789,012,345,678,901,234,567,890");
});

test("a pool's answers are worded in its own tokens", () => {
  const f = pool("C1");
  assert.deepEqual(swapOf(f, f.now), { gives: "10 XLM", gets: "1.0982175 USDC" });
  assert.equal(withdrawalOf(f, ["10000000", "25"]), "1 XLM + 0.0000025 USDC");
  assert.equal(swapOf(f, { ...f.now, swap: null }), null);
  assert.equal(swapOf(empty("C2"), null), null);
});

test("a pool with no money is never counted as paying the same", () => {
  const s = summary(data([pool("C1"), pool("C2", { next: answers("7") }), empty("C3"), pool("C4", { installs: null, next: null })]));
  assert.deepEqual([s.contracts, s.installs, s.pools, s.same, s.changed.length, s.live], [4, 3, 2, 1, 1, 0]);
});

test("a contract that went live is counted once", () => {
  const [a, b] = [pool("C1"), pool("C2")];
  const s = summary(data([a, b], [landed(a), landed(pool("C3"), { verdict: "miss" }), landed(empty("C5"), { verdict: "code_only" })]));
  assert.deepEqual([s.contracts, s.pools, s.live, s.exact, s.codeOnly, s.missed], [4, 3, 3, 1, 1, 1]);
});

test("the verdict is worked out again from the numbers", () => {
  const f = pool("C1");
  assert.equal(verdictOf(landed(f)), "exact");
  assert.equal(verdictOf(landed(f, { real: answers("7", ["500"], 3), old: answers("7") })), "miss", "nothing traded, so the amounts had to match");
  const traded = { reserves: ["8", "9"], real: answers("7", ["500"], 3) };
  assert.equal(verdictOf(landed(f, { ...traded, old: answers("7") })), "moved");
  assert.equal(verdictOf(landed(f, { ...traded, old: answers("8") })), "miss", "the upgrade itself changed the answer");
  assert.equal(verdictOf(landed(f, { ...traded, old: null })), "miss");
  assert.equal(verdictOf(landed(f, { code: "cc" })), "miss", "other code went live");
  assert.equal(verdictOf(landed(f, { ...traded, real: { ...traded.real, withdraw: null }, old: answers("7") })), "miss", "withdrawals stopped");
  assert.equal(verdictOf(landed(empty("C2"), { real: null, old: null })), "code_only");
  assert.equal(verdictOf(landed(f, { forecast: null })), "none");
});

test("a recorded forecast must match its file, its key and its transaction", () => {
  assert.deepEqual(anchorProblems(anchor, anchor.sha256, operation), []);
  assert.deepEqual(anchorProblems(anchor, "00", operation), ["the file does not match its recorded hash"]);
  const other = "ab".repeat(32);
  assert.deepEqual(anchorProblems({ ...anchor, sha256: other }, other, operation), ["its transaction carries another hash"]);
  assert.deepEqual(anchorProblems(anchor, anchor.sha256, { ...operation, source_account: "GABC" }), ["it was not recorded by Lever's forecast key"]);
  assert.equal(anchorProblems(anchor, anchor.sha256, { ...operation, transaction_successful: false }).length, 1);
  assert.equal(anchorProblems(anchor, anchor.sha256, null).length, 1);
  const parameters = operation.parameters.map((p, i) => (i === 3 ? operation.parameters[1] : p));
  assert.deepEqual(anchorProblems(anchor, anchor.sha256, { ...operation, parameters }), ["its subject is not a forecast"]);
});

test("a result needs a forecast recorded before the upgrade's own transaction", () => {
  const f = pool("C1");
  const file = { contracts: [f] };
  const early = { time: "2027-01-01T08:00:00Z" };
  const upgrade = { contract: "C1", tx: "t", time: "2027-01-01T09:00:00Z" };
  assert.deepEqual(resultProblems(landed(f), early, file, upgrade), []);
  assert.deepEqual(resultProblems(landed(f), { time: upgrade.time }, file, upgrade), ["its forecast was not recorded before the upgrade"]);
  assert.deepEqual(resultProblems(landed(f), early, file, undefined), ["its upgrade transaction was not found yet"]);
  assert.deepEqual(resultProblems(landed(f), early, { contracts: [pool("C1", { reserves: ["1", "1"] })] }, upgrade), ["its forecast is not the one in the recorded file"]);
  assert.deepEqual(resultProblems(landed(f, { verdict: "moved" }), early, file, upgrade), ["recorded as moved, but its numbers say exact"]);
});

test("a second address is asked when the first is down, and a missing file is not an error", async () => {
  const asked = [];
  const get = async (url) => { asked.push(url); if (url.startsWith("a/")) throw new Error("down"); return url.endsWith("no.json") ? { ok: false, status: 404 } : { ok: true, json: async () => 1 }; };
  const read = reader(get, ["a/", "b/"]);
  assert.equal(await read("x.json"), 1);
  assert.equal(await read("no.json"), null);
  assert.deepEqual(asked, ["a/x.json", "b/x.json", "a/no.json", "b/no.json"]);
  await assert.rejects(reader(async () => { throw new Error("down"); }, ["a/"])("x.json"), /could not be read/);
});

test("nothing is shown before the first forecast, and a strange file name is ignored", async () => {
  assert.equal(await load(async () => null), null);
  assert.equal(await load(async (p) => (p === "anchors.json" ? [{ file: "../secret.json" }] : 1)), null);
});
