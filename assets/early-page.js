// Upgrades Lever named before they happened: every call, how it turned out, and what it changes.

import { h, h2, status } from "./dom.js";
import { utcMinute, short } from "./read.js";
import { score, tally, SOURCE } from "./early.js";

const at = (iso) => utcMinute(Date.parse(iso) / 1000);
const testnet = (tx) => `https://stellar.expert/explorer/testnet/tx/${tx}`;
const mainnet = (tx) => `https://stellarchain.io/transactions/${tx}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const span = (s) => (s < 120 ? count(Math.round(s), "second") : s < 7200 ? count(Math.round(s / 60), "minute") : s < 172_800 ? count(Math.round(s / 3600), "hour") : count(Math.round(s / 86_400), "day"));

const RESULT = {
  right: (r) => ["good", `Right, ${span(r.ahead)} ahead`], late: () => ["uncertain", "Too late"],
  wrong: () => ["danger", "Wrong contract"], waiting: () => ["neutral", "No switch yet"],
};

/** What the new code changes for users, in one line. */
export function impact(items) {
  const { calls: c, questions: q } = tally(items);
  const [usable, asked] = [c.same + c.value + c.money + c.refused, q.same + q.value + q.money + q.refused];
  if (!usable && !asked) return "Nothing could be tried";
  const out = [];
  if (c.refused) out.push(`${count(c.refused, "real call")} would be refused`);
  if (c.money) out.push(`${count(c.money, "real call")} would move other money`);
  if (c.value) out.push(`${count(c.value, "real call")} would return something else`);
  if (usable && c.same === usable) out.push(`${count(usable, "real call")} ${usable === 1 ? "works" : "work"} the same`);
  else if (c.same) out.push(`${c.same} the same`);
  if (q.same < asked) out.push(`${asked - q.same} of ${count(asked, "question")} answered differently`);
  else if (asked) out.push(`${count(asked, "question")} answered the same`);
  return out.join("; ");
}

const get = async (path, or) => { const r = await fetch(SOURCE + path); if (r.status === 404) return or; if (!r.ok) throw new Error(`${path} could not be read`); return r.json(); };

/** The home page card: how many upgrades were named in time, and the newest one. Hidden until one came true. */
export function earlyCard() {
  const card = h("section", { class: "finding-card held", style: "margin-bottom:18px", "aria-label": "Lever's early calls", hidden: "" });
  Promise.all([get("state.json", null), get("uploads.json", []), get("calls.json", []), get("switches.json", [])]).then(([state, uploads, calls, switches]) => {
    if (!state) return;
    const s = score({ calls, switches, uploads });
    const last = s.rows.filter((r) => r.result === "right").pop();
    if (!last) return;
    card.append(
      h("div", { class: "eyebrow" }, `Early calls · mainnet read to ${at(state.read)}`),
      h("p", {}, h("b", {}, `Lever named ${count(s.right, "upgrade")} before ${s.right === 1 ? "it" : "they"} happened.`),
        ` The newest: new code was uploaded, Lever recorded on Stellar which contract it was for, and ${span(last.ahead)} later that contract switched to it. Of ${count(s.calls, "call")}, ${s.right} came true, ${s.wrong + s.late} ${s.wrong + s.late === 1 ? "was" : "were"} wrong or too late, and ${s.waiting} ${s.waiting === 1 ? "has" : "have"} not switched.`),
      h("div", { class: "finding-links" },
        h("a", { class: "proof-link", href: "early.html" }, "See every call, right or wrong ↗"),
        h("a", { class: "proof-link", href: testnet(last.tx) }, "The newest call on Stellar ↗"),
        h("a", { class: "proof-link", href: mainnet(last.at.tx) }, "The switch on mainnet ↗")));
    card.removeAttribute("hidden");
  }).catch(() => {});
  return card;
}

export async function earlyPage() {
  const [state, uploads, calls, switches, checks] = await Promise.all([get("state.json", null), get("uploads.json", []), get("calls.json", []), get("switches.json", []), get("effects.json", [])]);
  if (!state) return h("section", { class: "err" }, h("h1", {}, "Nothing is published yet."));
  const s = score({ calls, switches, uploads });
  const rows = s.rows.slice(-40).reverse();
  const docs = new Map(await Promise.all(checks.filter((c) => rows.some((r) => r.file === c.call)).map(async (c) => [c.file, await get(c.file, { items: [] }).catch(() => ({ items: [] }))])));
  const contract = (id) => h("a", { href: `https://stellar.expert/explorer/public/contract/${id}`, title: id }, short(id));
  const cell = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, String(n)), h("span", {}, label));
  const row = (r) => {
    const named = r.at && r.result === "right" ? [r.at.contract, ...r.contracts.filter((c) => c !== r.at.contract)] : r.contracts;
    const looked = checks.filter((c) => c.call === r.file).map((c) => {
      const late = r.at && c.contract === r.at.contract && Date.parse(c.recorded) >= Date.parse(r.at.time);
      return h("div", { class: "tiny" }, checks.filter((x) => x.call === r.file).length > 1 ? `${short(c.contract)}: ` : "", impact(docs.get(c.file).items), late ? " (worked out after the switch)" : "", c.after ? `. After the switch: ${c.after.same} as expected, ${c.after.other} not` : "", ". ", h("a", { href: testnet(c.tx) }, "Record ↗"));
    });
    const cells = [
      h("td", {}, contract(named[0]), named.length > 1 ? h("div", { class: "tiny" }, named.length === 2 ? "or another with the same code" : `or one of ${named.length - 1} others with the same code`) : null),
      h("td", {}, h("a", { href: testnet(r.tx) }, `${at(r.recorded)} ↗`), h("div", { class: "tiny" }, h("a", { href: mainnet(r.upload.tx) }, `${span((Date.parse(r.recorded) - Date.parse(r.upload.time)) / 1000)} after the upload ↗`))),
      h("td", {}, looked.length ? looked : Date.now() - Date.parse(r.recorded) < 3_600_000 ? "Being worked out" : "Could not be worked out"),
      h("td", {}, status(...RESULT[r.result](r)), r.at ? h("div", { class: "tiny" }, h("a", { href: mainnet(r.at.tx) }, `${short(r.at.contract)} switched ${at(r.at.time)} ↗`)) : null),
    ];
    const head = ["Contract", "Recorded", "What it changes for users", "Result"];
    cells.forEach((td, i) => { if (i) td.setAttribute("data-label", head[i]); });
    return h("tr", {}, cells);
  };
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / EARLY CALLS"), h("div", { class: "eyebrow" }, "No waiting period needed"), h("h1", { class: "h1" }, "Upgrades, named", h("br"), "before they ", h("span", { class: "serif" }, "happen.")),
        h("p", { class: "lead" }, "On Stellar, new code is uploaded before a contract switches to it. Lever reads every upload on mainnet, works out which contract it is for, and records that before the switch.")),
      h("div", {}, status("neutral", `Mainnet read to · ${at(state.read)}`))),
    h("section", { class: "stats stats4", "aria-label": "Summary" },
      cell(s.uploads, `Codes uploaded since ${at(state.since)}`), cell(s.calls, "Matched to a contract and recorded"), cell(s.right, "Came true"), cell(s.wrong + s.late, "Wrong or too late", s.wrong > 0)),
    h("section", { class: "panel", style: "margin-bottom:18px" },
      h("div", { class: "eyebrow" }, "Every call"), h2(s.calls ? s.right ? `${s.right} of ${s.calls} came true so far.` : "Called, and waiting for the switch." : "Watching. No upload has been matched yet."),
      h("p", { class: "summary" }, "To see what changes, Lever takes calls people really made to the contract and runs each one on a copy of mainnet twice, with the old code and with the new code. It also asks the contract every question that needs no input."),
      rows.length ? h("div", { class: "tablewrap" }, h("table", { class: "table" }, h("thead", {}, h("tr", {}, ["Contract", "Recorded", "What it changes for users", "Result"].map((x) => h("th", {}, x)))), h("tbody", {}, rows.map(row)))) : null),
    h("section", { class: "panel", style: "margin-bottom:55px" },
      h("div", { class: "eyebrow" }, "Check it yourself"), h2("Misses count too."),
      h("p", {}, `${count(s.releases, "new code")} went live on mainnet in this time. ${s.unmatched} had no match, and ${s.older} had been uploaded before Lever was watching.`),
      h("pre", { class: "mono codebox" }, "git clone https://github.com/leverwatch/lever-web && cd lever-web\nnode scripts/early.mjs"),
      h("p", { class: "summary" }, "Limits: an upload is not a promise, and some codes never go live. Someone who uploads and switches within seconds can be faster than the record. Calls are matched by who uploaded the code and how alike the functions are. On the copy signatures count as given, and a call that depends on something already spent cannot be tried again. The first call, on 30 Dec 2026 at 04:43 UTC, named a contract that cannot replace its code, so it cannot come true; Lever now leaves such contracts out.", state.gaps.length ? ` Mainnet was not read ${state.gaps.map((g) => `from ${at(g.from)} to ${at(g.to)}`).join(", ")}.` : ""),
      h("div", { class: "finding-links" },
        h("a", { class: "proof-link", href: "https://github.com/leverwatch/lever-web/tree/early" }, "All the data ↗"), h("a", { class: "proof-link", href: "https://github.com/leverwatch/lever-web/blob/main/scripts/early-watch.mjs" }, "The watch ↗"), h("a", { class: "proof-link", href: "https://github.com/leverwatch/lever-contracts/tree/main/forecast" }, "The copy of mainnet ↗"))),
  ];
}
