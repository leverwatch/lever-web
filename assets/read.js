// What the pages say, decided from the data alone. No DOM here, so scripts/test-read.mjs
// can check the wording against fixture reports.

export const short = (id) => (id && id.length > 12 ? `${id.slice(0, 5)}…${id.slice(-4)}` : id || "");
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const keysText = (n, of) => `${n} of ${of} key${of === 1 ? "" : "s"}`;

// older check output says "1 of 1 keys"; keep the singular right
export const tidy = (t) => cap(String(t).replace(/\b1 of (\d+) keys\b/g, (m, n) => keysText(1, Number(n))));

// Check results and unclaimed powers are labelled "<name> (<id>)"; strip that prefix for display.
export function afterLabel(text, id) {
  const at = text.indexOf(`(${id}): `);
  return tidy(at < 0 ? text : text.slice(at + id.length + 4));
}

// A pending role (FutureAdmin, PendingOwner) is listed but holds no power yet.
export const activeRoles = (r) => (r.roles || []).filter((x) => x.pending !== true);

export function primaryRole(r) {
  const roles = activeRoles(r);
  return roles.find((x) => /admin$/i.test(x.path)) || roles[0] || null;
}

// The keys behind a holder. A contract is followed only when it is owner-controlled and
// stores exactly one owner; any other contract holder is not reduced to one key count.
export function finalKeys(held) {
  if (!held) return null;
  if (held.kind === "keys") return { n: held.needed, of: held.of, threshold: held.threshold, rewire: held.rewire_needed, other: held.other_signers || [] };
  if (held.kind === "contract" && held.contract_kind === "ownable") {
    const inner = held.inner || [];
    if (inner.length === 1 && /owner$/i.test(inner[0].path)) return finalKeys(inner[0].held_by);
  }
  return null;
}

export function controlText(role) {
  if (!role) return "No role-like address in instance storage";
  const held = role.held_by || {};
  const who = `${role.path} · ${short(role.address)}`;
  switch (held.kind) {
    case "keys":
      return `${who} · ${keysText(held.needed, held.of)}`;
    case "locked":
      return `${who} · locked; nobody can sign`;
    case "missing_account":
      return `${who} · account does not exist`;
    case "contract": {
      const k = finalKeys(held);
      const kind = (held.contract_kind || "unknown").replace(/_/g, " ");
      const what = kind === "unknown" ? "a contract of unknown kind" : `${kind} contract`;
      return `${who} · ${what}${k ? ` · its owner needs ${keysText(k.n, k.of)}` : " · see its stored addresses"}`;
    }
    case "unresolved":
      return `${who} · not resolved`;
    default:
      return who;
  }
}

// The big verdict on a contract page: how many keys, or why there is no number.
export function controlVerdict(role) {
  if (!role) return "No role found";
  const k = finalKeys(role.held_by);
  if (k) return `${k.n} of ${k.of}`;
  const kind = (role.held_by || {}).kind;
  if (kind === "locked") return "Locked";
  if (kind === "missing_account") return "No account";
  if (kind === "contract") return "A contract";
  return "Not resolved";
}

export function codeLabel(r) {
  const c = r.code || {};
  if (c.kind === "external_ref") return { cls: "danger", text: "Set by its owner" };
  if (c.kind === "wasm" && c.can_replace_own_code) {
    const w = upgradeWait(r);
    return { cls: "danger", text: w ? `Replaceable, normally after ${waitText(w.seconds)}` : "Replaceable" };
  }
  return { cls: "neutral", text: "Fixed" };
}

export function pauseLabel(r) {
  const has = (r.admin_functions || []).some((f) => f.category === "pause");
  if (!has) return { cls: "neutral", text: "No" };
  const roles = activeRoles(r);
  if (roles.length && roles.every((x) => (x.held_by || {}).kind === "locked")) return { cls: "neutral", text: "Admin locked" };
  return { cls: "danger", text: "Yes" };
}

// Issuer freeze over funds the contract actually holds; an asset that could not be read is a gap.
export function freezeLabel(r) {
  const powers = r.asset_powers || [];
  const held = (a) => a.balance && Number(a.balance.amount) > 0;
  const codes = [...new Set(powers.filter((a) => !a.unresolved && a.can_freeze_balance && held(a)).map((a) => a.asset.split(":")[0]))];
  if (codes.length) return { cls: "danger", text: codes.join(", ") };
  if (powers.some((a) => a.unresolved)) return { cls: "uncertain", text: "Not read" };
  return { cls: "neutral", text: "None" };
}

export function networkFreeze(r) {
  const f = r.network_freeze || {};
  if (f.read === false) return { main: "Not read", text: `The CAP-77 freeze settings could not be read${f.error ? `: ${f.error}` : ""}.` };
  if ((f.touching_this || []).length) return { main: "Frozen", text: f.touching_this.join("; ") };
  return { main: "Not frozen", text: "No CAP-77 frozen key touches this contract or its roles." };
}

// Pause state from instance storage: a paused flag first, then any other switch, then a status note.
export function pauseVerdict(r) {
  const sw = r.switches || [];
  const flag = sw.find((s) => /paused$/i.test(s.path));
  if (flag) return { main: flag.value === "true" ? "Paused" : "Not paused", text: `${flag.path} = ${flag.value}` };
  const note = (r.notes || []).find((x) => /^Pool status/.test(x.text));
  if (note) return { main: `Status ${(note.text.match(/status (\d+)/i) || [])[1] ?? "noted"}`, text: note.text };
  const em = sw.find((s) => /emergency|frozen|freeze/i.test(s.path));
  if (em) return { main: em.value === "true" ? "Emergency on" : "Emergency off", text: sw.map((s) => `${s.path} = ${s.value}`).join(" · ") };
  if (sw.length) return { main: "See switches", text: sw.map((s) => `${s.path} = ${s.value}`).join(" · ") };
  return { main: "No switch read", text: "No pause or emergency flag in instance storage." };
}

const confirmed = (f) => f.simulation && f.simulation.succeeded;
// a success that needed nobody's signature, or that an outsider also passed, is not an admin power
const needsSomeone = (f) => confirmed(f) && f.simulation.needs_auth_from.length > 0 && f.simulation.outsider_succeeded !== true;

// Who must sign, worded from the simulations and no further.
export function callerText(f) {
  const s = f.simulation;
  if (!confirmed(f)) return f.who && !/^not known/.test(f.who) ? f.who : "Not known";
  if (s.outsider_succeeded === true) return "Anyone who signs as the caller";
  if (!s.needs_auth_from.length) return "Anyone";
  const shorten = (a) => a.replace(/^([GC][A-Z2-7]{55})/, (m) => short(m));
  if ((s.callers || []).length > 1) return `Any one of ${s.callers.map(shorten).join(", ")}`;
  return s.needs_auth_from.map(shorten).join(" and ");
}

// Functions the primary role can call and that, as far as simulation showed, no other caller could.
export function canCallAlone(r) {
  const role = primaryRole(r);
  if (!role) return [];
  const tag = `(${role.path})`;
  return (r.admin_functions || [])
    .filter((f) => needsSomeone(f) && f.simulation.needs_auth_from.every((a) => a.endsWith(tag)))
    .filter((f) => (f.simulation.callers || []).length <= 1)
    .map((f) => f.name);
}

export function statsOf(reports) {
  const rs = [...reports];
  return {
    contracts: rs.length,
    replaceable: rs.filter((r) => (r.code || {}).can_replace_own_code).length,
    oneKey: rs.filter((r) => activeRoles(r).some((x) => (x.held_by || {}).kind === "keys" && x.held_by.needed === 1)).length,
    locked: rs.filter((r) => activeRoles(r).length && activeRoles(r).every((x) => (x.held_by || {}).kind === "locked")).length,
    signedCalls: rs.reduce((n, r) => n + (r.admin_functions || []).filter(needsSomeone).length, 0),
  };
}

// The strongest single fact: a code upgrade that one key can authorize, with the simulation
// asking for exactly that role's address and nobody else able to call it.
export function headlineFinding(contracts, reports) {
  for (const c of contracts || []) {
    const r = reports.get(c.id);
    if (!r || !(r.code || {}).can_replace_own_code) continue;
    for (const f of r.admin_functions || []) {
      if (f.category !== "replace_code" || /^(revert|cancel|abort|reject)_/.test(f.name) || !needsSomeone(f)) continue;
      const s = f.simulation;
      if (s.needs_auth_from.length !== 1 || (s.callers || []).length > 1) continue;
      const addr = s.needs_auth_from[0].split(" ")[0];
      const role = activeRoles(r).find((x) => x.address === addr);
      const k = role && finalKeys(role.held_by);
      if (k && k.n === 1) return { id: c.id, role, k, ledger: s.ledger, fn: f.name };
    }
  }
  return null;
}

// One watcher run. A run that compared nothing is a baseline; unreadable contracts are not changes.
export function runVerdict(x) {
  const changes = typeof x.changes === "number" ? x.changes : x.new_alerts || 0;
  const unreadable = x.unreadable || 0;
  const read = typeof x.read === "number" ? x.read : x.contracts;
  const parts = [`${read} of ${x.contracts} contracts read`];
  if (typeof x.compared === "number" && x.compared > 0) parts.push(`${x.compared} compared with the previous snapshot`);
  if (x.events_missed_from) parts.push(`upgrade events from ledger ${x.events_missed_from} were past the RPC's retention and not read`);
  const detail = parts.join(" · ");
  if (changes > 0) return { headline: `${plural(changes, "change")} detected.`, badge: { cls: "danger", text: "Changed" }, detail };
  if (read === 0) return { headline: "Nothing could be read; no snapshot taken.", badge: { cls: "uncertain", text: "Not read" }, detail };
  if (x.compared === 0 || x.first_run) {
    const lookback = x.first_run ? "upgrade events in the previous day checked" : "nothing could be compared";
    return { headline: `First snapshot taken; ${lookback}.`, badge: { cls: "neutral", text: "Baseline" }, detail };
  }
  if (x.events_missed_from) {
    return { headline: "No code, role or switch changes since the previous snapshot; some upgrade events could not be read.", badge: { cls: "uncertain", text: "Partial" }, detail };
  }
  if (typeof x.compared === "number" && x.compared < x.contracts) {
    const why = unreadable ? `${plural(unreadable, "contract")} could not be read` : "some contracts had no earlier snapshot";
    return { headline: `No changes among the contracts compared; ${why}.`, badge: { cls: "uncertain", text: "Partial" }, detail };
  }
  if (x.compared === undefined) return { headline: "No changes detected.", badge: { cls: "uncertain", text: "Not recorded" }, detail };
  return { headline: "No code, role or switch changes since the previous run.", badge: { cls: "good", text: "No change" }, detail };
}

export function runsSummary(runs) {
  if (!runs.length) return "No watcher runs published yet.";
  if (runs[0].read === 0) return "The latest run could not read the contracts.";
  if (runs.some((x) => (typeof x.changes === "number" ? x.changes : x.new_alerts) > 0)) return "Changes found.";
  if (runs.some((x) => x.compared > 0)) return "Nothing changed.";
  return "Baseline only.";
}

export const CHANGE_KINDS = ["code_replaced", "role_changed", "switch_changed"];

// Heading of the docs-against-chain panel, from every verdict for this contract.
export function docsHeading(results, unclaimed) {
  if (results.some((x) => x.verdict === "differs")) return "The docs and the chain differ.";
  if (unclaimed.length) return "The docs stop short.";
  if (results.some((x) => x.verdict !== "matches")) return "Partly checked.";
  return "The docs and the chain agree.";
}

// "Declared", "not declared" or "not checked" for each contract a check covers.
export function declarationState(check, id) {
  const unread = (check.declarations_unread || {})[id];
  if (unread) return { state: "unread", reason: unread };
  const found = (check.declarations || {})[id] || [];
  return found.length ? { state: "declared", found } : { state: "none" };
}

export function mainnetSigned(checks) {
  return checks.some((c) => c.data.manifest.network === "mainnet" && Object.values(c.data.declarations || {}).flat().some((x) => x.matches_file));
}

// The public record: snapshots whose hash was anchored in a real testnet transaction, and runs.
export const explorerTx = (tx) => `https://stellar.expert/explorer/testnet/tx/${tx}`;

export function trackRecord(anchors, runs) {
  const anchored = (anchors || []).filter((a) => /^[0-9a-f]{64}$/.test(a.tx || ""));
  const rs = runs || [];
  return {
    anchored: anchored.length,
    runs: rs.length,
    compared: rs.filter((x) => x.compared > 0).length,
    first: anchored[0] || null,
    latest: anchored[anchored.length - 1] || null,
    list: [...anchored].reverse(),
  };
}

// ---------- role account activity (keys.json, read from Horizon history) ----------

export const explorerMainnetTx = (tx) => `https://stellarchain.io/transactions/${tx}`;

export const CALL_KIND = {
  replace_code: "code change",
  set_deploy_code: "code change",
  change_control: "control change",
  pause: "pause switch",
  move_funds: "moves funds",
  set_parameters: "settings change",
};

export function dayOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function activityOf(keys, address) {
  return ((keys || {}).accounts || []).find((x) => x.account === address) || null;
}

// One sentence on how a role account is used. Days with activity, not operation counts:
// one batch of hundreds of calls would make a count misleading.
export function activityLine(entry) {
  if (!entry) return null;
  if (entry.error) return `Its history could not be read: ${entry.error}`;
  const a = entry.activity;
  if (!a.last_sent) {
    const since = a.history_from_ledger ? ` since ledger ${Number(a.history_from_ledger).toLocaleString("en-US")}, the oldest Horizon keeps` : "";
    return `Horizon lists no transaction sent by it${since}.`;
  }
  const days = a.active_days_recent
    ? `sent transactions on ${a.active_days_recent} of the last ${a.recent_days} days`
    : `sent nothing in the last ${a.recent_days} days`;
  // set_options changes signers, thresholds, flags or home domain; which one is not recorded
  const what = a.last_sent.kind === "set_options" ? "a transaction changing its account settings" : "a transaction";
  return `It last sent ${what} on ${dayOf(a.last_sent.time)} and ${days}.`;
}

// "Admin of the Aquarius AMM router", or "SystemFeeAdmin of 5 mapped contracts" when one role repeats.
export function rolesSummary(roles, nameOf) {
  if (!roles.length) return "a pending role";
  const byPath = new Map();
  for (const r of roles) byPath.set(r.path, [...(byPath.get(r.path) || []), r.contract]);
  return [...byPath.entries()].map(([path, ids]) => (ids.length === 1 ? `${path} of ${nameOf(ids[0])}` : `${path} of ${ids.length} mapped contracts`)).join("; ");
}

// Every privileged-looking call made by an account that holds a role, newest first.
export function historyOf(keys) {
  const seen = new Set();
  const out = [];
  for (const e of (keys || {}).accounts || []) {
    for (const c of (e.activity || {}).privileged_calls || []) {
      const id = `${c.tx}|${c.contract}|${c.function}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ ...c, account: e.account, roles: (e.roles || []).filter((r) => !r.pending) });
    }
  }
  return out.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}

// The upgrade that put this contract's current code in place, if a role account sent it within
// the history read. Direct: an upgrade call naming the running hash. Two steps: a commit naming
// it, then an apply on the same contract at or after it (Aquarius's commit_upgrade/apply_upgrade).
const STEP_ONE = /^(commit|propose|schedule|queue|prepare)_/;
const STEP_TWO = /^(apply|execute|finali[sz]e|complete)_/;

export function installedBy(keys, report) {
  const hash = ((report || {}).code || {}).hash;
  if (!hash) return null;
  const calls = historyOf(keys).filter((c) => c.contract === report.contract && c.category === "replace_code");
  const found = [];
  const direct = calls.find((c) => c.code_hash === hash && !STEP_ONE.test(c.function) && !STEP_TWO.test(c.function) && !/^revert_/.test(c.function));
  if (direct) found.push({ ...direct, steps: 1 });
  for (const commit of calls.filter((c) => c.code_hash === hash && STEP_ONE.test(c.function))) {
    const applies = calls.filter((c) => STEP_TWO.test(c.function) && c.time >= commit.time).sort((a, b) => (a.time < b.time ? -1 : 1));
    const apply = applies.find((c) => c.tx === commit.tx) || applies[0];
    if (apply) found.push({ ...apply, function: `${commit.function} and ${apply.function}`, steps: 2, committedBy: commit.account, commitTx: commit.tx, sameTx: apply.tx === commit.tx });
  }
  // the newest install is the one whose code is running
  return found.sort((a, b) => (a.time < b.time ? 1 : -1))[0] || null;
}

// An emergency switch turned on before an install and off after it, on the same contract.
export function switchAround(keys, contract, time) {
  const flips = historyOf(keys).filter((c) => c.contract === contract && c.category === "pause" && /emergency/.test(c.function) && typeof c.flag === "boolean");
  const on = flips.filter((c) => c.flag && c.time <= time).sort((a, b) => (a.time < b.time ? 1 : -1))[0];
  // a switch already turned off before the install had nothing to do with it
  if (on && flips.some((c) => !c.flag && c.time > on.time && c.time < time)) return null;
  const off = flips.filter((c) => !c.flag && c.time >= time).sort((a, b) => (a.time < b.time ? -1 : 1))[0];
  return on ? { on, off: off || null } : null;
}

// Calls folded by the engine into one line per function, with the account that sent them.
export function groupedOf(keys) {
  const out = [];
  for (const e of (keys || {}).accounts || []) {
    for (const g of (e.activity || {}).grouped_calls || []) out.push({ ...g, account: e.account, roles: (e.roles || []).filter((r) => !r.pending) });
  }
  return out.sort((a, b) => b.count - a.count);
}

// Installs of the running code, grouped by protocol and day, with any emergency switch around them.
export function installFindings(index, reports, keys) {
  const groups = new Map();
  for (const c of (index || {}).contracts || []) {
    const r = reports.get(c.id);
    const up = r && installedBy(keys, r);
    if (!up) continue;
    const sw = switchAround(keys, c.id, up.time);
    const k = `${c.protocol}|${up.time.slice(0, 10)}|${up.account}|${sw ? sw.on.account : ""}`;
    const g = groups.get(k) || { protocol: c.protocol, day: up.time.slice(0, 10), account: up.account, function: up.function, sameTx: true, switch: sw, contracts: [] };
    g.contracts.push({ id: c.id, name: c.name, tx: up.tx, time: up.time, switch: sw });
    g.sameTx = g.sameTx && up.steps === 2 && up.sameTx;
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

// Code, control and fund calls on mapped contracts are listed one by one; everything else is
// grouped by account and function, since a busy operator can send hundreds.
export const ONE_BY_ONE = ["replace_code", "set_deploy_code", "change_control", "move_funds"];

const RANK = { replace_code: 0, change_control: 1, set_deploy_code: 2, move_funds: 3 };

export function historySplit(list, grouped = []) {
  // code and control changes always get their own row; a fund or deploy-code call repeated
  // more than 5 times by one account is routine and joins the grouped list
  const repeats = new Map();
  for (const c of list) repeats.set(`${c.account}|${c.function}`, (repeats.get(`${c.account}|${c.function}`) || 0) + 1);
  const routine = (c) => RANK[c.category] >= 2 && repeats.get(`${c.account}|${c.function}`) > 5;
  const power = list
    .filter((c) => ONE_BY_ONE.includes(c.category) && !routine(c))
    .sort((a, b) => RANK[a.category] - RANK[b.category] || (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  const groups = new Map();
  const add = (g, contract) => {
    const k = `${g.account}|${g.function}|${g.via || ""}`;
    const x = groups.get(k) || { function: g.function, category: g.category, account: g.account, roles: g.roles, via: g.via || null, count: 0, contracts: 0, seen: new Set(), latest: g.latest };
    x.count += g.count;
    // engine groups already count distinct contracts; single rows are counted once per contract
    if (contract) x.seen.add(contract);
    else x.contracts += g.contracts;
    if (g.latest > x.latest) x.latest = g.latest;
    groups.set(k, x);
  };
  for (const c of list.filter((x) => !ONE_BY_ONE.includes(x.category) || routine(x))) add({ ...c, count: 1, latest: c.time }, c.contract);
  for (const g of grouped) add({ ...g, latest: g.latest_time });
  const out = [...groups.values()].map(({ seen, ...x }) => ({ ...x, contracts: x.contracts + seen.size }));
  return { power, grouped: out.sort((a, b) => b.count - a.count) };
}

// ---------- what contracts hold (values.json, priced by an on-chain oracle) ----------

export function money(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return n.toFixed(0);
}

// "$" only when the oracle's own base() says USD; otherwise the base is named.
export function priced(n, oracle) {
  const base = (oracle || {}).base;
  return base === "USD" ? `$${money(n)}` : `${money(n)} ${base ? short(base) : "(no base read)"}`;
}

export function holdingsOf(values, id) {
  return ((values || {}).contracts || []).find((x) => x.contract === id) || null;
}

const units = (amount) => Number(amount) / 1e7;

// Contracts holding anything, largest priced total first; unpriced tokens are listed in units.
// Priced dust under 1 unit of the base is left out, and so is a contract left with nothing.
export function moneyRows(values) {
  return ((values || {}).contracts || [])
    .map((x) => {
      const priced = (x.holdings || []).filter((hh) => typeof hh.value === "number" && hh.value >= 1);
      return {
        id: x.contract,
        total: priced.reduce((n, hh) => n + hh.value, 0),
        priced,
        unpriced: (x.holdings || []).filter((hh) => typeof hh.value !== "number").map((hh) => ({ asset: hh.asset.split(":")[0], amount: units(hh.amount) })),
      };
    })
    .filter((x) => x.priced.length || x.unpriced.length)
    .sort((a, b) => b.total - a.total);
}

// Roles this contract holds in other mapped contracts: an upgrade here reaches them too.
export function heldElsewhere(reports, id) {
  const out = [];
  for (const r of reports.values()) {
    if (r.contract === id) continue;
    for (const role of activeRoles(r)) if (role.address === id) out.push({ contract: r.contract, path: role.path });
  }
  return out;
}

// ---------- waiting times written by a simulated first step (commit_upgrade and the like) ----------

export function waitText(seconds) {
  if (typeof seconds !== "number" || seconds <= 0) return "";
  const hours = Math.round(seconds / 3600);
  if (hours >= 48) return `${Math.round(hours / 24)} days`;
  if (hours >= 1) return plural(hours, "hour");
  return plural(Math.max(1, Math.round(seconds / 60)), "minute");
}

// The wait before this contract's code can be replaced, from simulating its first step.
export function upgradeWait(report) {
  const f = ((report || {}).admin_functions || []).find((x) => x.category === "replace_code" && x.simulation && x.simulation.wait);
  return f ? { function: f.name, seconds: f.simulation.wait.seconds, key: f.simulation.wait.key } : null;
}

// ---------- Lever checked against real upgrades (upgrade-check.json) ----------

export const UPGRADE_VERDICT = {
  named_authorized: { cls: "good", text: "Named key signed" },
  self_authorized: { cls: "good", text: "Wallet signed itself" },
  through_named: { cls: "good", text: "Through named contract" },
  named_then: { cls: "good", text: "Named key signed, replaced since" },
  not_named: { cls: "danger", text: "Someone else" },
  not_checked: { cls: "uncertain", text: "Not checked" },
};

// The check names today's signer, so an admin that changed after an upgrade looks like a mismatch.
// It is not one when a reading Lever published earlier names the address that signed.
export function settleChanged(u, earlier) {
  const upgrades = ((u && u.upgrades) || []).map((x) => {
    if (x.verdict !== "not_named") return x;
    const then = earlier.find((e) => (e.doc.upgrades || []).some((o) => o.contract === x.contract && o.named.some((n) => x.authorized_by.includes(n))));
    return then ? { ...x, verdict: "named_then", then: then.version } : x;
  });
  return { ...u, upgrades };
}

// At most ten versions, spread over the days the check covers, newest first.
const NO_CHECK_UNTIL = "20261226T095758Z";

export function versionsToAsk(anchors, current, days = 8, after = NO_CHECK_UNTIL) {
  const stamp = (v) => Date.parse(v.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z"));
  // the first data versions were published before this check existed
  const list = [...new Set((anchors || []).map((a) => a.version))].filter((v) => v > after && v < current && stamp(current) - stamp(v) <= days * 86400e3).sort().reverse();
  return list.length <= 10 ? list : Array.from({ length: 10 }, (_, i) => list[Math.round((i * (list.length - 1)) / 9)]);
}

export function upgradeSummary(u) {
  const list = (u && u.upgrades) || [];
  const by = (v) => list.filter((x) => x.verdict === v).length;
  const consistent = by("named_authorized") + by("self_authorized") + by("through_named") + by("named_then");
  return {
    total: list.length,
    contracts: new Set(list.map((x) => x.contract)).size,
    named: by("named_authorized"),
    through: by("through_named"),
    self: by("self_authorized"),
    then: by("named_then"),
    checked: list.length - by("not_checked"),
    consistent,
    mismatched: by("not_named"),
    notChecked: by("not_checked"),
    from: u && u.from_ledger,
    to: u && u.to_ledger,
  };
}

// ---------- the directory census (census.json) ----------

// How an upgrade summary splits: only the first kind is a named key seen signing.
export const matchSplit = (s) => [
  s.named && `${s.named} signed by the key Lever names`,
  s.then && `${s.then} signed by the key Lever named in an earlier published reading, before control changed`,
  s.through && `${s.through} through the contract it names`,
  s.self && `${s.self} smart wallets upgrading themselves`,
].filter(Boolean).join(", ");

export function censusCode(e) {
  if (e.code === "stellar_asset") return { cls: "neutral", text: "Stellar asset" };
  if (e.pending) return { cls: "danger", text: "Upgrade scheduled" };
  if (e.replaceable === true) return { cls: "danger", text: e.wait_seconds ? `Replaceable, normally after ${waitText(e.wait_seconds)}` : "Replaceable" };
  if (e.replaceable === false) return { cls: "neutral", text: "Fixed" };
  return { cls: "uncertain", text: "Not read" };
}

const keyCount = (k) => (/^\d+ of \d+$/.test(k) ? `${k} key${k.endsWith(" 1") ? "" : "s"}` : k);

// Who stands behind a contract that signs, in one phrase: its wait, then each way to the keys.
export function behindText(b, depth = 0) {
  if (!b) return "";
  if (b.signers) return `a multisig needing ${b.signers[0]} of ${b.signers[1]} signers`;
  const ways = new Map();
  for (const r of b.roles || []) {
    const who = r.keys === "contract" ? (r.behind && depth < 2 ? behindText(r.behind, depth + 1) : `contract ${short(r.address)}`) : `${short(r.address)} (${keyCount(r.keys)})`;
    // a contract with nobody new behind it adds nothing a reader can use
    if (!who || who === "a contract") continue;
    const w = ways.get(who) || { who, roles: [], skips: false };
    w.roles.push(cap(r.role.toLowerCase()));
    w.skips = w.skips || r.skips_delay;
    ways.set(who, w);
  }
  const wait = b.delay_seconds ? waitText(b.delay_seconds) : "";
  const head = b.kind === "timelock" ? `a timelock${wait ? ` with a ${wait.replace(/s$/, "")} wait` : ""}` : "a contract";
  const list = [...ways.values()].map((w) => `${w.roles.join(" and ")}: ${w.who}${w.skips ? ", which can skip the wait" : ""}`);
  return list.length ? `${head}; ${list.join("; ")}` : head;
}

// "GAV5F…J6VS · 2 of 3 keys", for each address the upgrade simulation asked for.
export function censusSigners(e) {
  const seen = new Map();
  for (const u of e.upgrade || []) for (const n of u.needs || []) seen.set(n.address, n);
  return [...seen.values()].map((n) => `${short(n.address)} · ${n.behind ? behindText(n.behind) : keyCount(n.keys)}`);
}

export function censusSummary(c) {
  const list = (c && c.contracts) || [];
  const projects = (f) => new Set(list.filter(f).map((e) => e.domain || e.name)).size;
  return {
    contracts: list.length,
    projects: projects(() => true),
    replaceable: list.filter((e) => e.replaceable === true).length,
    replaceableProjects: projects((e) => e.replaceable === true),
    oneKey: list.filter(oneKeyAtOnce).length,
    oneKeyProjects: projects(oneKeyAtOnce),
    withWait: list.filter((e) => e.replaceable === true && e.wait_seconds).length,
    notRead: list.filter((e) => e.replaceable == null).length,
  };
}

// One signature is enough for a call that replaced the code there and then: the account's only
// key, or any one of several. Read from the paths, so older data is counted the same way.
export const oneKeyAtOnce = (e) => (e.upgrade || []).some((u) => u.at_once && u.needs.length === 1 && /^1 of \d+$/.test(u.needs[0].keys)) || Boolean(e.one_key);

// A timelock's wait, however deep it sits behind the contract that signs.
const delayBehind = (b, depth = 0) => (!b || depth > 6 ? 0 : b.delay_seconds || Math.max(0, ...(b.roles || []).map((r) => delayBehind(r.behind, depth + 1))));

// Can the code be replaced there and then? "No" only when it cannot be replaced at all.
export function atOnce(e) {
  if (e.replaceable === false || e.code === "stellar_asset") return { cls: "neutral", text: "No" };
  if (e.replaceable !== true) return { cls: "uncertain", text: "Not read" };
  if (oneKeyAtOnce(e)) return { cls: "danger", text: "One key" };
  const paths = e.upgrade || [];
  if (e.pending || e.wait_seconds || paths.some((u) => u.needs.some((n) => delayBehind(n.behind)))) return { cls: "uncertain", text: "Normally after a wait" };
  const now = paths.find((u) => u.at_once);
  if (!now) return { cls: "uncertain", text: "Not confirmed" };
  const [n] = now.needs;
  if (now.needs.some((x) => x.keys === "missing account")) return { cls: "uncertain", text: "Not now: the signer account does not exist" };
  if (now.needs.length !== 1) return { cls: "danger", text: now.needs.length ? `Yes, ${now.needs.length} signers` : "Yes" };
  if (/^\d+ of \d+$/.test(n.keys)) return { cls: "danger", text: `Yes, ${n.keys} keys` };
  return { cls: "danger", text: n.behind && n.behind.signers ? `Yes, ${n.behind.signers[0]} of ${n.behind.signers[1]} signers` : n.address.startsWith("C") ? "Yes, by a contract" : "Not confirmed" };
}

// Who signs, in words; a contract that was not read is never called fixed.
export function upgradeSigner(e) {
  const signers = censusSigners(e);
  if (signers.length) return signers.join("; ");
  if (e.replaceable === false || e.code === "stellar_asset") return "Nobody: the code cannot be replaced";
  if (e.replaceable !== true) return `Not read${e.error ? `: ${e.error}` : ""}`;
  return e.error ? `Not confirmed: ${e.error}` : "No upgrade call could be simulated";
}

// Signers seen replacing code without the usual wait, from the installs behind an emergency switch.
export function waitSkippers(index, reports, keys) {
  const out = new Map();
  for (const g of installFindings(index, reports, keys)) {
    if (g.switch && g.sameTx) out.set(g.account, { day: g.day, protocol: g.protocol, contracts: g.contracts.length });
  }
  return out;
}

// Matches a project name, domain or contract ID, case ignored.
export function censusFilter(list, q) {
  const t = String(q || "").trim().toLowerCase();
  if (!t) return list;
  return list.filter((e) => [e.name, e.domain, e.contract].some((x) => String(x || "").toLowerCase().includes(t)));
}

// ---------- upgrades already scheduled ----------

// Scheduled upgrades from the census, joined by project and signer, soonest first.
export function scheduled(census) {
  const groups = new Map();
  for (const e of (census && census.contracts) || []) {
    if (!e.pending) continue;
    const who = (e.can_cancel || [])[0] || null;
    const k = `${e.domain}|${who ? who.address : ""}`;
    const g = groups.get(k) || { domain: e.domain, who, first: e.pending.ready_at, last: e.pending.ready_at, contracts: [] };
    g.first = Math.min(g.first, e.pending.ready_at);
    g.last = Math.max(g.last, e.pending.ready_at);
    g.contracts.push({ contract: e.contract, name: e.name, ready: e.pending.ready_at, code: e.pending.code, skippable: (e.wait_skip || {}).outcome === "skipped" });
    groups.set(k, g);
  }
  // a contract whose canceller was not read joins its project's group for the same waiting code
  for (const [k, g] of groups) {
    if (g.who) continue;
    const codes = new Set(g.contracts.map((c) => c.code));
    const same = [...groups.values()].filter((o) => o.who && o.domain === g.domain && o.contracts.some((c) => codes.has(c.code)));
    if (same.length !== 1) continue;
    const [to] = same;
    to.first = Math.min(to.first, g.first);
    to.last = Math.max(to.last, g.last);
    to.contracts.push(...g.contracts);
    to.unread = g.contracts.length;
    groups.delete(k);
  }
  return [...groups.values()].sort((a, b) => a.first - b.first);
}

// The largest scheduled upgrade, worded for the reader's clock. Null when nothing is waiting.
// `left` is null once the wait is over: Lever then no longer knows whether the code is live.
export function waitingNow(census, now) {
  const g = scheduled(census).sort((a, b) => b.contracts.length - a.contracts.length)[0];
  if (!g) return null;
  const n = g.contracts.length;
  const minutes = Math.floor((g.first - now) / 60);
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  return {
    domain: g.domain,
    title: `New code is waiting for ${n === 1 ? "a" : n} ${g.domain} contract${n === 1 ? "" : "s"}.`,
    left: minutes < 0 ? null : [d && `${d} d`, (d || h) && `${h} h`, `${m} min`].filter(Boolean).join(" "),
    ready: utcMinute(g.first),
    who: g.who && `${/^1 of/.test(g.who.keys) ? "One signature" : `${g.who.keys} keys`} can still call ${g.unread ? `${n - g.unread} of them` : "it"} off.`,
    skippable: g.contracts.some((c) => c.skippable),
  };
}

export const utcMinute = (unix) => {
  const d = new Date(unix * 1000);
  return `${dayOf(d.toISOString())}, ${d.toISOString().slice(11, 16)} UTC`;
};

// What a full report confirmed about replacing this contract's code: who the simulated calls
// asked for, whether one of them replaced it there and then, and any wait.
export function confirmedUpgrade(report) {
  const fns = ((report || {}).admin_functions || []).filter((f) => f.category === "replace_code" && !/^(revert|cancel|abort|reject|revoke|renounce)_/.test(f.name) && needsSomeone(f));
  const signers = new Map();
  let oneKey = false;
  for (const f of fns) {
    for (const a of f.simulation.needs_auth_from) {
      const addr = a.split(" ")[0];
      const role = activeRoles(report).find((x) => x.address === addr);
      const k = role && role.held_by && role.held_by.kind === "keys" ? role.held_by : null;
      signers.set(addr, k ? keysText(k.needed, k.of) : role ? controlVerdict(role) : "");
      if (f.simulation.replaced_code && f.simulation.needs_auth_from.length === 1 && k && k.needed === 1) oneKey = true;
    }
  }
  if (!signers.size) return null;
  const w = upgradeWait(report);
  return { one_key: oneKey, addresses: [...signers.keys()], signers: [...signers.entries()].map(([a, k]) => `${short(a)}${k ? ` · ${k}` : ""}`).join("; "), wait: w ? waitText(w.seconds) : "" };
}

// Who can pause or restrict a mapped contract, from the simulated calls. Left out: calls that undo a
// pause, emergency modes, which skip a wait, and admins whose account is locked for good.
export function pauseLine(report, on) {
  const calls = (report.admin_functions || []).filter((f) => f.category === "pause" && !/^(un|resume)|emergency/.test(f.name));
  const holder = (a) => activeRoles(report).find((x) => x.address === a.split(" ")[0]);
  const locked = (a) => ((holder(a) || {}).held_by || {}).kind === "locked";
  const named = (a) => {
    const role = holder(a);
    const n = role && finalKeys(role.held_by);
    const k = n ? keysText(n.n, n.of) : role ? controlVerdict(role) : "";
    return `${short(a.split(" ")[0])}${k ? ` · ${k}` : ""}`;
  };
  const groups = new Map();
  const unknown = [];
  for (const f of calls) {
    if (!needsSomeone(f)) { unknown.push(f.name); continue; }
    const callers = f.simulation.callers || [];
    const any = callers.length > 1;
    const who = any ? callers.filter((a) => !locked(a)) : f.simulation.needs_auth_from;
    if (!who.length || (!any && who.some(locked))) continue;
    const text = `${who.length > 1 && any ? "any one of " : ""}${who.map(named).join(any ? ", " : " and ")}`;
    groups.set(text, [...(groups.get(text) || []), f.name]);
  }
  if (groups.size) return `Can pause or restrict it, confirmed by simulation on ${on}: ${[...groups].map(([who, names]) => `${who} (${names.join(", ")})`).join("; ")}`;
  return unknown.length ? `It can be paused or restricted (${unknown.join(", ")}); who can do that was not confirmed` : "";
}

export function dateOf(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function nameOf(d, id) {
  const c = (d.index.contracts || []).find((x) => x.id === id);
  return c ? `${c.protocol} ${c.name}`.trim() : short(id);
}

// What Lever already confirmed about a contract, from the full report or the directory census.
export function knownContract(d, id) {
  const e = ((d.census || {}).contracts || []).find((x) => x.contract === id);
  const mapped = d.reports.has(id);
  if (!e && !mapped) return null;
  const full = mapped ? confirmedUpgrade(d.reports.get(id)) : null;
  const wait = full && full.wait ? full.wait : e && e.wait_seconds ? waitText(e.wait_seconds) : "";
  const off = e && e.pending ? (e.can_cancel || []).map((x) => `${short(x.address)} · ${x.keys}`).join("; ") : "";
  return {
    name: mapped ? nameOf(d, id) : e.name,
    mapped,
    one_key: Boolean((full && full.one_key) || (e && oneKeyAtOnce(e))),
    signers: full ? full.signers : e ? censusSigners(e).join("; ") : "",
    wait,
    skipped: wait ? waitLines(d, e && e.wait_skip ? e : d.reports.get(id), full ? full.addresses : e.upgrade.flatMap((u) => u.needs.map((n) => n.address))) : "",
    wasm: full ? (d.reports.get(id).code || {}).hash : e ? e.wasm : "",
    on: dateOf(e && !full ? d.census.generated : d.index.generated),
    calls_off: off,
    pause: mapped ? pauseLine(d.reports.get(id), dateOf(d.index.generated)) : "",
    skippable: Boolean(wait) && ((e && e.wait_skip) || (mapped && d.reports.get(id).wait_skip) || {}).outcome === "skipped",
  };
}

// Who confirmed upgrades ask for, and what is known about skipping the wait.
export const signerLine = (k) => `Upgrade signer, confirmed by simulation on ${k.on}: ${k.signers}${k.skipped ? `. ${k.skipped}` : ""}`;

// For code that is waiting: who can stop it, and who can make it live sooner.
export const waitingLine = (k) => `Can call it off: ${k.calls_off}${k.skipped ? `. ${k.skipped}` : ""}`;

// What the simulated skip showed, from the census or a full report. Signers come with their keys
// in the census and with their role in a report. Data from before this test gives nothing.
export function skipTest(t) {
  if (!t) return "";
  if (t.outcome === "refused") return t.tried && t.tried.length ? "Lever tried to skip this wait in simulation and was refused" : "";
  if (t.outcome !== "skipped") return "";
  const who = (t.needs || []).map((n) => (typeof n === "string" ? short(n.split(" ")[0]) : `${short(n.address)} (${n.behind ? behindText(n.behind) : keyCount(n.keys)})`));
  const one = t.needs && t.needs.length === 1 && /^1 of \d+$/.test(t.needs[0].keys || "");
  return `${one ? "One key can skip this wait" : "This wait can be skipped"}. In a simulation the code was replaced in one transaction, signed by ${who.join(" and ")}`;
}

// Both lines about a wait: what the simulation showed, then what the history showed.
export const waitLines = (d, e, addresses) => [skipTest(e && e.wait_skip), skippedLine(d, addresses)].filter(Boolean).join(". ");

// "This signer skipped that wait ...", when the history Lever read shows it did.
export function skippedLine(d, addresses) {
  d.skippers = d.skippers || waitSkippers(d.index, d.reports, d.keys);
  const s = addresses.map((a) => d.skippers.get(a)).find(Boolean);
  return s ? `On ${dateOf(s.day)} this signer skipped the wait, in emergency mode, on ${s.contracts === 1 ? "a" : s.contracts} mapped ${s.protocol} contract${s.contracts === 1 ? "" : "s"}` : "";
}
