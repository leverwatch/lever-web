// What a call would do under scheduled code, offline: the network is a stub that plays the batch.
// Run: node --test scripts/next.test.mjs
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnvelope } from "../assets/guard.js";
import { b64, u32, encodeStrkey, decodeStrkey } from "../assets/quick.js";
import { causeOf, val, batchEnvelope, finishing, movements, compare, nextVersion, withoutMinimum, BATCH } from "../assets/next.js";

const id = (n, v = 2 << 3) => encodeStrkey(new Uint8Array(32).fill(n), v);
const [ME, ADMIN, EMERGENCY] = [1, 2, 3].map((n) => id(n, 6 << 3));
const [POOL, XLM, AQUA] = [4, 5, 6].map((n) => id(n));
const NEW = "ab".repeat(32);
const NOW = 1_800_000_000;
const fn = (name, ...args) => ({ name, args });
const FNS = [fn("commit_upgrade", "admin", "new_wasm_hash"), fn("apply_upgrade", "admin"), fn("revert_upgrade", "admin"), fn("set_emergency_mode", "emergency_admin", "value")];
const roles = [{ path: "Admin", address: ADMIN }, { path: "EmergencyAdmin", address: EMERGENCY }, { path: "FutureAdmin", address: ME, pending: true }];
const pool = (more = {}) => ({ id: POOL, now: NOW, code: { hash: "aa".repeat(32), replaceVia: ["x"] }, roles, pending: { ready_at: NOW - 60, code: NEW }, ...more });
const names = (out) => out.calls.map((c) => c.function);

const i128 = (n) => [...u32(10), ...[...new Uint8Array(new BigInt64Array([n < 0n ? -1n : 0n, n]).buffer)].map((_, i, a) => a[(i < 8 ? 0 : 8) + 7 - (i % 8)])];
const moneyEvent = (kind, token, who, n, type = 1) => b64([...u32(1), ...u32(0), ...u32(1), ...decodeStrkey(token, 2 << 3), ...u32(type), ...u32(0), ...u32(who.length + 1), ...val.symbol(kind), ...who.flatMap(val.address), ...i128(n)]);
const swap = (n) => [moneyEvent("transfer", XLM, [ME, POOL], 10_000_000n), moneyEvent("transfer", AQUA, [POOL, ME], n)];

test("a batch envelope reads back as the calls put into it, arguments untouched", () => {
  const tx = parseEnvelope(JSON.parse(readFileSync(new URL("./guard.fixtures.json", import.meta.url)))[0].xdr);
  const back = parseEnvelope(batchEnvelope(ME, [{ contract: POOL, function: "apply_upgrade", args: [val.address(ADMIN)] }, tx.call]));
  assert.deepEqual([back.source, back.call.contract, back.call.function], [ME, BATCH, "batch"]);
  const [users, calls, result] = back.call.args;
  assert.deepEqual([users.v, result.v], [[], true]);
  const [first, second] = calls.v.map((c) => c.v);
  assert.deepEqual([first[0].v.id, first[1].v, first[2].v[0].v.id], [POOL, "apply_upgrade", ADMIN]);
  assert.deepEqual([second[0].v.id, second[1].v, second[2].v], [tx.call.contract, tx.call.function, tx.call.args]);
});

test("waiting code is put in place by the finishing call, with the admin the contract stores", () => {
  const out = finishing(pool(), FNS);
  assert.deepEqual(names(out), ["apply_upgrade"]);
  assert.deepEqual(out.calls[0].args, [val.address(ADMIN)]);
  const other = finishing(pool({ roles: [] }), [fn("upgrade", "new_wasm_hash")]);
  assert.deepEqual(other.calls[0].args, [val.bytes(NEW)]);
});

test("code that still has to wait is tried only through an emergency switch, turned off again", () => {
  const early = pool({ pending: { ready_at: NOW + 60, code: NEW } });
  const out = finishing(early, FNS);
  assert.deepEqual(names(out), ["set_emergency_mode", "apply_upgrade", "set_emergency_mode"]);
  assert.deepEqual(out.calls[0].args, [val.address(EMERGENCY), val.bool(true)]);
  assert.deepEqual(out.calls[2].args[1], val.bool(false));
  assert.equal(finishing(early, FNS.slice(0, 3)).why, "its wait is not over");
});

test("a finishing call Lever does not know, or cannot fill in, is left out and said so", () => {
  const unknown = "Lever does not know the call that puts it in place";
  assert.equal(finishing(pool(), [fn("commit_upgrade", "admin")]).why, unknown);
  assert.equal(finishing(pool({ roles: [] }), FNS).why, unknown);
  assert.equal(finishing(pool(), [fn("apply_upgrade", "admin", "salt")]).why, unknown);
});

test("only the owner's own money is counted, and only from contract events", () => {
  const events = [...swap(500n), moneyEvent("transfer", AQUA, [POOL, ADMIN], 9n), moneyEvent("transfer", AQUA, [POOL, ME], 7n, 2), moneyEvent("mint", AQUA, [ME], 3n), moneyEvent("burn", AQUA, [ME], 1n)];
  assert.deepEqual([...movements(events, ME)].sort(), [[AQUA, 502n], [XLM, -10_000_000n]].sort());
  // money that comes straight back is not a movement
  assert.equal(movements([moneyEvent("transfer", XLM, [ME, POOL], 5n), moneyEvent("transfer", XLM, [POOL, ME], 5n)], ME).size, 0);
});

test("the difference is worded from both runs", () => {
  const sum = (t, n) => `${n} ${t === XLM ? "XLM" : "AQUA"}`;
  const ran = (aqua, xlm = 1n, answer = "1") => ({ answer, moved: new Map([[XLM, -xlm], [AQUA, aqua]]) });
  assert.deepEqual([compare(ran(5n), ran(5n), sum).same, compare(ran(5n), ran(5n), sum).title], [true, "With the new code, you would get the same."]);
  const less = compare(ran(5n), ran(4n), sum);
  assert.deepEqual([less.same, less.title], [false, "With the new code, you would get 4 AQUA instead of 5 AQUA."]);
  assert.equal(compare(ran(5n), ran(5n, 2n), sum).title, "With the new code, you would pay 2 XLM instead of 1 XLM.");
  assert.equal(compare(ran(5n), { answer: "1", moved: new Map([[XLM, -1n]]) }, sum).title, "With the new code, you would get nothing instead of 5 AQUA.");
  assert.equal(compare(ran(5n), { error: "HostError" }, sum).title, "With the new code, this call would fail.");
  const quote = (answer) => ({ answer, moved: new Map() });
  assert.equal(compare(quote("1"), quote("1"), sum).same, true);
  assert.equal(compare(quote("1"), quote("2"), sum).title, "With the new code, this call gives a different answer.");
});

// ---------- the whole check against a stub network ----------

// a Wasm module that only declares functions, as the network would return it
function declares(fns) {
  const str = (s) => { const b = [...new TextEncoder().encode(s)]; return [...u32(b.length), ...b, ...Array((4 - (b.length % 4)) % 4).fill(0)]; };
  const spec = fns.flatMap((f) => [...u32(0), ...str(""), ...str(f.name), ...u32(f.args.length), ...f.args.flatMap((a) => [...str(""), ...str(a), ...u32(19)]), ...u32(0)]);
  const leb = (n) => (n < 128 ? [n] : [(n & 127) | 128, ...leb(n >> 7)]);
  const name = [...new TextEncoder().encode("contractspecv0")];
  const body = [name.length, ...name, ...spec];
  const wasm = [0, 97, 115, 109, 1, 0, 0, 0, 0, ...leb(body.length), ...body];
  return b64([...u32(7), ...u32(0), ...Array(32).fill(0), ...u32(wasm.length), ...wasm, ...Array((4 - (wasm.length % 4)) % 4).fill(0)]);
}

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// `play(names)` answers a batch: { error } or { events }. Returns the batches asked for.
function network(play, fns = FNS) {
  const asked = [];
  globalThis.fetch = async (_, init) => {
    const { method, params } = JSON.parse(init.body);
    let result;
    if (method === "getLedgerEntries") result = { entries: [{ xdr: declares(fns) }] };
    else {
      assert.equal(params.authMode, "record_allow_nonroot");
      const calls = parseEnvelope(params.transaction).call.args[1].v.map((c) => c.v[1].v);
      asked.push(calls);
      const { error, events = [] } = play(calls);
      result = error ? { error, events, latestLedger: 9 } : { results: [{ xdr: b64(val.list(calls.map(() => val.bool(true)))) }], events, latestLedger: 9 };
    }
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  return asked;
}
const token = (tokenId, asset) => ({ id: tokenId, sac: true, asset });
const checked = (...contracts) => ({ tx: { source: ME, auth: [], call: { contract: POOL, function: "swap", args: [], xdr: Uint8Array.from(u32(0)) } }, contracts: [...contracts, token(XLM, "XLM"), token(AQUA, "AQUA")] });
const opts = { rpcUrl: ["https://stub.invalid"] };

test("new code that pays less is caught, after both runs of the same call", async () => {
  const asked = network((calls) => ({ events: !calls.includes("swap") ? [] : swap(calls.includes("apply_upgrade") ? 40_000_000n : 50_000_000n) }));
  const r = await nextVersion(checked(pool()), opts);
  assert.deepEqual([r.same, r.title, r.tried], [false, "With the new code, you would get 4 AQUA instead of 5 AQUA.", [POOL]]);
  assert.deepEqual(asked, [["swap"], ["apply_upgrade"], ["apply_upgrade", "swap"]]);
});

test("no waiting code means no answer and no requests", async () => {
  const asked = network(() => ({}));
  assert.equal(await nextVersion(checked(pool({ pending: null })), opts), null);
  assert.equal(asked.length, 0);
});

test("a call that already fails, or code that cannot be put in place, is never called the same", async () => {
  network(() => ({ error: "HostError: too little\nmore" }));
  const failing = await nextVersion(checked(pool()), opts);
  assert.deepEqual([failing.same, failing.lines[0]], [null, "This call already fails today, before any upgrade: HostError: too little."]);
  network((calls) => (calls.includes("apply_upgrade") ? { error: "refused" } : { events: swap(5n) }));
  const refused = await nextVersion(checked(pool()), opts);
  assert.deepEqual([refused.same, refused.title, refused.tried.length], [null, "The new code could not be tried.", 0]);
});

test("one contract whose code cannot be tried is named, and the other is still tried", async () => {
  network((calls) => ({ events: calls.includes("swap") ? swap(50_000_000n) : [] }));
  const other = { ...pool({ id: id(8), roles: [] }), known: { name: "Router" } };
  const r = await nextVersion(checked(pool(), other), opts);
  assert.deepEqual([r.same, r.tried, r.left.length], [true, [POOL], 1]);
  assert.match(r.lines.at(-1), /^Not tried: Router \(/);
});

// a swap that asks for at least `least` back, by an argument the contract names min_out
const SWAPS = [...FNS, fn("swap", "amount_in", "min_out")];
const minimum = (least) => {
  const r = checked(pool());
  r.tx.call.args = [{ t: "int", v: "10000000" }, { t: "int", v: String(least) }];
  r.tx.call.xdr = Uint8Array.from([...u32(2), ...i128(10_000_000n), ...i128(least)]);
  return r;
};

test("only the minimum is lowered, and only when its bytes are found once", () => {
  const { call } = minimum(45_000_000n).tx;
  const out = withoutMinimum(call, ["amount_in", "min_out"]);
  assert.deepEqual([...out.call.xdr], [...u32(2), ...i128(10_000_000n), ...i128(1n)]);
  assert.equal(out.back.amount, 45_000_000n);
  assert.deepEqual([...call.xdr.slice(-1)], [...i128(45_000_000n).slice(-1)]); // the original is untouched
  assert.equal(withoutMinimum(call, ["amount_in", "least"]), null);
  assert.equal(withoutMinimum(minimum(10_000_000n).tx.call, ["amount_in", "min_out"]), null); // the amount paid has the same bytes
  assert.equal(withoutMinimum(minimum(1n).tx.call, ["amount_in", "min_out"]), null);
});

test("a swap whose price moved is compared without its minimum, and says so", async () => {
  let swaps = 0;
  const asked = network((calls) => (calls.includes("swap") && ++swaps === 1 ? { error: "HostError: too little" } : { events: calls.includes("swap") ? swap(calls.length > 1 ? 40_000_000n : 42_000_000n) : [] }), SWAPS);
  const r = await nextVersion(minimum(45_000_000n), opts);
  assert.equal(r.title, "With the new code, you would get 4 AQUA instead of 4.2 AQUA.");
  assert.ok(r.lines.some((x) => /^As written, this call fails today: it asks for at least 45,000,000 back/.test(x)));
  assert.deepEqual(asked.slice(0, 2), [["swap"], ["swap"]]);
});

test("a call that fails for another reason still says so", async () => {
  network(() => ({ error: "HostError: paused" }), SWAPS);
  const r = await nextVersion(minimum(45_000_000n), opts);
  assert.deepEqual([r.same, r.lines], [null, ["This call already fails today, before any upgrade: HostError: paused."]]);
});

// a failed simulation's own error event, as the network writes it
const refusal = (contract, words) => {
  const bytes = (t) => { const b = new TextEncoder().encode(t); return [...u32(b.length), ...b, ...Array((4 - (b.length % 4)) % 4).fill(0)]; };
  return Buffer.from([...u32(0), ...u32(0), ...u32(1), ...decodeStrkey(contract, 2 << 3), ...u32(2), ...u32(0), ...u32(1), ...u32(15), ...bytes("error"), ...u32(16), ...u32(1), ...u32(1), ...u32(14), ...bytes(words)]).toString("base64");
};

test("a call that fails today is explained in words", async () => {
  const token = { id: id(9), sac: true, asset: "USDC", verdict: {}, roles: [] };
  for (const [words, said] of [["resulting balance is not within the allowed range", /does not hold enough USDC/], ["trustline entry is missing for account", /no trustline for USDC any more/]]) {
    network(() => ({ error: "HostError: Error(Contract, #10)", events: [refusal(token.id, words)] }));
    const r = await nextVersion(checked(pool(), token), opts);
    assert.equal(r.same, null);
    assert.match(r.lines[0], said);
    assert.doesNotMatch(r.lines[0], /HostError/);
  }
  assert.equal(causeOf(["AAAA"]), null);
});
