// Findings computed from the published data, and the contracts that hold money.

import {
  short, cap, keysText, activeRoles, primaryRole, finalKeys, controlText, codeLabel, pauseLabel,
  explorerMainnetTx, installFindings, priced, moneyRows, heldElsewhere, waitText, upgradeWait, scheduled,
  utcMinute, dateOf, nameOf,
} from "./read.js";
import { h, fmt, badge, idLine } from "./dom.js";

// Who an account is, in the terms of the mapped contracts: its roles and how many keys sign for it.
function whoIs(d, account) {
  const e = (((d.keys || {}).accounts) || []).find((x) => x.account === account);
  const roles = ((e && e.roles) || []).filter((r) => !r.pending);
  let keys = null;
  for (const r of d.reports.values()) {
    const role = activeRoles(r).find((x) => x.address === account);
    const k = role && finalKeys(role.held_by);
    if (k) { keys = keysText(k.n, k.of); break; }
  }
  const role = roles[0] ? `the ${roles[0].path}` : short(account);
  return `${role}${keys ? ` (${keys})` : ""}`;
}

const utcTime = (iso) => `${iso.slice(11, 16)} UTC`;
const txLink = (tx, text) => h("a", { class: "proof-link", href: explorerMainnetTx(tx), rel: "noopener", target: "_blank" }, text);

// Sharp, checkable findings computed from the published data, each with its transactions.
export function findingsSection(d) {
  if (!d.keys && !d.census) return null;
  const cards = [];
  for (const g of installFindings(d.index, d.reports, d.keys)) {
    const names = g.contracts.map((c) => c.name);
    const what = g.contracts.length === 1 ? `the ${g.protocol} ${names[0]}` : `${g.contracts.length} mapped ${g.protocol} contracts`;
    // each contract has its own switch; the card states the span and links every distinct transaction
    const uniq = (rows) => [...new Map(rows.filter(Boolean).map((x) => [x.tx, x])).values()].sort((a, b) => (a.time < b.time ? -1 : 1));
    const ons = g.switch ? uniq(g.contracts.map((c) => c.switch && c.switch.on)) : [];
    const offs = g.switch ? uniq(g.contracts.map((c) => c.switch && c.switch.off)) : [];
    const allOff = g.contracts.every((c) => c.switch && c.switch.off);
    const span = (rows) => (rows.length > 1 ? `between ${utcTime(rows[0].time)} and ${utcTime(rows[rows.length - 1].time)}` : `at ${utcTime(rows[0].time)}`);
    const body = g.switch
      ? [`${cap(whoIs(d, g.switch.on.account))} turned emergency mode on for ${g.contracts.length === 1 ? "it" : "them"} ${span(ons)}. ${cap(whoIs(d, g.account))} then replaced the code of ${what}`,
         g.sameTx ? ", committing and applying each upgrade in the same transaction, so no waiting time applied" : "",
         (() => {
           const w = g.contracts.map((c) => upgradeWait(d.reports.get(c.id))).find(Boolean);
           return w ? ` (simulating ${w.function} today shows a normal wait of ${waitText(w.seconds)})` : "";
         })(),
         `. ${allOff ? `Emergency mode was turned off again after each upgrade, ${offs.length > 1 ? `by ${utcTime(offs[offs.length - 1].time)}` : `at ${utcTime(offs[0].time)}`}.` : "For some of them emergency mode was still on in the history read."} The code they installed is the code running now.`].join("")
      : `${cap(whoIs(d, g.account))} replaced the code of ${what} with ${g.contracts.length === 1 ? "one call" : "these calls"}; the Wasm hash it named is the code running now.`;
    cards.push(h("div", { class: "finding-card" },
      h("div", { class: "eyebrow" }, `${g.protocol} · ${dateOf(g.day)}`),
      h("p", {}, body),
      h("div", { class: "finding-links" },
        ons.map((x) => txLink(x.tx, `Emergency on ${utcTime(x.time)} ↗`)),
        g.contracts.map((c) => txLink(c.tx, `${c.name} ↗`)),
        offs.map((x) => txLink(x.tx, `Emergency off ${utcTime(x.time)} ↗`)))));
  }
  // new code already scheduled: worded against the time the census was read, not the reader's clock
  const readAt = d.census ? Date.parse(d.census.generated) / 1000 : 0;
  for (const g of scheduled(d.census)) {
    const n = g.contracts.length;
    const which = n === 1 ? `the ${g.contracts[0].name} contract (${g.domain})` : `${n} ${g.domain} contracts`;
    const when = g.first - (g.first % 60) === g.last - (g.last % 60) ? utcMinute(g.first) : `${utcMinute(g.first)} to ${utcMinute(g.last)}`;
    const names = [...new Set(g.contracts.map((c) => c.name))].slice(0, 4).join(", ");
    cards.unshift(h("div", { class: "finding-card" },
      h("div", { class: "eyebrow" }, `${g.domain} · scheduled upgrade`),
      h("p", {}, `When Lever read ${n === 1 ? "it" : "them"} on ${utcMinute(readAt)}, ${which} had new code scheduled, ${g.last > readAt ? "ready to be put in place from" : "ready since"} ${when}.${g.who ? ` ${short(g.who.address)} (${/^\d+ of \d+$/.test(g.who.keys) ? `${g.who.keys} key${g.who.keys.endsWith(" 1") ? "" : "s"}` : g.who.keys}) can call ${g.unread ? `${n - g.unread} of them` : "it"} off.` : ""}`),
      h("p", { class: "muted tiny" }, names),
      h("div", { class: "finding-links" }, h("a", { class: "proof-link", href: `directory.html?q=${encodeURIComponent(g.domain)}` }, "See the contracts ↗"))));
  }
  // a contract one key can replace, which itself holds a role elsewhere
  for (const c of d.index.contracts || []) {
    const r = d.reports.get(c.id);
    if (!r || !(r.code || {}).can_replace_own_code) continue;
    const k = finalKeys((primaryRole(r) || {}).held_by || {});
    const also = heldElsewhere(d.reports, c.id);
    if (!k || k.n !== 1 || !also.length) continue;
    cards.push(h("div", { class: "finding-card" },
      h("div", { class: "eyebrow" }, `${c.protocol} · read now`),
      h("p", {}, `One key can replace the code of the ${c.protocol} ${c.name}, which is ${also.map((x) => `the ${x.path} of ${nameOf(d, x.contract)}`).join(" and ")}. Whoever holds that key can change what that contract does too.`),
      h("div", { class: "finding-links" }, h("a", { class: "proof-link", href: `contract.html?id=${c.id}` }, "See the evidence ↗"))));
  }
  if (!cards.length) return null;
  return h("section", { id: "findings", style: "margin-bottom:56px" },
    h("div", { class: "sectiontop" },
      h("div", {}, h("div", { class: "eyebrow" }, "What Lever found on mainnet"), h("h2", {}, "Keys that were used, and keys that could be.")),
      h("p", {}, "Computed from the published data on every run: role accounts' history from Horizon, matched to the code each contract runs now. Each finding links to its evidence.")),
    h("div", { class: "finding-grid" }, cards));
}

// The contracts that hold money, and who could change, pause or replace them.
export function moneySection(d) {
  const rows = moneyRows(d.values);
  if (!rows.length) return null;
  const o = d.values.oracle || {};
  const total = rows.reduce((n, r) => n + r.total, 0);
  const priceTime = rows.flatMap((r) => r.priced).map((x) => x.price && x.price.timestamp).filter(Boolean).sort().pop();
  const oracleReport = d.reports.get(o.contract);
  return h("section", { id: "money", style: "margin-bottom:56px" },
    h("div", { class: "sectiontop" },
      h("div", {}, h("div", { class: "eyebrow" }, "Where the money is"), h("h2", {}, `${priced(total, o)} held, and who holds the switch.`)),
      h("p", {}, `Token balances each contract holds itself: every token the oracle prices, plus the Stellar asset contracts whose address is in its instance storage. Priced by the oracle ${short(o.contract)} that the mapped Blend pools use${priceTime ? `; latest price ${new Date(priceTime * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}. Tokens it has no price for are shown in units. Other tokens, such as LP tokens, are not seen, and funds a contract has lent out or placed elsewhere are not counted.`)),
    h("div", { class: "register" },
      h("div", { class: "thead", "aria-hidden": "true" }, h("span", {}, "Contract"), h("span", {}, "Code"), h("span", {}, "Who controls it"), h("span", {}, "Pause"), h("span", {}, "Holds")),
      rows.map((m) => {
        const r = d.reports.get(m.id);
        const label = h("div", {}, h("div", { class: "protocol" }, h("a", { class: "protocol-link", href: `contract.html?id=${m.id}` }, `${nameOf(d, m.id)} `, h("span", { "aria-hidden": "true" }, "↗"))), idLine(m.id));
        const held = h("div", { "data-label": "Holds" },
          m.total ? h("b", { class: "money" }, priced(m.total, o)) : null,
          h("div", { class: "muted tiny" }, [...m.priced.map((x) => x.asset.split(":")[0] === "native" ? "XLM" : x.asset.split(":")[0]), ...m.unpriced.map((x) => `${fmt(Math.round(x.amount))} ${x.asset === "native" ? "XLM" : x.asset} (not priced)`)].join(" · ")));
        return h("div", { class: "rrow" }, label,
          h("div", { "data-label": "Code" }, r ? badge(codeLabel(r)) : null),
          h("div", { class: "owner", "data-label": "Control" }, r ? controlText(primaryRole(r)) : ""),
          h("div", { "data-label": "Pause" }, r ? badge(pauseLabel(r)) : null),
          held);
      })),
    oracleReport ? null : h("p", { class: "muted tiny", style: "overflow-wrap:anywhere" }, `The oracle itself is not in the register; run lever scan ${o.contract} to see who controls it.`));
}
