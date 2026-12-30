// The forecast of a scheduled upgrade: a card on the home page, and a page with every pool.

import { h, h2, status } from "./dom.js";
import { utcMinute, short } from "./read.js";
import { load, reader, summary, same, swapOf, withdrawalOf, FEATURED } from "./forecast.js";

const txTestnet = (tx) => `https://stellar.expert/explorer/testnet/tx/${tx}`;
const at = (iso) => utcMinute(Date.parse(iso) / 1000);
const VERDICT = {
  exact: ["good", "Exact"], moved: ["good", "As forecast; the pool traded in between"], code_only: ["good", "Code as forecast"],
  miss: ["danger", "Missed"], none: ["uncertain", "No forecast"],
};

/** One sentence for what was forecast, or for how it turned out. */
export function headline(s) {
  if (s.live) return s.missed ? `${s.missed} of ${s.live} did not go as forecast.` : `${s.live} of ${s.contracts} went live, all as forecast.`;
  return s.same === s.pools ? "The new code should pay you the same." : `The new code should change what ${s.pools - s.same} pools pay.`;
}

export function forecastCard() {
  const card = h("section", { class: "finding-card", "aria-label": "Lever's forecast", hidden: "" });
  load(reader()).then((d) => {
    if (!d) return;
    const s = summary(d);
    const f = [...d.latest.contracts, ...d.results.map((r) => r.forecast).filter(Boolean)].find((x) => x.contract === FEATURED[0]);
    const [now, next] = f ? [swapOf(f, f.now), swapOf(f, f.next)] : [];
    card.append(
      h("div", { class: "eyebrow" }, `Lever's forecast · first recorded on Stellar ${at(s.first.time)}`),
      h("p", {}, h("b", {}, headline(s)), ` Tried on a copy of mainnet: ${s.same} of the ${s.pools} pools that hold money pay the same, and so do ${s.exitsSame} of ${s.exits} real withdrawals.`,
        now && next ? ` ${now.gives} gives ${now.gets} now and ${next.gets} with the new code.` : ""),
      h("div", { class: "finding-links" },
        h("a", { class: "proof-link", href: "forecast.html" }, s.live ? "Forecast beside the real numbers ↗" : "See every pool and check it yourself ↗"),
        h("a", { class: "proof-link", href: txTestnet(s.first.tx) }, "The first forecast on Stellar ↗"),
        h("a", { class: "proof-link", href: "early.html" }, "Upgrades called before they happen ↗")));
    card.removeAttribute("hidden");
  }).catch(() => {});
  return card;
}

// on a phone the head is hidden, so each cell carries its own label
function table(head, rows) {
  for (const row of rows.filter(Boolean)) [...row.children].forEach((td, i) => { if (i) td.setAttribute("data-label", head[i]); });
  return h("div", { class: "tablewrap" }, h("table", { class: "table" }, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, rows)));
}

export async function forecastPage() {
  const d = await load(reader());
  if (!d) return h("section", { class: "err" }, h("h1", {}, "No forecast is published yet."));
  const s = summary(d);
  const results = new Map(d.results.map((r) => [r.contract, r]));
  const upgrades = new Map(d.upgrades.map((u) => [u.contract, u]));
  const all = [...d.latest.contracts.filter((f) => !results.has(f.contract)), ...d.results.map((r) => r.forecast).filter(Boolean)];
  const order = (f) => { const r = results.get(f.contract); const i = FEATURED.indexOf(f.contract); return r && r.verdict === "miss" ? -100 : i < 0 ? 100 : i; };
  const pools = all.filter((f) => f.now && f.next).sort((a, b) => order(a) - order(b));
  const cell = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, String(n)), h("span", {}, label));
  const contract = (f) => h("a", { href: `https://stellar.expert/explorer/public/contract/${f.contract}`, title: f.contract }, short(f.contract));
  const verdict = (f) => {
    const r = results.get(f.contract), u = upgrades.get(f.contract);
    if (!r) return "Waiting";
    return [status(...VERDICT[r.verdict]), u ? h("div", { class: "tiny" }, h("a", { href: `https://stellarchain.io/transactions/${u.tx}` }, `Live ${at(u.time)} ↗`)) : null];
  };
  const swapRow = (f) => {
    const r = results.get(f.contract);
    const [now, next, real] = [f.now, f.next, r && r.real].map((a) => swapOf(f, a));
    if (!now) return null;
    return h("tr", {}, h("td", {}, h("b", {}, now.gives), h("div", { class: "tiny" }, contract(f))), h("td", {}, now.gets), h("td", {}, next ? next.gets : "No answer"), h("td", {}, real ? real.gets : r ? "No answer" : "Not live yet"), h("td", {}, verdict(f)));
  };
  const exitRow = (f) => {
    const r = results.get(f.contract);
    return h("tr", {}, h("td", {}, contract(f), h("div", { class: "tiny" }, `depositor ${short(f.question.depositor.account)}`)), h("td", {}, withdrawalOf(f, f.exit.paid)), h("td", {}, withdrawalOf(f, f.next.withdraw) || "No answer"), h("td", {}, r ? withdrawalOf(f, r.real && r.real.withdraw) || "No answer" : "Not live yet"));
  };
  const exits = pools.filter((f) => f.exit);
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / FORECAST"), h("div", { class: "eyebrow" }, "Before it goes live"), h("h1", { class: "h1" }, "What the waiting code", h("br"), "will ", h("span", { class: "serif" }, "pay.")),
        h("p", { class: "lead" }, `Aquarius has new code scheduled for ${s.contracts} contracts, ready from ${utcMinute(s.ready)}. Lever put it in place on a copy of mainnet and asked each pool the same questions before and after.`)),
      h("div", {}, status("neutral", `Last forecast · ${at(s.last.time)}`))),
    h("section", { class: "stats stats4", "aria-label": "Summary" },
      cell(`${s.installs}/${s.contracts}`, "Upgrades that install on the copy"), cell(`${s.same}/${s.pools}`, "Pools holding money that pay the same"), cell(s.exits, "Real deposits withdrawn on the copy"), s.live ? cell(s.missed, `Missed, of ${s.live} now live`, s.missed > 0) : cell("0", "Live so far")),
    h("section", { class: "panel", style: "margin-bottom:18px" },
      h("div", { class: "eyebrow" }, "Swaps"), h2(headline(s)),
      h("p", { class: "summary" }, "The amount each pool quotes for a small swap. Prices move, so the forecast is made again until the code goes live, and each pool is compared with the last one made before."),
      table(["Swap", "Today's code", "Forecast for the new code", "What it really pays", "Result"], pools.map(swapRow))),
    exits.length ? h("section", { class: "panel", style: "margin-bottom:18px" },
      h("div", { class: "eyebrow" }, "Withdrawals"), h2("Real depositors, leaving before and after."),
      h("p", { class: "summary" }, "On the copy, Lever Exit refused each order before an alarm and sent it after one. The depositor got what today's code pays, before a tip of a thousandth of one token. Nothing was sent on mainnet."),
      table(["Pool", "Through Lever Exit, before the upgrade", "Forecast for the new code", "What it really pays"], exits.map(exitRow))) : null,
    h("section", { class: "panel", style: "margin-bottom:55px" },
      h("div", { class: "eyebrow" }, "Check it yourself"), h2("Recorded before, compared after."),
      h("p", {}, `The SHA-256 of every forecast is recorded on Stellar testnet: ${d.anchors.length} so far, the first on ${at(s.first.time)}.`),
      h("pre", { class: "mono codebox" }, "git clone https://github.com/leverwatch/lever-web && cd lever-web\nnode scripts/forecast.mjs"),
      h("p", { class: "summary" }, "Limits: this covers a small swap each way in each pool and the withdrawals above, not everything the new code can do. The copy has nobody's keys, so signatures count as given and Lever raised the alarm itself. Aquarius can still call the upgrade off."),
      h("div", { class: "finding-links" },
        h("a", { class: "proof-link", href: txTestnet(s.first.tx) }, "First forecast ↗"), h("a", { class: "proof-link", href: txTestnet(s.last.tx) }, "Last forecast ↗"),
        h("a", { class: "proof-link", href: "https://github.com/leverwatch/lever-web/tree/forecast" }, "All the data ↗"), h("a", { class: "proof-link", href: "https://github.com/leverwatch/lever-contracts/tree/main/forecast" }, "The code ↗"))),
  ];
}
