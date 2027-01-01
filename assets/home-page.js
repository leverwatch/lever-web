// The home page: what is waiting now, the record so far and the contract register.

import {
  short, plural, keysText, activeRoles, primaryRole, controlText, codeLabel, pauseLabel, freezeLabel, statsOf,
  headlineFinding, runsSummary, trackRecord, explorerTx, explorerMainnetTx, activityOf, activityLine, historyOf,
  installedBy, historySplit, upgradeSummary, censusSummary, utcMinute, matchSplit, dateOf, nameOf, waitingNow,
} from "./read.js";
import { h, explorerAccount, fmt, status, badge, pad2, idLine } from "./dom.js";
import { forecastCard } from "./forecast-page.js";
import { earlyCard } from "./early-page.js";
import { runRow } from "./alerts-page.js";
import { findingsSection, moneySection } from "./findings.js";
import { guardSection, exitSection } from "./testnet-tests.js";
import { lookupForm } from "./lookup.js";

function stats(d) {
  const s = statsOf(d.reports.values());
  const cell = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, pad2(n)), h("span", {}, label));
  return h("section", { class: "stats stats4", "aria-label": "Summary" },
    cell(s.replaceable, "Code can be replaced", true), cell(s.oneKey, "Contracts with a 1-key role"),
    cell(s.locked, "Admins nobody can sign for", true), cell(s.signedCalls, "Admin calls whose signer simulation confirmed"));
}

// The largest upgrade waiting on mainnet now, with the time left before it can go live.
function waitingBanner(d) {
  const read = () => waitingNow(d.census, Date.now() / 1000);
  const w = read();
  if (!w) return null;
  const clock = h("b", { class: "waiting-left" });
  const tick = () => {
    const now = read();
    clock.textContent = now.left ? `Can go live in ${now.left}` : "Its wait is over: it may be live already";
  };
  tick();
  setInterval(tick, 30_000);
  return h("section", { class: "finding-card waiting", "aria-label": "New code waiting now" },
    h("div", { class: "eyebrow" }, `Happening now · read ${utcMinute(Date.parse(d.census.generated) / 1000)}`),
    h("h2", { class: "panel-title" }, w.title),
    h("p", {}, clock, ` (${w.ready}).`, w.who ? ` ${w.who}` : "", w.skippable ? " The wait can also be skipped: Lever did it in a simulation." : ""),
    h("div", { class: "finding-links" },
      h("a", { class: "proof-link", href: `directory.html?q=${encodeURIComponent(w.domain)}` }, "See the contracts and who signs ↗"),
      h("a", { class: "proof-link", href: "sign.html" }, "See what it changes for a swap ↗")));
}

// What the product has already done, each part linked to where it can be checked.
function recordBar(d) {
  const t = trackRecord(d.anchors, d.runs);
  if (!t.anchored && !t.runs) return null;
  const item = (n, label, href) => h("div", { class: "record-item" }, h("b", {}, typeof n === "number" ? fmt(n) : n), href ? h("a", { href }, label) : h("span", {}, label));
  return h("section", { class: "record", "aria-label": "What it has done so far" },
    h("div", { class: "eyebrow" }, "What it has done so far"),
    h("div", { class: "record-items" },
      item(t.anchored, `snapshot${t.anchored === 1 ? "" : "s"} anchored on Stellar testnet`, "alerts.html#record"),
      item(t.runs, `watcher run${t.runs === 1 ? "" : "s"} published`, "alerts.html#runs"),
      item(d.reports.size, "contracts mapped from mainnet", "#register"),
      d.census ? item(censusSummary(d.census).contracts, `directory contracts from ${censusSummary(d.census).projects} projects checked for upgrade powers`, "directory.html") : null,
      d.upgrades && upgradeSummary(d.upgrades).checked ? item(`${upgradeSummary(d.upgrades).consistent}/${upgradeSummary(d.upgrades).checked}`, `mainnet upgrades Lever could check in the last 7 days matched: ${matchSplit(upgradeSummary(d.upgrades))}`, "alerts.html#upgrades") : null,
      d.keys ? item(historySplit(historyOf(d.keys)).power.length, "code, control and fund calls on mapped contracts by their role accounts in 90 days", "alerts.html#history") : null,
      t.latest ? h("a", { class: "record-proof", href: explorerTx(t.latest.tx), rel: "noopener", target: "_blank" }, `Latest anchor · ${short(t.latest.tx)} ↗`) : null));
}

// How the headline key is used, with its newest transaction one click away.
function heroActivity(d, f) {
  const e = activityOf(d.keys, f.role.address);
  const line = activityLine(e);
  if (!line) return null;
  const up = installedBy(d.keys, d.reports.get(f.id));
  const last = e.activity && e.activity.last_sent;
  const link = (tx, text) => h("a", { class: "proof-link", href: explorerMainnetTx(tx), rel: "noopener", target: "_blank" }, text);
  return h("div", { class: "finding-activity" },
    up && up.account === f.role.address ? h("p", {}, `On ${dateOf(up.time)} that key used it: its ${up.function} call installed the code running now. `, link(up.tx, "See the upgrade ↗")) : null,
    h("p", {}, line.replace(/^It /, "That key "), last ? [" ", link(last.tx, "See that transaction ↗")] : null));
}

export function register(d) {
  const f = headlineFinding(d.index.contracts, d.reports);
  const right = f
    ? h("aside", { class: "hero-right" },
        h("div", { class: "finding-kicker" }, `MAINNET FINDING · ${nameOf(d, f.id).toUpperCase()}`),
        h("div", { class: "finding-number" }, `${f.k.n} `, h("span", { class: "red" }, "key.")),
        h("div", { class: "finding-copy" }, `One signature can replace the ${nameOf(d, f.id)}'s code. Its ${f.fn} call was simulated on mainnet and asked only for ${f.role.path}.`),
        heroActivity(d, f),
        h("div", { class: "evidence-line" }, h("span", {}, f.role.path.toUpperCase()), h("span", {}, keysText(f.k.n, f.k.of).toUpperCase())),
        h("div", { class: "evidence-line", style: "margin-top:0" }, h("span", {}, "SIMULATED ON MAINNET"), h("span", {}, `LEDGER ${fmt(f.ledger)}`)),
        h("div", { class: "finding-actions" },
          h("a", { class: "btn outline", href: `contract.html?id=${f.id}` }, "SEE THE EVIDENCE"),
          h("a", { class: "proof-link", href: explorerAccount(f.role.address), rel: "noopener", target: "_blank" }, "Check the signer on StellarChain ↗")))
    : null;

  const rows = (d.index.contracts || []).map((c) => {
    const r = d.reports.get(c.id);
    const label = h("div", {}, h("div", { class: "protocol" }, r ? h("a", { class: "protocol-link", href: `contract.html?id=${c.id}` }, `${c.protocol} ${c.name} `, h("span", { "aria-hidden": "true" }, "↗")) : `${c.protocol} ${c.name}`), idLine(c.id));
    if (!r) {
      return h("div", { class: "rrow" }, label, h("div", { "data-label": "Code" }, status("uncertain", "Not read")), h("div", { class: "owner", "data-label": "Control" }, c.error ? `Not read: ${c.error}` : "Not read"), h("div", {}), h("div", {}));
    }
    const role = primaryRole(r);
    const others = activeRoles(r).length - (role ? 1 : 0);
    const control = controlText(role) + (others > 0 ? ` · +${others} more role${others === 1 ? "" : "s"}` : "");
    return h("div", { class: "rrow" }, label,
      h("div", { "data-label": "Code" }, badge(codeLabel(r))),
      h("div", { class: "owner", "data-label": "Control" }, control),
      h("div", { "data-label": "Pause" }, badge(pauseLabel(r))),
      h("div", { "data-label": "Issuer freeze" }, badge(freezeLabel(r))));
  });

  const runs = Array.isArray(d.runs) ? d.runs : [];
  const watcher = h("section", { class: "bottomgrid" },
    h("div", {},
      h("div", { class: "eyebrow" }, "03 / Watcher log"),
      runs.length ? h("h2", {}, `${plural(runs.length, "run")} published.`, h("br"), h("span", { class: "serif" }, runsSummary(runs))) : h("h2", {}, "No watcher runs published yet."),
      runs.slice(0, 4).map((x, i) => runRow(x, runs.length - i))),
    h("aside", { class: "coverage" },
      h("div", { class: "eyebrow" }, "Monitoring status"),
      h("h3", {}, "Snapshots, not surveillance."),
      h("p", {}, runs.length ? `The last watcher run was on ${dateOf(runs[0].time)}. Lever shows only the runs it has published and claims nothing between them.` : "No watcher run has been published with this data."),
      h("div", { class: "mono" }, runs.length ? `LAST RUN · ${dateOf(runs[0].time).toUpperCase()}` : "NO RUNS")));

  return [
    waitingBanner(d),
    forecastCard(),
    h("section", { class: "hero" },
      h("div", {},
        h("div", { class: "eyebrow" }, `01 / Stellar authority register · ${d.reports.size} contracts mapped`),
        h("h1", { class: "h1" }, "Who holds the", h("br"), h("span", { class: "serif" }, "switch?")),
        h("p", { class: "lead" }, "See who can change, pause or drain a Stellar contract, or freeze the funds it holds, before you trust it with money. Every answer comes from the chain, with the evidence attached."),
        lookupForm(d)),
      right),
    earlyCard(),
    recordBar(d),
    stats(d),
    findingsSection(d),
    guardSection(),
    exitSection(),
    moneySection(d),
    h("section", { id: "register" },
      h("div", { class: "sectiontop" },
        h("div", {}, h("div", { class: "eyebrow" }, "02 / Contract register"), h("h2", {}, "Authority, at a glance.")),
        h("p", {}, `Read from Stellar ${d.index.network}; published ${dateOf(d.index.generated)}. Select a contract to inspect its evidence.`)),
      h("div", { class: "register" }, h("div", { class: "thead", "aria-hidden": "true" }, h("span", {}, "Protocol / contract"), h("span", {}, "Code"), h("span", {}, "Who controls it"), h("span", {}, "Pause"), h("span", {}, "Issuer freeze")), rows)),
    watcher,
  ];
}
