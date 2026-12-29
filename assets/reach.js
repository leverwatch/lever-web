// Everything one signer has power over, in the contracts Lever has read. No DOM here.

import { short, plural, waitText, activeRoles, finalKeys, keysText, nameOf, confirmedUpgrade } from "./read.js";

const isCall = (f, address) => f.simulation && f.simulation.succeeded && (f.simulation.needs_auth_from || []).some((a) => a.split(" ")[0] === address);

// The contract that must sign, when this signer stands somewhere behind it.
function standsBehind(behind, address, depth = 0) {
  if (!behind || depth > 6) return false;
  return (behind.roles || []).some((r) => r.address === address || standsBehind(r.behind, address, depth + 1));
}

function heldBehind(held, address, depth = 0) {
  if (!held || depth > 6) return false;
  return (held.inner || []).some((x) => x.address === address || heldBehind(x.held_by, address, depth + 1));
}

const withOthers = (needs, address) => {
  const others = needs.filter((n) => n.address !== address);
  return others.length ? `, together with ${others.map((n) => short(n.address)).join(" and ")}` : "";
};

const skipPower = (needs, address) => ({ text: `Can skip the wait and replace the code in one transaction${withOthers(needs, address)}`, alone: needs.length === 1, now: true });

// What the directory pass showed for one contract. `alone` means no other address has to sign.
function directoryPowers(e, address) {
  const out = [];
  const wait = waitText(e.wait_seconds);
  for (const u of e.upgrade || []) {
    const needs = u.needs || [];
    const alone = needs.length === 1;
    const does = u.at_once ? "replace the code at once" : wait ? `start an upgrade, which normally waits ${wait}` : `call ${u.function}`;
    if (needs.some((n) => n.address === address)) out.push({ text: `Can ${does}${withOthers(needs, address)}`, alone, now: u.at_once });
    else {
      const via = needs.find((n) => standsBehind(n.behind, address));
      if (via) out.push({ text: `Stands behind ${short(via.address)}, which can ${does}`, alone: false, now: false });
    }
  }
  const skip = e.wait_skip && e.wait_skip.outcome === "skipped" ? e.wait_skip.needs || [] : [];
  if (skip.some((n) => n.address === address)) out.push(skipPower(skip, address));
  if ((e.can_cancel || []).some((n) => n.address === address)) out.push({ text: "Can call off the upgrade that is waiting", alone: e.can_cancel.length === 1, now: false });
  return out;
}

// What a full report adds: the role it holds and the calls simulation confirmed it signs for.
function reportPowers(r, address) {
  const out = [];
  const roles = activeRoles(r).filter((x) => x.address === address);
  if (roles.length) out.push({ text: `Holds ${roles.map((x) => x.path).join(", ")}`, alone: false, now: false });
  const calls = (r.admin_functions || []).filter((f) => isCall(f, address));
  const alone = calls.filter((f) => f.simulation.needs_auth_from.length === 1);
  if (alone.length) out.push({ text: `Can call ${alone.map((f) => f.name).join(", ")}`, alone: true, now: alone.some((f) => f.simulation.replaced_code) });
  if (calls.length > alone.length) out.push({ text: `Must also sign ${calls.filter((f) => !alone.includes(f)).map((f) => f.name).join(", ")}`, alone: false, now: false });
  const skip = r.wait_skip && r.wait_skip.outcome === "skipped" ? r.wait_skip.needs.map((n) => ({ address: n.split(" ")[0] })) : [];
  if (skip.some((n) => n.address === address)) out.push(skipPower(skip, address));
  const via = activeRoles(r).filter((x) => x.address !== address && heldBehind(x.held_by, address));
  if (via.length) out.push({ text: `Stands behind ${via.map((x) => `${x.path} (${short(x.address)})`).join(", ")}`, alone: false, now: false });
  return out;
}

// A contract's project: its domain in the directory, or that of a sibling Lever maps under the same
// protocol, so one project is never counted twice.
function projects(d) {
  const domain = new Map(((d.census || {}).contracts || []).map((e) => [e.contract, e.domain || ""]));
  const mapped = d.index.contracts || [];
  const protocol = new Map(mapped.map((c) => [c.id, c.protocol]));
  const known = new Map(mapped.filter((c) => domain.get(c.id)).map((c) => [c.protocol, domain.get(c.id)]));
  return (id) => domain.get(id) || known.get(protocol.get(id)) || protocol.get(id) || "";
}

export function reachOf(d, address) {
  const rows = new Map();
  const domainOf = projects(d);
  const add = (id, name, mapped, powers) => {
    if (!powers.length) return;
    const x = rows.get(id) || { id, name, domain: domainOf(id), mapped, powers: [] };
    // a contract can be in both the directory and the register; say each power once
    x.powers.push(...powers.filter((p) => !x.powers.some((y) => y.text === p.text)));
    rows.set(id, x);
  };
  for (const r of d.reports.values()) add(r.contract, nameOf(d, r.contract), true, reportPowers(r, address));
  for (const e of (d.census || {}).contracts || []) add(e.contract, e.name || short(e.contract), d.reports.has(e.contract), directoryPowers(e, address));
  const contracts = [...rows.values()].map((x) => ({ ...x, now: x.powers.some((p) => p.alone && p.now) }))
    .sort((a, b) => Number(b.now) - Number(a.now) || Number(b.mapped) - Number(a.mapped) || (a.name < b.name ? -1 : 1));
  return { address, contracts, now: contracts.filter((x) => x.now).length, projects: new Set(contracts.map((x) => x.domain || x.name)).size, keys: keysOf(d, address) };
}

// "1 of 1 key", as Lever last read it; empty for a contract or an account it did not read.
export function keysOf(d, address) {
  for (const e of (d.census || {}).contracts || []) {
    const needs = [...(e.upgrade || []).flatMap((u) => u.needs || []), ...((e.wait_skip || {}).needs || []), ...(e.can_cancel || [])];
    const m = /^(\d+) of (\d+)$/.exec((needs.find((n) => n.address === address) || {}).keys || "");
    if (m) return keysText(Number(m[1]), Number(m[2]));
  }
  for (const r of d.reports.values()) {
    const role = activeRoles(r).find((x) => x.address === address);
    const k = role && role.held_by && role.held_by.kind === "keys" ? finalKeys(role.held_by) : null;
    if (k) return keysText(k.n, k.of);
  }
  return "";
}

export function reachSummary(x) {
  if (!x.contracts.length) return "Lever has seen no power for this address in the contracts it has read.";
  const all = `This address has a part in changing ${plural(x.contracts.length, "contract")}${x.projects > 1 ? ` across ${x.projects} projects` : ""}.`;
  return x.now ? `${all} It can replace the code of ${x.now === x.contracts.length ? (x.now === 1 ? "it" : "all of them") : x.now} at once, with no other address.` : all;
}

// Signers of the directory's upgrades, by how many contracts each has a part in.
export function widest(d, n = 12) {
  const seen = new Map();
  for (const e of (d.census || {}).contracts || []) {
    const needs = [...(e.upgrade || []).flatMap((u) => u.needs || []), ...(e.wait_skip && e.wait_skip.outcome === "skipped" ? e.wait_skip.needs || [] : [])];
    for (const a of new Set(needs.map((x) => x.address))) seen.set(a, (seen.get(a) || 0) + 1);
  }
  return [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2 * n).map(([a]) => reachOf(d, a))
    .sort((a, b) => b.contracts.length - a.contracts.length || b.now - a.now).slice(0, n);
}

// Contracts of one project with exactly the same powers read as one row.
export function grouped(contracts) {
  const groups = new Map();
  for (const x of contracts) {
    const k = x.mapped ? x.id : `${x.domain}|${x.powers.map((p) => p.text).join("|")}`;
    groups.set(k, [...(groups.get(k) || []), x]);
  }
  return [...groups.values()].map((list) => ({ ...list[0], count: list.length }));
}

// Addresses the simulated upgrade of one contract asked for, in the directory pass or its report.
export function upgradeSigners(d, id) {
  const e = ((d.census || {}).contracts || []).find((x) => x.contract === id);
  const needs = e ? [...(e.upgrade || []).flatMap((u) => u.needs || []), ...(e.wait_skip && e.wait_skip.outcome === "skipped" ? e.wait_skip.needs || [] : []), ...(e.pending ? e.can_cancel || [] : [])].map((n) => n.address) : [];
  const full = d.reports.has(id) ? confirmedUpgrade(d.reports.get(id)) : null;
  return [...new Set([...needs, ...(full ? full.addresses : [])])];
}
