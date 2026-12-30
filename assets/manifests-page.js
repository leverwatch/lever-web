// The Manifests page: each protocol's claims beside what the chain shows.

import { short, tidy, afterLabel, declarationState, mainnetSigned } from "./read.js";
import { h, safeUrl, fmt, status, pad2 } from "./dom.js";
import { loadChecks } from "./data.js";

function verdictStatus(v) {
  return v === "matches" ? status("good", "Matches chain") : v === "differs" ? status("danger", "Differs") : status("uncertain", "Cannot check");
}

function manifestSection(c, i) {
  const { manifest, check } = c.data;
  const rows = [];
  for (const mc of manifest.contracts || []) {
    const own = (check.results || []).filter((x) => x.contract === `${mc.name} (${mc.id})`);
    if (own.length === 1 && own[0].claim === "all claims") {
      rows.push(h("div", { class: "mrow" }, h("div", {}, h("b", {}, mc.name), ": all claims"), h("div", {}, tidy(own[0].observed)), verdictStatus(own[0].verdict)));
      continue;
    }
    own.forEach((res, j) => {
      const claim = (mc.claims || [])[j] || {};
      const src = claim.source && claim.source.quote ? h("span", { class: "claim-src" }, `Source: “${claim.source.quote}” `, safeUrl(claim.source.url) ? h("a", { href: claim.source.url, rel: "noopener", target: "_blank" }, new URL(claim.source.url).host) : null) : h("span", { class: "claim-src" }, "No source quoted");
      rows.push(h("div", { class: "mrow" }, h("div", {}, h("b", {}, mc.name), `: ${tidy(res.claim)}`, src), h("div", {}, tidy(res.observed)), verdictStatus(res.verdict)));
    });
  }
  const ids = (manifest.contracts || []).map((x) => x.id);
  const unclaimed = (check.unclaimed || []).map((u) => {
    const id = ids.find((x) => u.includes(`(${x}): `));
    const mc = (manifest.contracts || []).find((x) => x.id === id);
    return { who: mc ? mc.name : "", what: id ? afterLabel(u, id) : u };
  });
  const states = (manifest.contracts || []).map((mc) => ({ mc, ...declarationState(c.data, mc.id) }));
  const declared = states.flatMap((s) => (s.state === "declared" ? s.found : []));
  const unread = states.filter((s) => s.state === "unread");
  const drafted = /^Drafted by Lever/i.test(manifest.author);
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, `${pad2(i + 1)} / Stellar ${manifest.network}`), h("h2", {}, manifest.protocol)), drafted ? status("uncertain", "Lever-drafted from docs") : status("neutral", "Written by the admin")),
    h("p", { class: "summary", style: "margin-top:0" }, manifest.author),
    rows.length ? h("div", { class: "mrows" }, h("div", { class: "mrow mhead", "aria-hidden": "true" }, h("span", {}, "Claim"), h("span", {}, "Seen on chain"), h("span", {}, "Verdict")), rows) : h("p", { class: "summary" }, "This manifest makes no claims, so every power seen on chain is listed below."),
    unclaimed.length ? h("div", { class: "unclaimed" }, h("div", { class: "eyebrow" }, "Seen on chain, not in the manifest"), h("ul", {}, unclaimed.map((u) => h("li", {}, h("span", {}, u.who ? h("b", {}, `${u.who}: `) : null, u.what), status("danger", "Not claimed"))))) : null,
    h("div", { style: "margin-top:16px" },
      declared.map((x) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `Declared on chain by ${short(x.signer)}, which holds ${x.role}`), h("div", { class: "muted tiny" }, `Lever registry on ${c.data.registry.network} · ledger ${fmt(x.declared_ledger)}`)), x.matches_file ? status("good", "Hash matches") : status("danger", "Hash differs"))),
      unread.map((s) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `${s.mc.name}: declarations not checked`), h("div", { class: "muted tiny" }, s.reason)), status("uncertain", "Not checked"))),
      !declared.length && !unread.length ? h("p", { class: "summary" }, "No address holding a role in these contracts has declared this manifest on the Lever registry.") : null));
}

export async function manifestsPage(d) {
  const checks = await loadChecks(d);
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / MANIFESTS"), h("div", { class: "eyebrow" }, "Claims against observed authority"), h("h1", { class: "h1" }, "Trust, then", h("br"), h("span", { class: "serif" }, "verify.")),
        h("p", { class: "lead" }, "A manifest is a protocol's own list of its powers. Lever checks each claim against the contract and lists the powers the manifest leaves out. A protocol can also sign its manifest on chain from an address that holds a role in the contract.")),
      h("div", {}, mainnetSigned(checks) ? status("good", "Signed on chain by a mainnet protocol") : status("uncertain", "No mainnet protocol has signed one yet"))),
    checks.map((c, i) => manifestSection(c, i)),
  ];
}
