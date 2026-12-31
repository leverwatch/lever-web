// Two pages about addresses, not contracts: the wallet check, and everything one signer controls.
// What they say is decided in wallet.js and reach.js; this file only builds the DOM.

import { short, plural, dateOf, utcMinute, knownContract, signerLine, waitingLine, activityOf, activityLine } from "./read.js";
import { stillKnown } from "./guard.js";
import { checkWallet, walletParts, visit, forget, remembered, noted, isAccount } from "./wallet.js";
import { reachOf, reachSummary, widest, grouped, upgradeSigners } from "./reach.js";
import { h, fmt, status, getJSON, idLine, explorerAccount, explorerContract, levelOf, pausedBy } from "./dom.js";

// The oldest published version that holds the whole directory: a first visit is compared with it.
const FIRST_DIRECTORY = "20261226T181914Z";

const SAMPLES = [
  ["A wallet that swaps", "GBWMC7U4R5VVF2OYNR2C46WEYAZSQLE4D3GITENW5UGSZ4NOHWTEZNAI"],
  ["One with new code waiting", "GDS2MUB762N3HGJHJTRSQRRFPYQVMBUCLURB2ABIKYKOZBNCJRWOM6DW"],
];

const pagehead = (crumb, eyebrow, first, second, lead) => h("section", { class: "pagehead" },
  h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), ` / ${crumb}`), h("div", { class: "eyebrow" }, eyebrow),
    h("h1", { class: "h1" }, first, h("br"), h("span", { class: "serif" }, second)), h("p", { class: "lead" }, lead)));

const store = () => { try { return window.localStorage; } catch { return { getItem: () => null, setItem: () => { throw new Error("no storage"); } }; } };
const moment = (iso) => utcMinute(Date.parse(iso) / 1000);

// "What GAV5F…J6VS controls", for each address an upgrade of this contract asks for.
export function signerLinks(d, id) {
  const list = upgradeSigners(d, id).slice(0, 3);
  return list.length ? h("div", { class: "tiny links" }, list.map((a) => h("a", { class: "proof-link", href: `signer.html?a=${a}` }, `What ${short(a)} controls ↗`))) : null;
}

// ---------- your wallet ----------

function knownCodes(d) {
  const codes = new Map();
  for (const e of (d.census || {}).contracts || []) if (e.wasm && typeof e.replaceable === "boolean") codes.set(e.wasm, e.replace_via || []);
  for (const r of d.reports.values()) if (r.code && r.code.hash) codes.set(r.code.hash, r.code.replace_via || []);
  return codes;
}

const lookHref = (c) => (c.known && c.known.mapped ? `contract.html?id=${c.id}` : `index.html?check=${c.id}`);
const nameIn = (c) => (c.sac && c.asset ? c.asset : (c.known && c.known.name) || (c.sac ? "Stellar asset" : ""));

// A contract Lever has no name for may run code it knows from a named one.
function sameCode(d, c) {
  const e = c.hash && !c.known && ((d.census || {}).contracts || []).find((x) => x.wasm === c.hash && x.name);
  return e ? h("div", { class: "muted tiny" }, `Same code as ${e.name}`) : null;
}

function walletRow(d, c) {
  const k = stillKnown(c);
  const line = c.pending && c.known && c.known.calls_off ? waitingLine(c.known)
    : k && k.signers ? signerLine(k)
    : c.roles && c.roles.length ? `Stored roles, not confirmed as the upgrade signer: ${c.roles.map((r) => `${r.path} ${short(r.address)}`).join("; ")}` : null;
  const use = c.times ? `In ${plural(c.times, "call")}, last on ${dateOf(c.last)}${c.called ? "" : " · run by another contract"}` : "From an earlier visit";
  return h("div", { class: "sign-row" },
    h("div", {}, h("div", { class: "protocol" }, nameIn(c) || "Contract"), sameCode(d, c), h("div", { class: "muted tiny" }, use), idLine(c.id)),
    h("div", {}, h("div", {}, c.verdict.text), line && c.verdict.level !== "unknown" ? h("div", { class: "muted tiny" }, line) : null, pausedBy(c) ? h("div", { class: "muted tiny" }, pausedBy(c)) : null, signerLinks(d, c.id)),
    h("div", {}, status(...levelOf(c.verdict))),
    h("div", {}, h("a", { class: "proof-link", href: lookHref(c) }, c.known && c.known.mapped ? "Full report ↗" : "Look closer ↗"), h("div", { class: "tiny links" }, h("a", { class: "proof-link", href: explorerContract(c.id), rel: "noopener", target: "_blank" }, "Explorer ↗"))));
}

// One row for each different answer. Contracts of one project with the same badge and signers fold
// up behind the first of them.
function walletRows(d, list) {
  const groups = new Map();
  for (const c of list) {
    const k = c.known && c.known.name ? [c.known.name, levelOf(c.verdict)[1], c.known.calls_off, c.known.signers].join("|") : c.id;
    groups.set(k, [...(groups.get(k) || []), c]);
  }
  return [...groups.values()].flatMap((g) => (g.length < 4 ? g.map((c) => walletRow(d, c)) : [
    walletRow(d, g[0]),
    h("details", { class: "more-rows" }, h("summary", {}, `${g.length - 1} more ${g[0].known.name} contracts with the same signers`), g.slice(1).map((c) => walletRow(d, c))),
  ]));
}

function changesPanel(v, onForget) {
  const item = (x) => h("li", {}, h("b", {}, x.name), x.name === short(x.id) ? null : h("span", { class: "mono muted", title: x.id }, ` ${short(x.id)}`), ` · ${x.text}`, h("span", { class: "muted" }, ` · between ${moment(x.from)} and ${moment(x.to)}`));
  const older = v.log.slice(v.found.length);
  const button = h("button", { type: "button", class: "btn outline small" }, "FORGET THIS ADDRESS");
  button.addEventListener("click", onForget);
  const title = !v.compared ? "Nothing to compare with yet."
    : v.found.length ? `${plural(v.found.length, "change")} since ${v.own ? "your last visit" : dateOf(v.since)}.`
    : `Nothing changed since ${v.own ? "your last visit" : dateOf(v.since)}.`;
  const how = !v.compared ? "Lever has no earlier reading of these contracts."
    : v.own ? `Compared with what this browser read on ${moment(v.since)}, for ${plural(v.compared, "contract")}: the code, any waiting upgrade and who must sign.`
    : `Compared with Lever's published reading of ${dateOf(v.since)}, which has ${plural(v.compared, "contract")} of these: the code, any waiting upgrade and who must sign.`;
  return h("section", { class: `panel changes${v.found.length ? " some" : ""}`, "aria-live": "polite" },
    h("div", { class: "eyebrow" }, "What changed"),
    h("h2", { class: "panel-title" }, title),
    v.found.length ? h("ul", { class: "quick-roles" }, v.found.map(item)) : null,
    h("p", { class: "summary" }, how),
    older.length ? [h("div", { class: "eyebrow" }, "Seen on earlier visits"), h("ul", { class: "quick-roles" }, older.map(item))] : null,
    h("div", { class: "quick-row" },
      h("span", { class: "muted tiny" }, v.saved ? "This browser now remembers these contracts. Come back and this box says what changed. Nothing is saved anywhere else." : "This browser does not allow saving, so the next visit starts from the published reading."),
      v.saved ? button : null));
}

function walletResult(d, r, v, onForget) {
  const said = walletParts(r);
  const open = r.contracts.filter((c) => !["fixed", "asset"].includes(c.verdict.level));
  const quiet = (level) => r.contracts.filter((c) => c.verdict.level === level);
  const twice = (list, c) => list.some((x) => x !== c && nameIn(x) === nameIn(c));
  const names = (list) => list.map((c, i) => [i ? ", " : "", h("a", { href: lookHref(c), title: c.id }, nameIn(c) ? `${nameIn(c)}${twice(list, c) ? ` ${short(c.id)}` : ""}` : short(c.id))]);
  const own = reachOf(d, r.account);
  return [
    h("section", { class: `panel sign-summary${open.length ? "" : " calm"}`, "aria-live": "polite" },
      h("div", { class: "eyebrow" }, h("a", { href: explorerAccount(r.account), title: r.account, rel: "noopener", target: "_blank" }, `${short(r.account)} ↗`), ` · last ${plural(r.transactions, "transaction")}`),
      h("h2", { class: "panel-title" }, said.total, said.change ? [" ", h("span", { class: "can-change" }, said.change)] : null, said.rest ? ` ${said.rest}` : null),
      r.contracts.length ? h("p", {}, "The total includes contracts called inside a swap or by another contract, not only the ones this account called directly.") : null,
      h("p", { class: "summary" }, `The contracts come from each transaction's own list of what it may touch. Code and storage were read live just now${r.ledger ? `, at ledger ${fmt(r.ledger)}` : ""}; who must sign comes from Lever's last published pass. Nothing was signed or sent.`),
      r.more ? h("p", { class: "tiny muted" }, `${r.more} contracts used less recently were not read.`) : null,
      r.unread ? h("p", { class: "tiny muted" }, `${plural(r.unread, "transaction")} could not be read.`) : null,
      own.contracts.length ? h("p", {}, `This address also holds power itself, over ${plural(own.contracts.length, "contract")}. `, h("a", { class: "proof-link", href: `signer.html?a=${r.account}` }, "See what it controls ↗")) : null),
    v ? changesPanel(v, onForget) : null,
    open.length ? h("div", { class: "register" }, walletRows(d, open)) : null,
    quiet("fixed").length ? h("p", { class: "summary" }, `Code that cannot be replaced (${quiet("fixed").length}): `, names(quiet("fixed")), ".") : null,
    ...quiet("fixed").filter(pausedBy).map((c) => h("p", { class: "summary" }, names([c]), `: its code cannot be replaced. ${pausedBy(c)}.`)),
    quiet("asset").length ? h("p", { class: "summary" }, `Stellar assets, whose code is part of the network (${quiet("asset").length}): `, names(quiet("asset")), ".") : null,
    h("p", { class: "summary" }, "This says who could change each contract, not whether it is safe, and not how much of your money is in it. Contracts you used before these transactions are not listed."),
  ].filter(Boolean);
}

export async function walletPage(d) {
  const input = h("input", { id: "wallet-address", "aria-label": "Your Stellar address", placeholder: "Paste your Stellar address (starts with G)…", autocomplete: "off", spellcheck: "false", required: "" });
  const button = h("button", { class: "btn", type: "submit" }, "CHECK IT");
  const out = h("div", { id: "wallet-out" });
  const chips = h("div", { class: "sign-examples" });
  const by = new Map(((d.census || {}).contracts || []).map((e) => [e.contract, e]));
  const published = getJSON(`data/${FIRST_DIRECTORY}/census.json`).then((c) => ({ at: c.generated, notes: new Map(c.contracts.map((e) => [e.contract, noted(e)])) })).catch(() => null);
  let turn = 0;
  const show = (address) => { input.value = address; form.requestSubmit(); };
  const drawChips = () => {
    const chip = (label, address) => { const b = h("button", { type: "button", class: "btn outline small", title: address }, label); b.addEventListener("click", () => show(address)); return b; };
    const mine = Object.keys(remembered(store())).filter((a) => isAccount(a) && !SAMPLES.some(([, s]) => s === a));
    chips.replaceChildren(...(mine.length ? [h("span", { class: "muted tiny" }, "Checked here before:"), ...mine.map((a) => chip(short(a), a))] : []), h("span", { class: "muted tiny" }, "Try a sample:"), ...SAMPLES.map(([label, a]) => chip(label, a)));
  };
  const form = h("form", { class: "search" }, input, button);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const address = input.value.trim().toUpperCase();
    const mine = ++turn;
    button.disabled = true;
    out.replaceChildren(h("p", { class: "quick-wait" }, "Reading its latest transactions and every contract they ran…"));
    try {
      const past = remembered(store())[address];
      const r = await checkWallet(address, { codes: knownCodes(d), known: (id) => knownContract(d, id), also: past ? Object.keys(past.notes || {}) : [] });
      const base = await published;
      if (mine !== turn) return;
      const v = r.contracts.length ? visit(store(), r, { published: base, entry: (id) => by.get(id), name: (id) => nameIn(r.contracts.find((c) => c.id === id)) || short(id) }) : null;
      out.replaceChildren(...walletResult(d, r, v, () => { forget(store(), address); input.value = ""; out.replaceChildren(h("p", { class: "summary" }, "Forgotten. This browser holds nothing about that address now.")); drawChips(); }));
      drawChips();
    } catch (err) {
      if (mine === turn) out.replaceChildren(h("div", { class: "quick" }, status("uncertain", "Could not check"), h("p", {}, String(err.message || err))));
    } finally {
      if (mine === turn) button.disabled = false;
    }
  });
  drawChips();
  // the address stays in the fragment, which is never sent to a server; a returning visitor's own
  // address is checked again without asking
  const given = (new URLSearchParams(location.hash.slice(1)).get("a") || "").toUpperCase();
  const last = Object.entries(remembered(store())).filter(([a]) => isAccount(a) && !SAMPLES.some(([, s]) => s === a)).sort((a, b) => (a[1].at < b[1].at ? 1 : -1))[0];
  if (isAccount(given) || last) setTimeout(() => show(isAccount(given) ? given : last[0]), 0);
  return [
    pagehead("YOUR WALLET", "Live, in your browser", "Check your", "wallet.", "Paste your Stellar address to see every contract your latest transactions ran, who can change each one, and what changed since you last looked. No wallet connection and nothing to sign."),
    h("section", { style: "margin-bottom:55px" }, form, chips, out,
      h("p", { class: "muted tiny" }, "Your address goes to Stellar's public servers to read its transactions. It is not sent to Lever.")),
  ];
}

// ---------- one signer ----------

function signerRow(x) {
  const one = x.count === 1;
  return h("div", { class: "sign-row" },
    h("div", {}, h("div", { class: "protocol" }, one ? x.name : `${x.count} ${x.domain || x.name} contracts`), one && x.domain ? h("div", { class: "muted tiny" }, x.domain) : null, one ? idLine(x.id) : h("div", { class: "muted tiny" }, `${x.name} and others with the same powers`)),
    h("div", {}, x.powers.map((p) => h("div", { class: "power" }, p.text))),
    h("div", {}, x.now ? status("danger", "Alone, at once") : x.powers.some((p) => p.alone) ? status("uncertain", "Has powers alone") : status("neutral", "Only with others")),
    h("div", {}, h("a", { class: "proof-link", href: x.mapped ? `contract.html?id=${x.id}` : one ? `index.html?check=${x.id}` : `directory.html?q=${encodeURIComponent(x.domain || x.name)}` }, x.mapped ? "Full report ↗" : one ? "Look closer ↗" : "See them ↗")));
}

function signerResult(d, address) {
  const x = reachOf(d, address);
  const used = activityLine(activityOf(d.keys, address));
  return [
    h("section", { class: `panel sign-summary${x.now ? "" : " calm"}` },
      h("div", { class: "eyebrow" }, `${short(address)}${x.keys ? ` · ${x.keys}` : address.startsWith("C") ? " · a contract" : ""}`),
      h("h2", { class: "panel-title" }, reachSummary(x)),
      used ? h("p", {}, used) : null,
      h("p", { class: "summary" }, `Read from the ${fmt(((d.census || {}).contracts || []).length)} contracts in StellarExpert's directory and the ${d.reports.size} Lever maps in full. It may hold power over contracts Lever has not read. A power is not a sign of bad intent.`),
      h("p", { class: "address" }, address),
      isAccount(address) ? h("a", { class: "proof-link", href: explorerAccount(address), rel: "noopener", target: "_blank" }, "Check its signers on StellarChain ↗") : null),
    x.contracts.length ? h("div", { class: "register" }, grouped(x.contracts).map(signerRow)) : null,
  ].filter(Boolean);
}

function widestTable(d) {
  return [
    h("h2", { class: "panel-title" }, "The signers with a part in the most contracts"),
    h("div", { class: "register" }, widest(d).map((x) => h("div", { class: "sign-row" },
      h("div", {}, h("div", { class: "protocol" }, plural(x.contracts.length, "contract")), h("div", { class: "muted tiny" }, [...new Set(x.contracts.map((c) => c.domain || c.name))].slice(0, 3).join(", "))),
      h("div", {}, idLine(x.address), h("div", { class: "muted tiny" }, x.keys || "A contract")),
      h("div", {}, x.now ? status("danger", `${x.now} alone, at once`) : status("uncertain", "None at once alone")),
      h("div", {}, h("a", { class: "proof-link", href: `signer.html?a=${x.address}` }, "See them ↗"))))),
  ];
}

export function signerPage(d) {
  const want = (new URLSearchParams(location.search).get("a") || "").toUpperCase();
  const valid = /^[CG][A-Z2-7]{55}$/.test(want);
  const input = h("input", { name: "a", "aria-label": "Address of a signer", placeholder: "Paste the address of an admin, key or multisig…", autocomplete: "off", spellcheck: "false", required: "", value: want });
  return [
    pagehead("SIGNER", "One address, every contract", "What one signer", "controls.", "The same key often stands behind many contracts. Pick one to see all of them, what it can do to each, and whether it needs anyone else."),
    h("section", { style: "margin-bottom:55px" },
      h("form", { class: "search", action: "signer.html", method: "get" }, input, h("button", { class: "btn", type: "submit" }, "SHOW IT")),
      want && !valid ? h("p", { class: "summary" }, "Enter a Stellar address: 56 characters, starting with G or C.") : null,
      h("div", { style: "margin-top:22px" }, valid ? signerResult(d, want) : widestTable(d))),
  ];
}
