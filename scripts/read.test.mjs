// The page wording against small reports shaped like Lever's, one case per finding of the
// 22 Dec 2026 review. Run: node --test scripts/read.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCallAlone, callerText, runVerdict, runsSummary, docsHeading, headlineFinding, finalKeys,
  statsOf, freezeLabel, networkFreeze, primaryRole, pauseVerdict, declarationState, controlVerdict, trackRecord,
} from "../assets/read.js";

const ADMIN = "GAV5FBMKD2ZF4X2MGWDNQYUP7KFL7MRM6HZBY7HKQLB4BRHSCCX5J6VS";
const OPERATOR = "GCXYKA3BM574WC6TWESEDUGUJTNQ5SVCFMHWLQ634H5FTE7FYPV3JH3X";
const keys = (needed, of) => ({ kind: "keys", needed, of, threshold: needed, rewire_needed: needed, other_signers: [] });
const sim = (needs, extra = {}) => ({ succeeded: true, needs_auth_from: needs, error: null, ledger: 7, callers: [], outsider_succeeded: null, ...extra });

const aquarius = {
  contract: "CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK",
  code: { kind: "wasm", can_replace_own_code: true },
  roles: [
    { path: "Admin", address: ADMIN, held_by: keys(1, 1), pending: false },
    { path: "Operator", address: OPERATOR, held_by: keys(1, 1), pending: false },
    { path: "FutureAdmin", address: OPERATOR, held_by: keys(1, 1), pending: true },
  ],
  admin_functions: [
    { name: "config_global_rewards", category: "set_parameters", simulation: sim([`${ADMIN} (Admin)`], { callers: [`${ADMIN} (Admin)`, `${OPERATOR} (Operator)`], outsider_succeeded: false }) },
    { name: "set_pool_hash", category: "set_deploy_code", simulation: sim([`${ADMIN} (Admin)`], { callers: [`${ADMIN} (Admin)`], outsider_succeeded: false }) },
    { name: "add_liquidity", category: "set_parameters", simulation: sim([`${ADMIN} (Admin)`], { callers: [`${ADMIN} (Admin)`], outsider_succeeded: true }) },
    { name: "update_status", category: "pause", simulation: sim([]) },
  ],
};

test("a function several roles can call is never listed as one role's alone (C1)", () => {
  assert.deepEqual(canCallAlone(aquarius), ["set_pool_hash"]);
  assert.match(callerText(aquarius.admin_functions[0]), /^Any one of GAV5F…J6VS \(Admin\), GCXYK…JH3X \(Operator\)$/);
  assert.equal(callerText(aquarius.admin_functions[2]), "Anyone who signs as the caller");
  assert.equal(callerText(aquarius.admin_functions[3]), "Anyone");
});

test("pending roles hold no power", () => {
  assert.equal(primaryRole({ roles: [aquarius.roles[2], aquarius.roles[1]] }).path, "Operator");
});

test("calls nobody had to sign are not counted as confirmed admin calls (L3)", () => {
  assert.equal(statsOf([aquarius]).signedCalls, 2);
});

test("a run that compared nothing is a baseline and unreadable contracts are not changes (H2)", () => {
  const firstRun = { contracts: 12, read: 12, compared: 0, first_run: true, changes: 0, unreadable: 0, new_alerts: 0 };
  const first = runVerdict(firstRun);
  assert.equal(first.badge.text, "Baseline");
  assert.match(first.headline, /previous day/);
  const unreadRun = { contracts: 12, read: 0, compared: 0, first_run: false, changes: 0, unreadable: 12, new_alerts: 12 };
  const notFirst = runVerdict(unreadRun);
  // read nothing at all: not a baseline, nothing was taken (round 2, L1)
  assert.equal(notFirst.badge.text, "Not read");
  assert.doesNotMatch(notFirst.headline, /previous day|change/);
  const partial = runVerdict({ contracts: 12, read: 11, compared: 11, first_run: false, changes: 0, unreadable: 1, new_alerts: 1 });
  assert.equal(partial.badge.text, "Partial");
  const full = runVerdict({ contracts: 12, read: 12, compared: 12, first_run: false, changes: 0, unreadable: 0, new_alerts: 0 });
  assert.equal(full.badge.text, "No change");
  assert.equal(runsSummary([firstRun]), "Baseline only.");
  assert.equal(runsSummary([unreadRun, firstRun]), "The latest run could not read the contracts.");
});

test("the docs heading follows every verdict, not only what is unclaimed (M1)", () => {
  assert.equal(docsHeading([{ verdict: "matches" }, { verdict: "cannot_check" }], []), "Partly checked.");
  assert.equal(docsHeading([{ verdict: "matches" }], []), "The docs and the chain agree.");
  assert.equal(docsHeading([{ verdict: "differs" }], ["x"]), "The docs and the chain differ.");
});

test("the headline needs an upgrade that asked for exactly one role (M7)", () => {
  const two = {
    contract: "CA", code: { kind: "wasm", can_replace_own_code: true },
    roles: [{ path: "Admin", address: ADMIN, held_by: keys(1, 1), pending: false }],
    admin_functions: [{ name: "commit_upgrade", category: "replace_code", simulation: sim([`${ADMIN} (Admin)`, `${OPERATOR}`]) }],
  };
  const one = structuredClone(two);
  one.admin_functions[0].simulation = sim([`${ADMIN} (Admin)`]);
  const contracts = [{ id: "CA" }];
  assert.equal(headlineFinding(contracts, new Map([["CA", two]])), null);
  const f = headlineFinding(contracts, new Map([["CA", one]]));
  assert.equal(f.role.path, "Admin");
  assert.equal(f.k.n, 1);
});

test("only an owner-controlled contract with one owner is reduced to keys (M8)", () => {
  const owner = { path: "Owner", address: "GB", held_by: keys(4, 7) };
  assert.equal(finalKeys({ kind: "contract", contract_kind: "ownable", inner: [owner] }).n, 4);
  assert.equal(finalKeys({ kind: "contract", contract_kind: "custom_account", inner: [owner] }), null);
  assert.equal(finalKeys({ kind: "contract", contract_kind: "ownable", inner: [{ ...owner, path: "role=pauser" }, owner] }), null);
  assert.equal(controlVerdict({ path: "Admin", held_by: { kind: "missing_account" } }), "No account");
});

test("an empty balance is not a freezable holding and an unread asset is a gap (L4, H4)", () => {
  const usdc = { asset: "USDC:GA", can_freeze_balance: true, balance: { amount: "0" } };
  assert.equal(freezeLabel({ asset_powers: [usdc] }).text, "None");
  assert.equal(freezeLabel({ asset_powers: [{ ...usdc, balance: { amount: "5" } }] }).text, "USDC");
  assert.equal(freezeLabel({ asset_powers: [{ path: "Token", asset: "not read", unresolved: "rpc down" }] }).text, "Not read");
  assert.equal(networkFreeze({ network_freeze: { read: false, error: "rpc down", touching_this: [] } }).main, "Not read");
});

test("switches show when there is no paused flag (M4)", () => {
  const v = pauseVerdict({ switches: [{ path: "EmergencyMode", value: "false" }, { path: "UpgradeDeadline", value: "0" }] });
  assert.equal(v.main, "Emergency off");
  assert.match(v.text, /EmergencyMode = false/);
});

test("a failed declaration lookup reads as not checked (H3)", () => {
  assert.equal(declarationState({ declarations: {}, declarations_unread: { CA: "rpc down" } }, "CA").state, "unread");
  assert.equal(declarationState({ declarations: { CA: [] } }, "CA").state, "none");
});

test("only anchors with a real transaction count toward the track record", () => {
  const tx = "a".repeat(64);
  const t = trackRecord([{ version: "1", tx }, { version: "2", tx: null }, { version: "3", tx: "nope" }], [{ compared: 0 }, { compared: 12 }]);
  assert.equal(t.anchored, 1);
  assert.equal(t.runs, 2);
  assert.equal(t.compared, 1);
  assert.equal(t.latest.version, "1");
});

test("a run that read nothing, or missed events, is never shown as a clean result (R2-L1)", () => {
  const none = runVerdict({ contracts: 12, read: 0, compared: 0, first_run: false, changes: 0, unreadable: 12 });
  assert.equal(none.badge.text, "Not read");
  assert.doesNotMatch(none.headline, /snapshot taken;/);
  assert.equal(runsSummary([{ read: 0, compared: 0, contracts: 12 }, { read: 12, compared: 12, contracts: 12 }]), "The latest run could not read the contracts.");
  const missed = runVerdict({ contracts: 12, read: 12, compared: 12, first_run: false, changes: 0, events_missed_from: 66000001 });
  assert.equal(missed.badge.text, "Partial");
});
