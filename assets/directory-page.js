// The Directory page: the census of every listed contract.

import { short, censusCode, censusSummary, censusFilter, utcMinute, atOnce, upgradeSigner, dateOf, waitLines } from "./read.js";
import { h, fmt, status, badge, idLine } from "./dom.js";
import { signerLinks } from "./people.js";

export function directoryPage(d) {
  if (!d.census) {
    return [h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Directory"), h("h1", {}, "No directory pass published yet."), h("p", { class: "lead" }, "Run lever census --directory <clone of stellar-expert/public-directory> to make one."))];
  }
  const s = censusSummary(d.census);
  const list = d.census.contracts || [];
  const body = h("div", { class: "register" });
  const count = h("p", { class: "tiny muted", style: "margin:8px 0 0" });
  const input = h("input", { id: "census-search", "aria-label": "Search projects or contracts", placeholder: "Search a project, domain or contract…", autocomplete: "off", spellcheck: "false" });
  const draw = () => {
    const rows = censusFilter(list, input.value);
    count.textContent = `${fmt(rows.length)} of ${fmt(list.length)} contracts`;
    body.replaceChildren(
      h("div", { class: "thead", "aria-hidden": "true" }, h("span", {}, "Project / contract"), h("span", {}, "Code"), h("span", {}, "Who must sign an upgrade"), h("span", {}, "At once"), h("span", {}, "Look closer")),
      ...rows.slice(0, 600).map((e) => {
        const mapped = d.reports.has(e.contract);
        const skipped = e.wait_seconds && !e.pending ? waitLines(d, e, (e.upgrade || []).flatMap((u) => u.needs.map((n) => n.address))) : "";
        return h("div", { class: "rrow" },
          h("div", {}, h("div", { class: "protocol" }, e.name || short(e.contract)), h("div", { class: "muted tiny" }, e.domain || ""), idLine(e.contract)),
          h("div", { "data-label": "Code" }, badge(censusCode(e))),
          h("div", { class: "owner", "data-label": "Upgrade signer" }, e.pending ? `New code ${e.pending.code ? `${e.pending.code.slice(0, 8)}… ` : ""}ready from ${utcMinute(e.pending.ready_at)}; ${(e.can_cancel || []).map((x) => `${short(x.address)} · ${x.keys}`).join("; ") || "no signer read"} can call it off` : upgradeSigner(e), skipped ? h("div", { class: "muted tiny" }, skipped) : null, signerLinks(d, e.contract)),
          h("div", { "data-label": "At once" }, badge(atOnce(e))),
          h("div", { "data-label": "Look closer" }, h("a", { class: "proof-link", href: mapped ? `contract.html?id=${e.contract}` : `index.html?check=${e.contract}` }, mapped ? "Full report ↗" : "Quick check ↗")));
      }));
  };
  input.value = new URLSearchParams(location.search).get("q") || "";
  input.addEventListener("input", draw);
  draw();
  const stat = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, fmt(n)), h("span", {}, label));
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / DIRECTORY"), h("div", { class: "eyebrow" }, "Every contract in StellarExpert's public directory"), h("h1", { class: "h1" }, "The whole", h("br"), h("span", { class: "serif" }, "directory.")),
        h("p", { class: "lead" }, `A wider, lighter pass than the register: for each of the ${fmt(s.contracts)} contracts listed in StellarExpert's public directory, whether its code can be replaced and whose signature an upgrade takes, confirmed by simulating the upgrade call on mainnet. Published ${dateOf(d.census.generated)}.`),
        Date.now() - Date.parse(d.census.generated) > 3 * 86400e3 ? h("p", { class: "summary" }, `This pass is ${Math.floor((Date.now() - Date.parse(d.census.generated)) / 86400e3)} days old: newer ones failed or did not run.`) : null),
      h("div", {}, status("neutral", `${fmt(s.projects)} projects`))),
    h("section", { class: "stats stats4" }, stat(s.contracts, "Contracts read"), stat(s.replaceable, `Can replace their code (${s.replaceableProjects} projects)`, true), stat(s.oneKey, `One key can replace it at once (${s.oneKeyProjects} projects)`, true), stat(s.withWait, "Replaceable, normally after a wait")),
    h("section", { style: "margin-bottom:55px" },
      h("div", { class: "search", style: "margin:0 0 6px" }, input), count,
      h("p", { class: "summary" }, (d.census.limits || []).join(" ")),
      h("p", {}, h("a", { class: "proof-link", href: "signer.html" }, "See which signers have a part in the most contracts ↗")),
      body),
  ];
}
