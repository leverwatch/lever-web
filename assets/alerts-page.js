// The Alerts page: watcher runs, changes, privileged calls, checked upgrades and the anchored record.

import {
  short, plural, runVerdict, CHANGE_KINDS, trackRecord, explorerTx, explorerMainnetTx, CALL_KIND, historyOf,
  installedBy, historySplit, groupedOf, rolesSummary, upgradeSummary, UPGRADE_VERDICT, matchSplit, dateOf,
  nameOf,
} from "./read.js";
import { h, fmt, status, badge, pad2 } from "./dom.js";

export function runRow(x, number) {
  const v = runVerdict(x);
  return h("div", { class: "event" },
    h("time", { datetime: x.time }, dateOf(x.time).toUpperCase(), h("br"), `RUN ${pad2(number)}`),
    h("div", {}, h("strong", {}, v.headline), h("div", { class: "muted tiny" }, `${v.detail} · ledger ${fmt(x.ledger)}`)),
    badge(v.badge));
}

function recordPanel(d) {
  const t = trackRecord(d.anchors, d.runs);
  return h("section", { class: "panel", id: "record", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "Track record / anchored on Stellar testnet"),
    h("h2", { class: "panel-title" }, t.anchored ? `${plural(t.anchored, "snapshot")} anchored.` : "No snapshot anchored yet."),
    h("p", { class: "summary", style: "margin-top:0" }, "Since 22 Dec 2026, each scheduled watcher run publishes a new data version and records the SHA-256 of its file list (SHA256SUMS) in the Lever registry contract on Stellar testnet; a version whose anchor fails is not shown. Anyone can recheck every file against its transaction, with no account and no keys: node scripts/verify.mjs"),
    t.list.map((a) => h("div", { class: "event", style: "grid-template-columns:1fr auto" },
      h("div", {}, h("strong", {}, `Data version ${a.version}`), h("div", { class: "muted tiny" }, `SHA256SUMS ${a.sha256.slice(0, 16)}… · last watcher run at mainnet ledger ${fmt(a.data_ledger)} · anchored ${dateOf(a.time)}`)),
      h("a", { class: "status good", href: explorerTx(a.tx), rel: "noopener", target: "_blank" }, `Tx ${short(a.tx)} ↗`))));
}

// Privileged-looking calls found in the role accounts' history: past events, not watcher catches.
function historyPanel(d) {
  if (!d.keys) return null;
  const { power, grouped } = historySplit(historyOf(d.keys), groupedOf(d.keys));
  const accounts = (d.keys.accounts || []).filter((e) => e.activity);
  const unread = (d.keys.accounts || []).filter((e) => e.error);
  const partial = accounts.filter((e) => !e.activity.complete);
  const days = accounts[0] ? accounts[0].activity.history_days : 90;
  const roleText = (x) => rolesSummary(x.roles, (id) => nameOf(d, id));
  // the install of the running code is marked on the call that installed it; a commit naming it says so
  const installs = new Map();
  for (const id of d.reports.keys()) {
    const up = installedBy(d.keys, d.reports.get(id));
    if (up) installs.set(id, up);
  }
  const mark = (x) => {
    const up = installs.get(x.contract);
    if (!up || x.category !== "replace_code") return null;
    if (up.tx === x.tx && (up.steps === 1 || up.function.endsWith(x.function))) return "installed the code running now";
    const r = d.reports.get(x.contract);
    return x.code_hash && r.code && r.code.hash === x.code_hash ? "named the code running now" : null;
  };
  return h("section", { class: "panel", id: "history", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "History / found in Horizon, not caught by the watcher"),
    h("h2", { class: "panel-title" }, power.length ? `${plural(power.length, "code, control or fund call")} on mapped contracts in ${days} days.` : `No code, control or fund calls on mapped contracts in ${days} days.`),
    h("p", { class: "summary", style: "margin-top:0" }, `Every account that holds a role in a mapped contract (${plural(accounts.length, "account")} read${unread.length ? `, ${unread.length} could not be read` : ""}), and the calls it sent whose function name looks privileged, the same test used to list admin functions, including calls made from inside a batch. A name is a strong hint, not proof of what a call changed; each row links to its mainnet transaction. Calls on contracts Lever does not map, and pause and settings calls, are grouped below. Calls an admin authorized inside someone else's transaction do not appear.${partial.length ? ` ${plural(partial.length, "account")} sent so much that the read stopped at its page limit before ${days} days.` : ""}`),
    power.map((x) => h("div", { class: "event", style: "grid-template-columns:auto 1fr auto" },
      h("time", { datetime: x.time }, dateOf(x.time).toUpperCase()),
      h("div", {}, h("strong", { class: "mono" }, x.function), ` on ${nameOf(d, x.contract)}`,
        mark(x) ? h("span", { class: "status danger", style: "margin-left:8px" }, mark(x)) : null,
        h("div", { class: "muted tiny" }, `${CALL_KIND[x.category] || x.category}${x.via ? ` · inside a ${x.via} call` : ""} · sent by ${short(x.account)}, which holds ${roleText(x)}`)),
      h("a", { class: "status neutral", href: explorerMainnetTx(x.tx), rel: "noopener", target: "_blank" }, `Tx ${short(x.tx)} ↗`))),
    grouped.length ? [
      h("div", { class: "eyebrow", style: "margin-top:22px" }, `Other privileged calls · ${fmt(grouped.reduce((n, g) => n + g.count, 0))}, grouped by function (pause and settings calls, calls on contracts Lever does not map, and routine repeats)`),
      grouped.map((g) => h("div", { class: "event", style: "grid-template-columns:auto 1fr" },
        h("time", {}, `× ${fmt(g.count)}`),
        h("div", {}, h("strong", { class: "mono" }, g.function), h("div", { class: "muted tiny" }, `${CALL_KIND[g.category] || g.category} · ${plural(g.contracts, "contract")}${g.via ? ` · inside ${g.via} calls` : ""} · last on ${dateOf(g.latest)} · sent by ${short(g.account)}, which holds ${roleText(g)}`))))] : null);
}

// Every code upgrade the RPC still keeps, and whether its authorization matches who Lever names.
function upgradesPanel(d) {
  if (!d.upgrades) return null;
  const s = upgradeSummary(d.upgrades);
  const list = d.upgrades.upgrades || [];
  return h("section", { class: "panel", id: "upgrades", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "Checked against real upgrades / every code replacement on mainnet the RPC keeps"),
    h("h2", { class: "panel-title" }, s.checked ? `${s.consistent} of ${s.checked} upgrades matched who Lever names${s.then ? ", or named at the time" : ""}.` : "No upgrade could be checked."),
    h("p", { class: "summary", style: "margin-top:0" }, `${plural(s.total, "code upgrade")} in ${plural(s.contracts, "contract")}, ledgers ${fmt(s.from)} to ${fmt(s.to)} (public RPC keeps about 7 days). For each one Lever read the transaction's own authorization entries and compared them with the signer its simulation names for that contract's upgrade function today: the named key signed it, the contract (a smart wallet) authorized itself, or the transaction went through the contract Lever names, such as a governance vote. ${s.consistent ? `The matches: ${matchSplit(s)}. ` : ""}${s.notChecked ? `${plural(s.notChecked, "upgrade")} could not be checked because Lever named no signer. ` : ""}If the signer has changed since an upgrade, Lever's own earlier published readings are compared instead.`),
    list.map((x) => h("div", { class: "event", style: "grid-template-columns:auto 1fr auto auto" },
      h("time", {}, `L ${fmt(x.ledger)}`),
      h("div", {}, h("span", { class: "mono" }, d.reports.has(x.contract) ? nameOf(d, x.contract) : short(x.contract)),
        h("div", { class: "muted tiny" }, `authorized by ${x.authorized_by.length ? x.authorized_by.map(short).join(", ") : "nobody read"} · Lever names ${x.named.length ? x.named.map(short).join(", ") : "nobody"}${x.then ? ` now, and named the one that signed on ${dateOf(`${x.then.slice(0, 4)}-${x.then.slice(4, 6)}-${x.then.slice(6, 8)}`)}` : ""}${x.note ? ` · ${x.note}` : ""}`)),
      badge(UPGRADE_VERDICT[x.verdict] || { cls: "uncertain", text: x.verdict }),
      h("a", { class: "status neutral", href: explorerMainnetTx(x.tx), rel: "noopener", target: "_blank" }, `Tx ${short(x.tx)} ↗`))));
}

export function alertsPage(d) {
  const runs = Array.isArray(d.runs) ? d.runs : [];
  const all = Array.isArray(d.alerts) ? d.alerts : [];
  const changes = all.filter((a) => CHANGE_KINDS.includes(a.kind));
  const unreadable = all.filter((a) => a.kind === "unreadable");
  const compared = runs.filter((x) => x.compared > 0).length;
  const last = runs[0];
  const stat = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, n), h("span", {}, label));
  const alertRow = (a, cls) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `${short(a.contract)}: ${a.detail}`), h("div", { class: "muted tiny" }, `ledger ${fmt(a.ledger)}${a.tx ? ` · transaction ${short(a.tx)}` : ""}`)), status(cls, (a.kind || "").replace(/_/g, " ")));
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / ALERTS"), h("div", { class: "eyebrow" }, "Watcher activity"), h("h1", { class: "h1" }, "Change leaves", h("br"), "a ", h("span", { class: "serif" }, "trace.")),
        h("p", { class: "lead" }, "The watcher reads every contract's code, roles and pause switches, and listens for code-upgrade events. It records only what it saw on the runs listed here."),
        (d.index.watch_files || []).includes("alerts.atom") ? h("p", { class: "tiny", style: "margin-top:12px" }, h("a", { class: "proof-link", href: "alerts.atom" }, "Subscribe to alerts (Atom feed) ↗"), h("span", { class: "muted" }, " · any feed reader; a new entry appears when the watcher records a change")) : null),
      h("div", {}, last ? status("neutral", `Last run · ${dateOf(last.time)}`) : status("uncertain", "No runs published"))),
    h("section", { class: "stats stats4" }, stat(pad2(runs.length), "Runs published"), stat(last ? pad2(last.contracts) : "00", "Contracts in the last run"), stat(pad2(changes.length), "Changes recorded", changes.length > 0), stat(last ? fmt(last.ledger) : "–", "Ledger of the last run")),
    h("div", { class: "layout2", style: "margin-bottom:18px" },
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Recorded changes"),
        changes.length
          ? changes.map((a) => alertRow(a, "danger"))
          : h("div", { class: "empty", style: "padding:28px 0" }, h("h3", {}, "No changes recorded."), h("p", { class: "muted tiny" }, compared ? `Across ${plural(compared, "run")} compared with an earlier snapshot, no code, role or switch changed.` : runs.length ? "Only a first snapshot has been taken, so nothing has been compared yet." : "No watcher run has been published yet.")),
        unreadable.length ? [h("div", { class: "eyebrow", style: "margin-top:16px" }, "Could not be read"), unreadable.map((a) => alertRow(a, "uncertain"))] : null),
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Example only · not observed"),
        h("h2", { class: "panel-title" }, "An alert will look like this."),
        h("div", { class: "example" }, h("div", { class: "tag" }, "Example · code replaced"), h("p", { style: "margin:8px 0 0" }, "Contract C… : code changed from wasm <old hash> to wasm <new hash>, seen in an executable_update event"), h("p", { class: "muted tiny" }, "ledger and transaction hash appear here")),
        h("p", { class: "summary" }, "A format example. It does not describe anything that happened."))),
    historyPanel(d),
    upgradesPanel(d),
    recordPanel(d),
    h("section", { class: "panel", id: "runs", style: "margin-bottom:55px" },
      h("div", { class: "eyebrow" }, "Published runs"),
      runs.length ? runs.map((x, i) => runRow(x, runs.length - i)) : h("p", { class: "summary" }, "No runs yet.")),
  ];
}
