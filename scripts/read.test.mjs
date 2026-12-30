// The page wording against small reports shaped like Lever's, one case per finding of the
// 22 Dec 2026 review. Run: node --test scripts/read.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canCallAlone, callerText, runVerdict, runsSummary, docsHeading, headlineFinding, finalKeys,
  statsOf, freezeLabel, networkFreeze, primaryRole, pauseVerdict, declarationState, controlVerdict, trackRecord,
  activityOf, activityLine, historyOf, installedBy, historySplit, switchAround, installFindings, groupedOf, rolesSummary, waitText, upgradeWait, codeLabel, upgradeSummary, settleChanged, versionsToAsk, censusCode, censusSigners, censusSummary, censusFilter, scheduled, waitingNow, utcMinute, behindText, confirmedUpgrade, oneKeyAtOnce, atOnce, upgradeSigner, waitSkippers, skipTest, matchSplit, knownContract, money, priced, moneyRows, heldElsewhere, pauseLine,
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

const act = (over = {}) => ({
  as_of: "2026-12-25T20:47:40Z", recent_days: 30, history_days: 90, sent_recent: 582, active_days_recent: 14,
  contract_calls_recent: 542, contracts_called_recent: 22, read_back_to: "2026-09-11T16:01:38Z", complete: true,
  last_sent: { time: "2026-12-24T12:00:55Z", kind: "invoke_host_function", tx: "d2bc" }, privileged_calls: [], ...over,
});

test("activity is worded in days, not in operation counts a single batch can inflate", () => {
  const keysDoc = { accounts: [{ account: ADMIN, roles: [], activity: act() }] };
  const line = activityLine(activityOf(keysDoc, ADMIN));
  assert.equal(line, "It last sent a transaction on 24 Dec 2026 and sent transactions on 14 of the last 30 days.");
  assert.doesNotMatch(line, /582/);
  assert.equal(activityOf(keysDoc, OPERATOR), null);
  assert.equal(activityLine(null), null);
});

test("an account that sent nothing, or could not be read, says so", () => {
  assert.equal(activityLine({ activity: act({ last_sent: null, history_from_ledger: 59880241 }) }), "Horizon lists no transaction sent by it since ledger 59,880,241, the oldest Horizon keeps.");
  assert.match(activityLine({ activity: act({ last_sent: { time: "2026-10-05T10:34:57Z", kind: "set_options", tx: "76bf" }, active_days_recent: 0 }) }), /^It last sent a transaction changing its account settings on 5 Oct 2026 and sent nothing/);
  assert.match(activityLine({ activity: act({ active_days_recent: 0 }) }), /sent nothing in the last 30 days/);
  assert.match(activityLine({ error: "HTTP 429" }), /could not be read: HTTP 429/);
});

test("history merges accounts, drops repeats and pending roles, newest first", () => {
  const call = (time, tx) => ({ time, contract: "C1", function: "rescue", category: "move_funds", tx });
  const doc = { accounts: [
    { account: ADMIN, roles: [{ contract: "C1", path: "Admin", pending: false }, { contract: "C2", path: "FutureAdmin", pending: true }], activity: act({ privileged_calls: [call("2026-12-01T00:00:00Z", "a"), call("2026-12-21T00:00:00Z", "b")] }) },
    { account: OPERATOR, roles: [], activity: act({ privileged_calls: [call("2026-12-21T00:00:00Z", "b"), call("2026-12-10T00:00:00Z", "c")] }) },
    { account: "GX", roles: [], error: "down" },
  ] };
  const h = historyOf(doc);
  assert.deepEqual(h.map((x) => x.tx), ["b", "c", "a"]);
  assert.deepEqual(h[2].roles.map((r) => r.path), ["Admin"]);
  assert.deepEqual(historyOf(null), []);
});

test("the current code is credited to an upgrade only when the call named that exact hash", () => {
  const up = (hash, contract = "CAGG") => ({ time: "2026-11-23T10:00:21Z", contract, function: "upgrade", category: "replace_code", tx: "a63e", code_hash: hash });
  const doc = (calls) => ({ accounts: [{ account: ADMIN, roles: [], activity: act({ privileged_calls: calls }) }] });
  const report = { contract: "CAGG", code: { hash: "7213" } };
  assert.equal(installedBy(doc([up("7213")]), report).tx, "a63e");
  assert.equal(installedBy(doc([up("9999")]), report), null);
  assert.equal(installedBy(doc([up("7213", "COTHER")]), report), null);
  assert.equal(installedBy(doc([up("7213")]), { contract: "CAGG", code: { kind: "stellar_asset" } }), null);
});

test("pause and settings calls are grouped; code, control and fund calls stay one per row", () => {
  const c = (fn, category, time, account = ADMIN, contract = "C1") => ({ function: fn, category, time, tx: time, contract, account, roles: [] });
  const s = historySplit([c("config_global_rewards", "set_parameters", "2026-12-25"), c("config_global_rewards", "set_parameters", "2026-12-24"), c("rescue", "move_funds", "2026-12-21"), c("set_fees", "set_parameters", "2026-12-01", OPERATOR), c("upgrade", "replace_code", "2026-11-23"), c("unkill_swap", "pause", "2026-12-06", ADMIN, "C2")],
    [{ function: "commit_upgrade", category: "replace_code", account: ADMIN, roles: [], via: "batch", count: 787, contracts: 405, latest_time: "2026-12-06" }]);
  assert.deepEqual(s.power.map((x) => x.function), ["upgrade", "rescue"]);
  assert.deepEqual(s.grouped.map((g) => [g.function, g.count, g.contracts, g.latest]), [["commit_upgrade", 787, 405, "2026-12-06"], ["config_global_rewards", 2, 1, "2026-12-25"], ["set_fees", 1, 1, "2026-12-01"], ["unkill_swap", 1, 1, "2026-12-06"]]);
});

test("money is shown in dollars only when the oracle says its base is USD", () => {
  assert.equal(money(86012345), "86.0M");
  assert.equal(money(412345), "412k");
  assert.equal(priced(8700000, { base: "USD" }), "$8.7M");
  assert.equal(priced(8700000, { base: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75" }), "8.7M CCW67…MI75");
  assert.equal(priced(5, null), "5 (no base read)");
});

test("money rows sort by priced total and keep unpriced tokens in units", () => {
  const values = { oracle: { base: "USD" }, contracts: [
    { contract: "CA", total: 0.2, holdings: [{ asset: "AQUA:GBNZ", amount: "3278094294807131", value: null, unpriced: "no price" }, { asset: "USDC:GA5Z", amount: "2000000", value: 0.2 }] },
    { contract: "CB", total: 86e6, holdings: [{ asset: "native", amount: "1", value: 86e6 }] },
    { contract: "CC", total: 0, holdings: [] },
    { contract: "CD", total: 0.4, holdings: [{ asset: "USDC:GA5Z", amount: "4000000", value: 0.4 }] },
  ] };
  const rows = moneyRows(values);
  assert.deepEqual(rows.map((r) => r.id), ["CB", "CA"]);
  assert.equal(rows[1].unpriced[0].asset, "AQUA");
  assert.equal(Math.round(rows[1].unpriced[0].amount), 327809429);
  // dust is dropped from the total too, so an unpriced-only contract never shows "$0"
  assert.equal(rows[1].total, 0);
});

test("a contract that holds a role elsewhere is found by address, pending roles left out", () => {
  const reports = new Map([
    ["CV", { contract: "CV", roles: [] }],
    ["CU", { contract: "CU", roles: [{ path: "Admin", address: "CV", pending: false }, { path: "PendingAdmin", address: "CV", pending: true }] }],
  ]);
  assert.deepEqual(heldElsewhere(reports, "CV"), [{ contract: "CU", path: "Admin" }]);
  assert.deepEqual(heldElsewhere(reports, "CU"), []);
});

const aq = (fn, time, tx, extra = {}) => ({ time, contract: "CPOOL", function: fn, category: fn.includes("emergency") ? "pause" : "replace_code", tx, code_hash: null, via: "batch", flag: null, ...extra });
const aqDoc = (adminCalls, emergencyCalls = []) => ({ accounts: [
  { account: ADMIN, roles: [{ contract: "CPOOL", path: "Admin", pending: false }], activity: act({ privileged_calls: adminCalls }) },
  { account: OPERATOR, roles: [{ contract: "CPOOL", path: "EmergencyAdmin", pending: false }], activity: act({ privileged_calls: emergencyCalls }) },
] });

test("a two-step upgrade is credited to the apply that followed a commit naming the running hash", () => {
  const doc = aqDoc([aq("apply_upgrade", "2026-12-06T19:57:27Z", "t1"), aq("commit_upgrade", "2026-12-06T19:57:27Z", "t1", { code_hash: "ea1b" })]);
  const up = installedBy(doc, { contract: "CPOOL", code: { hash: "ea1b" } });
  assert.equal(up.function, "commit_upgrade and apply_upgrade");
  assert.equal(up.sameTx, true);
  assert.equal(up.tx, "t1");
  // a commit alone installs nothing
  assert.equal(installedBy(aqDoc([aq("commit_upgrade", "2026-12-06T19:57:27Z", "t1", { code_hash: "ea1b" })]), { contract: "CPOOL", code: { hash: "ea1b" } }), null);
});

test("an emergency switch is reported only when it was on before the install", () => {
  const admin = [aq("apply_upgrade", "2026-12-06T19:57:27Z", "t1"), aq("commit_upgrade", "2026-12-06T19:57:27Z", "t1", { code_hash: "ea1b" })];
  const em = [aq("set_emergency_mode", "2026-12-06T20:00:00Z", "off", { flag: false }), aq("set_emergency_mode", "2026-12-06T18:01:34Z", "on", { flag: true })];
  const sw = switchAround(aqDoc(admin, em), "CPOOL", "2026-12-06T19:57:27Z");
  assert.equal(sw.on.tx, "on");
  assert.equal(sw.off.tx, "off");
  assert.equal(switchAround(aqDoc(admin, [em[0]]), "CPOOL", "2026-12-06T19:57:27Z"), null);
  const reports = new Map([["CPOOL", { contract: "CPOOL", code: { hash: "ea1b" } }]]);
  const f = installFindings({ contracts: [{ id: "CPOOL", protocol: "Aquarius", name: "pool" }] }, reports, aqDoc(admin, em));
  assert.equal(f.length, 1);
  assert.equal(f[0].sameTx, true);
  assert.equal(f[0].switch.on.account, OPERATOR);
  assert.deepEqual([...waitSkippers({ contracts: [{ id: "CPOOL", protocol: "Aquarius", name: "pool" }] }, reports, aqDoc(admin, em))], [[ADMIN, { day: "2026-12-06", protocol: "Aquarius", contracts: 1 }]]);
  // on and off again days earlier: not tied to this install
  const early = [aq("set_emergency_mode", "2026-12-01T09:00:00Z", "on1", { flag: true }), aq("set_emergency_mode", "2026-12-01T11:00:00Z", "off1", { flag: false })];
  assert.equal(switchAround(aqDoc(admin, early), "CPOOL", "2026-12-06T19:57:27Z"), null);
});

test("engine groups come back with the account that sent them", () => {
  const doc = { accounts: [{ account: ADMIN, roles: [], activity: act({ grouped_calls: [{ function: "commit_upgrade", count: 3, contracts: 2 }] }) }] };
  assert.deepEqual(groupedOf(doc).map((g) => [g.account, g.count]), [[ADMIN, 3]]);
});

test("routine repeats are grouped, and code changes come first", () => {
  const c = (fn, category, time) => ({ function: fn, category, time, tx: time, contract: "C1", account: ADMIN, roles: [] });
  const claims = Array.from({ length: 6 }, (_, i) => c("claim_protocol_fees", "move_funds", `2026-12-2${i}`));
  const s = historySplit([...claims, c("apply_upgrade", "replace_code", "2026-12-06"), c("rescue", "move_funds", "2026-12-21")]);
  assert.deepEqual(s.power.map((x) => x.function), ["apply_upgrade", "rescue"]);
  assert.deepEqual(s.grouped.map((g) => [g.function, g.count]), [["claim_protocol_fees", 6]]);
});

test("one role across several contracts is summarised", () => {
  const roles = [1, 2, 3].map((n) => ({ contract: `C${n}`, path: "SystemFeeAdmin" })).concat([{ contract: "C9", path: "Admin" }]);
  assert.equal(rolesSummary(roles, (id) => `pool ${id}`), "SystemFeeAdmin of 3 mapped contracts; Admin of pool C9");
  assert.equal(rolesSummary([], String), "a pending role");
});

test("waits read from a simulated first step are rounded to hours or days", () => {
  assert.equal(waitText(259200), "3 days");
  assert.equal(waitText(259195), "3 days");
  assert.equal(waitText(7200), "2 hours");
  assert.equal(waitText(300), "5 minutes");
  assert.equal(waitText(0), "");
  const r = { admin_functions: [{ name: "set_fees", category: "set_parameters", simulation: { wait: { seconds: 60, key: "X" } } }, { name: "commit_upgrade", category: "replace_code", simulation: { wait: { seconds: 259200, key: "UpgradeDeadline" } } }] };
  assert.deepEqual(upgradeWait(r), { function: "commit_upgrade", seconds: 259200, key: "UpgradeDeadline" });
  assert.equal(upgradeWait({ admin_functions: [] }), null);
});

test("the code label carries the upgrade wait when one was read", () => {
  const r = { code: { kind: "wasm", can_replace_own_code: true }, admin_functions: [{ name: "commit_upgrade", category: "replace_code", simulation: { wait: { seconds: 259200, key: "UpgradeDeadline" } } }] };
  assert.equal(codeLabel(r).text, "Replaceable, normally after 3 days");
  assert.equal(codeLabel({ code: { kind: "wasm", can_replace_own_code: true }, admin_functions: [] }).text, "Replaceable");
});

test("the upgrade check counts consistent answers apart from the ones it could not check", () => {
  const u = { from_ledger: 1, to_ledger: 9, upgrades: [
    { contract: "C1", verdict: "named_authorized" }, { contract: "C2", verdict: "self_authorized" }, { contract: "C2", verdict: "through_named" },
    { contract: "C3", verdict: "not_named" }, { contract: "C4", verdict: "not_checked" },
  ] };
  const s = upgradeSummary(u);
  assert.deepEqual([s.total, s.contracts, s.checked, s.consistent, s.mismatched, s.notChecked], [5, 4, 4, 3, 1, 1]);
  assert.equal(upgradeSummary(null).total, 0);
});

test("the census reads each contract's code verdict, signers and summary", () => {
  const aq = { contract: "CA242", name: "Aquarius Pool", domain: "aqua.network", code: "wasm", replaceable: true, wait_seconds: 259200, one_key: false, upgrade: [{ function: "commit_upgrade", needs: [{ address: ADMIN, keys: "2 of 3" }] }] };
  const agg = { contract: "CARVQ", name: "Soroswap aggregator", domain: "soroswap.finance", code: "wasm", replaceable: true, one_key: true, upgrade: [{ function: "upgrade", needs: [{ address: OPERATOR, keys: "1 of 1" }] }] };
  const usdc = { contract: "CCW67", name: "USDC", domain: "circle.com", code: "stellar_asset", replaceable: false, upgrade: [] };
  const lost = { contract: "CX", name: "Gone", domain: "x.io", code: "", replaceable: null, upgrade: [], error: "no instance" };
  assert.equal(censusCode(aq).text, "Replaceable, normally after 3 days");
  assert.equal(censusCode(usdc).text, "Stellar asset");
  assert.equal(censusCode(lost).text, "Not read");
  assert.deepEqual(censusSigners(aq), ["GAV5F…J6VS · 2 of 3 keys"]);
  assert.deepEqual(censusSigners(agg), ["GCXYK…JH3X · 1 of 1 key"]);
  const s = censusSummary({ contracts: [aq, agg, usdc, lost] });
  assert.deepEqual([s.contracts, s.projects, s.replaceable, s.oneKey, s.oneKeyProjects, s.withWait, s.notRead], [4, 4, 2, 1, 1, 1, 1]);
  assert.deepEqual(censusFilter([aq, agg, usdc], "AQUA").map((e) => e.contract), ["CA242"]);
  assert.deepEqual(censusFilter([aq, agg, usdc], "carvq").map((e) => e.contract), ["CARVQ"]);
  assert.equal(censusFilter([aq, agg], "").length, 2);
});

test("scheduled upgrades are joined by project and signer, soonest first", () => {
  const p = (contract, ready_at, domain = "aqua.network", address = ADMIN) => ({ contract, name: contract, domain, replaceable: true, upgrade: [], pending: { ready_at, code: "aa", path: "UpgradeDeadline" }, can_cancel: [{ address, keys: "1 of 1" }] });
  const g = scheduled({ contracts: [p("C1", 1798304604), p("C2", 1798304684), p("C3", 1798300000, "x.io", OPERATOR), { contract: "C4", pending: null }] });
  assert.deepEqual(g.map((x) => [x.domain, x.contracts.length, x.first, x.last]), [["x.io", 1, 1798300000, 1798300000], ["aqua.network", 2, 1798304604, 1798304684]]);
  assert.equal(utcMinute(1798304604), "26 Dec 2026, 17:03 UTC");
  assert.equal(censusCode(p("C1", 1798304604)).text, "Upgrade scheduled");
  // a canceller that was not read is counted with the same waiting code, and said
  const lost = { ...p("C5", 1798304500), can_cancel: undefined };
  const joined = scheduled({ contracts: [lost, p("C1", 1798304604), p("C2", 1798304684)] });
  assert.deepEqual(joined.map((x) => [x.contracts.length, x.unread, x.first, x.who.address]), [[3, 1, 1798304500, ADMIN]]);
  assert.equal(waitingNow({ contracts: [lost, p("C1", 1798304604), p("C2", 1798304684)] }, 0).who, "One signature can still call 2 of them off.");
  // but never with other code, another project, or when two signers share the code
  const alone = (more) => scheduled({ contracts: [lost, p("C1", 1798304604), ...more] }).length;
  assert.equal(scheduled({ contracts: [{ ...lost, pending: { ...lost.pending, code: "bb" } }, p("C1", 1798304604)] }).length, 2);
  assert.equal(scheduled({ contracts: [{ ...lost, domain: "x.io" }, p("C1", 1798304604)] }).length, 2);
  assert.equal(alone([p("C2", 1798304684, "aqua.network", OPERATOR)]), 3);
  assert.deepEqual(scheduled(null), []);
});

test("the largest waiting upgrade is counted down, and never called live", () => {
  const p = (contract, ready_at, domain, keys = "2 of 3", more = {}) => ({ contract, name: contract, domain, pending: { ready_at, code: "aa" }, can_cancel: [{ address: ADMIN, keys }], ...more });
  const T = 1798792476; // 1 Jan 2027, 08:34:36 UTC
  const census = { contracts: [p("C1", T - 500000, "x.io"), p("C2", T, "aqua.network"), p("C3", T + 90, "aqua.network", "2 of 3", { wait_skip: { outcome: "skipped" } })] };
  const at = (now) => waitingNow(census, now);
  assert.deepEqual([at(T - 180000).title, at(T - 180000).left, at(T - 180000).ready], ["New code is waiting for 2 aqua.network contracts.", "2 d 2 h 0 min", "1 Jan 2027, 08:34 UTC"]);
  assert.deepEqual([at(T - 3700).left, at(T - 59).left, at(T + 1).left], ["1 h 1 min", "0 min", null]);
  assert.deepEqual([at(T).who, at(T).skippable], ["2 of 3 keys can still call it off.", true]);
  const one = waitingNow({ contracts: [p("C1", T, "x.io", "1 of 1")] }, T);
  assert.deepEqual([one.title, one.who, one.skippable], ["New code is waiting for a x.io contract.", "One signature can still call it off.", false]);
  assert.equal(waitingNow({ contracts: [{ contract: "C4", pending: null }] }, T), null);
  assert.equal(waitingNow(null, T), null);
});

test("a timelock or multisig behind an upgrade is told as its wait and its ways to the keys", () => {
  const multisig = (n, of) => ({ kind: "multisig", delay_seconds: null, signers: [n, of], roles: [] });
  const chainlink = { kind: "timelock", delay_seconds: 300, signers: null, roles: [
    { role: "PROPOSER", address: "CDI4R", keys: "contract", skips_delay: false, behind: multisig(4, 15) },
    { role: "BYPASSER", address: "CDOTQ", keys: "contract", skips_delay: true, behind: multisig(5, 15) }] };
  assert.equal(behindText(chainlink), "a timelock with a 5 minute wait; Proposer: a multisig needing 4 of 15 signers; Bypasser: a multisig needing 5 of 15 signers, which can skip the wait");
  const xoxno = { kind: "timelock", delay_seconds: 60, signers: null, roles: [
    { role: "Admin", address: OPERATOR, keys: "1 of 1", skips_delay: false },
    { role: "Controller", address: "CAUCM", keys: "contract", skips_delay: false, behind: { kind: "contract", delay_seconds: null, signers: null, roles: [] } },
    { role: "Owner", address: OPERATOR, keys: "1 of 1", skips_delay: false }] };
  assert.equal(behindText(xoxno), "a timelock with a 1 minute wait; Admin and Owner: GCXYK…JH3X (1 of 1 key)");
  assert.deepEqual(censusSigners({ upgrade: [{ needs: [{ address: "CNFT", keys: "contract", behind: { kind: "contract", delay_seconds: null, signers: null, roles: [{ role: "Owner", address: "CTL", keys: "contract", behind: xoxno }] } }] }] }), ["CNFT · a contract; Owner: a timelock with a 1 minute wait; Admin and Owner: GCXYK…JH3X (1 of 1 key)"]);
});

test("a full report confirms one key only when the simulated call replaced the code", () => {
  const r = (simulation) => ({ roles: [{ path: "Config.admin", address: ADMIN, held_by: keys(1, 1), pending: false }], admin_functions: [{ name: "upgrade", category: "replace_code", simulation }] });
  assert.deepEqual(confirmedUpgrade(r(sim([`${ADMIN} (Config.admin)`], { replaced_code: true }))), { one_key: true, addresses: [ADMIN], signers: "GAV5F…J6VS · 1 of 1 key", wait: "" });
  assert.equal(confirmedUpgrade(r(sim([`${ADMIN} (Config.admin)`]))).one_key, false);
  assert.equal(confirmedUpgrade(r(sim([`${ADMIN} (Config.admin)`], { wait: { seconds: 259200, key: "D" } }))).wait, "3 days");
  assert.equal(confirmedUpgrade({ roles: [], admin_functions: [] }), null);
});

test("any one of several keys counts as one key, a wait or a second signature does not", () => {
  const e = (keys, at_once = true, more = []) => ({ upgrade: [{ function: "upgrade", at_once, needs: [{ address: ADMIN, keys }, ...more] }] });
  assert.equal(oneKeyAtOnce(e("1 of 1")), true);
  assert.equal(oneKeyAtOnce(e("1 of 3")), true);
  assert.equal(oneKeyAtOnce(e("2 of 3")), false);
  assert.equal(oneKeyAtOnce(e("1 of 3", false)), false);
  assert.equal(oneKeyAtOnce(e("1 of 1", true, [{ address: OPERATOR, keys: "1 of 1" }])), false);
  assert.equal(oneKeyAtOnce({ upgrade: [] }), false);
});

test("at once is No only for fixed code, and says how many keys otherwise", () => {
  const e = (over) => ({ code: "wasm", replaceable: true, upgrade: [], ...over });
  const up = (keys, at_once, behind) => [{ function: "upgrade", at_once, needs: [{ address: ADMIN, keys, behind }] }];
  assert.equal(atOnce(e({ replaceable: false })).text, "No");
  assert.equal(atOnce(e({ replaceable: null })).text, "Not read");
  assert.equal(atOnce(e({})).text, "Not confirmed");
  assert.equal(atOnce(e({ upgrade: up("1 of 3", true) })).text, "One key");
  assert.equal(atOnce(e({ upgrade: up("4 of 7", true) })).text, "Yes, 4 of 7 keys");
  assert.equal(atOnce(e({ upgrade: up("2 of 3", false) })).text, "Not confirmed");
  assert.equal(atOnce(e({ upgrade: up("2 of 3", false), wait_seconds: 259200 })).text, "Normally after a wait");
  const deep = { kind: "contract", roles: [{ role: "OWNER", keys: "contract", behind: { kind: "timelock", delay_seconds: 60, roles: [] } }] };
  assert.equal(atOnce(e({ upgrade: up("contract", true, deep) })).text, "Normally after a wait");
  const by = (address, keys) => e({ upgrade: [{ function: "upgrade", at_once: true, needs: [{ address, keys }] }] });
  assert.equal(atOnce(by("CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4", "contract")).text, "Yes, by a contract");
  assert.equal(atOnce(by(ADMIN, "missing account")).text, "Not now: the signer account does not exist");
  assert.equal(atOnce(by(ADMIN, "not read")).text, "Not confirmed");
});

test("who can pause a contract is named only as far as the simulations showed", () => {
  const MULTI = "CARVQXFP4JF5ELLXUMQ6DALR346YVGBMQOHB4ENA7SSVXAYABXLBDDC4";
  const role = (path, address, held_by) => ({ path, address, held_by, pending: false });
  const f = (name, simulation, category = "pause") => ({ name, category, simulation });
  const line = (roles, ...admin_functions) => pauseLine({ roles, admin_functions }, "30 Dec 2026");
  const [a, o] = [role("Admin", ADMIN, keys(2, 3)), role("Pauser", OPERATOR, keys(1, 1))];
  const both = sim([`${ADMIN} (Admin)`], { callers: [`${ADMIN} (Admin)`, `${OPERATOR} (Pauser)`], outsider_succeeded: false });
  const start = "Can pause or restrict it, confirmed by simulation on 30 Dec 2026: ";
  assert.equal(line([a, o], f("pause", sim([`${OPERATOR} (Pauser)`])), f("unpause", sim([`${ADMIN} (Admin)`]))), `${start}GCXYK…JH3X · 1 of 1 key (pause)`);
  assert.equal(line([a, o], f("kill_swap", both), f("kill_claim", both), f("unkill_swap", both)), `${start}any one of GAV5F…J6VS · 2 of 3 keys, GCXYK…JH3X · 1 of 1 key (kill_swap, kill_claim)`);
  assert.equal(line([role("Admin", MULTI, { kind: "contract" })], f("set_status", sim([`${MULTI} (Admin)`]))), `${start}CARVQ…DDC4 · A contract (set_status)`);
  assert.equal(line([a, o], f("pause", sim([`${ADMIN} (Admin)`, `${OPERATOR} (Pauser)`]))), `${start}GAV5F…J6VS · 2 of 3 keys and GCXYK…JH3X · 1 of 1 key (pause)`);
  // not confirmed: a failed or missing simulation, or one that nobody in particular had to sign
  for (const s of [null, sim([], { succeeded: false, error: "HostError" }), sim([])]) assert.equal(line([a], f("set_status", s)), "It can be paused or restricted (set_status); who can do that was not confirmed");
  // emergency modes skip a wait, a locked admin can sign nothing, and other calls are not pauses
  assert.equal(line([a], f("set_emergency_mode", sim([`${ADMIN} (Admin)`])), f("set_fee", sim([`${ADMIN} (Admin)`]), "set_parameters")), "");
  assert.equal(line([role("Controller", ADMIN, { kind: "locked" })], f("pause", sim([`${ADMIN} (Controller)`]))), "");
  const d = { index: { generated: "2026-12-30T12:00:00Z", contracts: [] }, reports: new Map([["CA", { roles: [o], code: { hash: "aa" }, admin_functions: [f("pause", sim([`${OPERATOR} (Pauser)`]))] }]]), keys: null, census: { generated: "2026-12-30T11:00:00Z", contracts: [{ contract: "CB", name: "B", wasm: "bb", upgrade: [] }] } };
  assert.equal(knownContract(d, "CA").pause, `${start}GCXYK…JH3X · 1 of 1 key (pause)`);
  assert.equal(knownContract(d, "CB").pause, "");
});

test("what is known about a contract still reads when no census was published", () => {
  const simulated = { roles: [{ path: "Config.admin", address: ADMIN, held_by: keys(1, 1), pending: false }], code: { hash: "aa" }, admin_functions: [{ name: "upgrade", category: "replace_code", simulation: sim([`${ADMIN} (Config.admin)`], { replaced_code: true }) }] };
  const fixed = { roles: [], code: { hash: "bb" }, admin_functions: [] };
  const d = { index: { generated: "2026-12-22T23:11:46Z", contracts: [] }, reports: new Map([["CA", simulated], ["CB", fixed]]), keys: null, census: null };
  assert.equal(knownContract(d, "CA").one_key, true);
  assert.equal(knownContract(d, "CB").on, "22 Dec 2026");
  assert.equal(knownContract(d, "CC"), null);
  const census = { generated: "2026-12-26T21:00:00Z", contracts: [{ contract: "CB", name: "B", wasm: "bb", upgrade: [] }] };
  assert.equal(knownContract({ ...d, census }, "CB").on, "26 Dec 2026");
});

test("an unread contract is never described as one that cannot be replaced", () => {
  assert.equal(upgradeSigner({ replaceable: null, error: "http 503", upgrade: [] }), "Not read: http 503");
  assert.match(upgradeSigner({ replaceable: false, upgrade: [] }), /cannot be replaced/);
  assert.equal(matchSplit({ named: 8, through: 7, self: 15 }), "8 signed by the key Lever names, 7 through the contract it names, 15 smart wallets upgrading themselves");
});

test("a wait that was skipped in simulation says who signs, and older data says nothing", () => {
  const n = (address, keys) => ({ address, keys });
  const both = { outcome: "skipped", needs: [n(OPERATOR, "1 of 1"), n(ADMIN, "2 of 3")] };
  assert.match(skipTest(both), /^This wait can be skipped\. In a simulation .* signed by \S+ \(1 of 1 key\) and \S+ \(2 of 3 keys\)$/);
  assert.match(skipTest({ outcome: "skipped", needs: [n(ADMIN, "1 of 2")] }), /^One key can skip this wait/);
  // two separate keys are not "one key"
  assert.match(skipTest({ outcome: "skipped", needs: [n(OPERATOR, "1 of 1"), n(ADMIN, "1 of 1")] }), /^This wait can be skipped/);
  assert.match(skipTest({ outcome: "skipped", needs: [`${ADMIN} (Admin)`] }), /^This wait can be skipped\. .* signed by \S+$/);
  assert.equal(skipTest({ outcome: "refused", tried: ["set_delay(0)"] }), "Lever tried to skip this wait in simulation and was refused");
  for (const t of [undefined, null, { outcome: "not_tested" }, { outcome: "refused", tried: [] }]) assert.equal(skipTest(t), "");
});

test("the quick check shows the skip only for a contract with a wait", () => {
  const e = { contract: "CX", name: "X", replaceable: true, upgrade: [{ function: "commit_upgrade", at_once: false, needs: [{ address: ADMIN, keys: "2 of 3" }] }], wait_seconds: 259200, wait_skip: { outcome: "skipped", needs: [{ address: ADMIN, keys: "2 of 3" }] } };
  const d = (x) => ({ index: { contracts: [], generated: "2026-12-29T00:00:00Z" }, reports: new Map(), keys: { accounts: [] }, census: { generated: "2026-12-29T00:00:00Z", contracts: [x] } });
  assert.match(knownContract(d(e), "CX").skipped, /^This wait can be skipped/);
  assert.equal(knownContract(d({ ...e, wait_skip: undefined }), "CX").skipped, "");
  assert.equal(knownContract(d({ ...e, wait_seconds: null }), "CX").skipped, "");
});

test("an admin that changed after an upgrade is checked against an earlier published reading", () => {
  const up = (contract, verdict, authorized_by, named) => ({ contract, verdict, authorized_by, named });
  const now = { to_ledger: 9, upgrades: [up("CA", "not_named", ["GOLD"], ["GNEW"]), up("CB", "not_named", ["GTHIEF"], ["GB"]), up("CD", "named_authorized", ["GD"], ["GD"])] };
  const before = [{ version: "v2", doc: {} }, { version: "v1", doc: { upgrades: [up("CA", "named_authorized", ["GOLD"], ["GOLD"]), up("CC", "named_authorized", ["GTHIEF"], ["GTHIEF"]), up("CB", "named_authorized", ["GB"], ["GB"])] } }];
  const out = settleChanged(now, before);
  assert.deepEqual(out.upgrades.map((x) => [x.verdict, x.then]), [["named_then", "v1"], ["not_named", undefined], ["named_authorized", undefined]]);
  const s = upgradeSummary(out);
  assert.deepEqual([s.consistent, s.checked, s.mismatched, s.then, out.to_ledger], [2, 3, 1, 1, 9]);
  assert.match(matchSplit(s), /1 signed by the key Lever named in an earlier published reading, before control changed/);
  assert.equal(now.upgrades[0].verdict, "not_named");
});

test("earlier readings are asked for over the days the check covers, ten at most", () => {
  const v = (day, hour) => ({ version: `202612${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}0000Z` });
  const all = Array.from({ length: 28 }, (_, i) => v(i + 1, 6));
  assert.deepEqual(versionsToAsk(all, "20261228T060000Z", 8, "").length, 8);
  // the versions from before this check existed are never asked for
  assert.ok(versionsToAsk(all, "20261228T060000Z").every((v) => v > "20261226T095758Z"));
  const busy = Array.from({ length: 40 }, (_, i) => v(27, i % 24)).concat(Array.from({ length: 24 }, (_, i) => v(26, i)));
  const ask = versionsToAsk(busy, "20261228T060000Z", 8, "");
  assert.deepEqual([ask.length, ask[0], ask[9]], [10, "20261227T230000Z", "20261226T000000Z"]);
  assert.deepEqual(versionsToAsk(null, "20261228T060000Z"), []);
});
