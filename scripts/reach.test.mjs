// Everything one signer controls, from small made-up data. Run: node --test scripts/reach.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { reachOf, reachSummary, widest, grouped, upgradeSigners, keysOf } from "../assets/reach.js";

const [ONE, TWO, THREE] = ["A", "B", "D"].map((x) => `G${x.repeat(55)}`);
const [R, P, Q, S, M] = ["A", "B", "D", "E", "F"].map((x) => `C${x.repeat(55)}`);
const n = (address, keys = "1 of 1", more = {}) => ({ address, keys, ...more });
const entry = (contract, more) => ({ contract, name: "Pool", domain: "pool.org", upgrade: [], can_cancel: [], ...more });
const slow = { wait_seconds: 259200, upgrade: [{ function: "commit_upgrade", at_once: false, needs: [n(ONE, "2 of 3")] }], wait_skip: { outcome: "skipped", needs: [n(TWO), n(ONE, "2 of 3")] } };
const data = (contracts, reports = [], index = []) => ({ census: { contracts }, reports: new Map(reports.map((r) => [r.contract, r])), index: { contracts: index } });
const texts = (x) => x.contracts.flatMap((c) => c.powers.map((p) => p.text));

test("a key that replaces code alone is told apart from one that needs others", () => {
  const d = data([entry(P, { upgrade: [{ function: "upgrade", at_once: true, needs: [n(ONE)] }] }), entry(Q, { upgrade: [{ function: "upgrade", at_once: true, needs: [n(ONE), n(TWO)] }] })]);
  const x = reachOf(d, ONE);
  assert.deepEqual(texts(x), ["Can replace the code at once", "Can replace the code at once, together with GBBBB…BBBB"]);
  assert.deepEqual([x.now, x.projects, x.keys], [1, 1, "1 of 1 key"]);
  assert.equal(reachSummary(x), "This address has a part in changing 2 contracts. It can replace the code of 1 at once, with no other address.");
  assert.equal(reachOf(d, TWO).now, 0);
});

test("a wait, skipping it and calling it off are each named", () => {
  const d = data([entry(P, slow), entry(Q, { ...slow, wait_skip: { outcome: "refused", needs: [n(TWO)] }, can_cancel: [n(THREE)] })]);
  assert.deepEqual(texts(reachOf(d, ONE)), ["Can start an upgrade, which normally waits 3 days", "Can skip the wait and replace the code in one transaction, together with GBBBB…BBBB", "Can start an upgrade, which normally waits 3 days"]);
  assert.deepEqual(texts(reachOf(d, TWO)), ["Can skip the wait and replace the code in one transaction, together with GAAAA…AAAA"]);
  assert.equal(reachOf(d, TWO).now, 0);
  assert.deepEqual(texts(reachOf(d, THREE)), ["Can call off the upgrade that is waiting"]);
});

test("a signer behind a multisig or timelock is found, however deep", () => {
  const behind = { roles: [{ address: S, behind: { roles: [{ address: ONE, keys: "1 of 1" }] } }] };
  const d = data([entry(P, { upgrade: [{ function: "upgrade", at_once: true, needs: [n(M, "contract", { behind })] }] })]);
  assert.match(texts(reachOf(d, ONE))[0], /^Stands behind CFFFF…FFFF, which can replace the code at once$/);
  assert.equal(reachOf(d, ONE).now, 0);
  assert.deepEqual([reachOf(d, M).now, reachOf(d, M).keys], [1, ""]);
});

const sim = (needs, more = {}) => ({ succeeded: true, needs_auth_from: needs, ...more });
const report = {
  contract: R, wait_skip: { outcome: "skipped", needs: [`${TWO} (EmergencyAdmin)`, `${ONE} (Admin)`] },
  roles: [{ path: "Admin", address: ONE, held_by: { kind: "keys", needed: 2, of: 3 } }, { path: "FutureAdmin", address: THREE, pending: true }, { path: "Owner", address: M, held_by: { kind: "contract", inner: [{ path: "Owner", address: THREE }] } }],
  admin_functions: [{ name: "commit_upgrade", category: "replace_code", simulation: sim([ONE]) }, { name: "sweep", category: "move_funds", simulation: sim([ONE, TWO]) }, { name: "set_admin", category: "change_control", simulation: { succeeded: false, needs_auth_from: [ONE] } }],
};

test("a full report adds roles and only the calls simulation confirmed", () => {
  const d = data([entry(R, slow)], [report], [{ id: R, protocol: "Pool", name: "router" }]);
  assert.deepEqual(texts(reachOf(d, ONE)), ["Holds Admin", "Can call commit_upgrade", "Must also sign sweep", "Can skip the wait and replace the code in one transaction, together with GBBBB…BBBB", "Can start an upgrade, which normally waits 3 days"]);
  assert.deepEqual(texts(reachOf(d, THREE)), ["Stands behind Owner (CFFFF…FFFF)"]);
  assert.equal(keysOf(data([], [report]), ONE), "2 of 3 keys");
  assert.deepEqual(upgradeSigners(d, R), [ONE, TWO]);
});

test("one project is not counted twice when Lever maps it under another name", () => {
  const sibling = { ...report, contract: S };
  const d = data([entry(R, slow), entry(P, slow)], [report, sibling], [{ id: R, protocol: "Pool", name: "router" }, { id: S, protocol: "Pool", name: "vault" }]);
  const x = reachOf(d, ONE);
  assert.deepEqual([x.contracts.length, x.projects], [3, 1]);
});

test("signers are ranked by contracts, and equal rows read as one", () => {
  const d = data([entry(P, slow), entry(Q, slow), entry(S, { upgrade: [{ function: "upgrade", at_once: true, needs: [n(THREE)] }] })]);
  assert.deepEqual(widest(d).map((x) => [x.address, x.contracts.length]), [[ONE, 2], [TWO, 2], [THREE, 1]]);
  assert.equal(widest(d, 1).length, 1);
  assert.deepEqual(grouped(reachOf(d, ONE).contracts).map((x) => x.count), [2]);
});

test("an address with no power is told so, without calling anything safe", () => {
  assert.equal(reachSummary(reachOf(data([entry(P, slow)]), THREE)), "Lever has seen no power for this address in the contracts it has read.");
  assert.deepEqual(upgradeSigners(data([]), P), []);
});
