// The full report of one mapped contract.

import {
  short, cap, plural, keysText, afterLabel, activeRoles, primaryRole, finalKeys, controlText, controlVerdict,
  networkFreeze, pauseVerdict, callerText, canCallAlone, headlineFinding, docsHeading, explorerMainnetTx,
  activityOf, activityLine, priced, holdingsOf, heldElsewhere, waitText, dateOf, nameOf,
} from "./read.js";
import { h, explorerAccount, safeUrl, fmt, status, h2 } from "./dom.js";
import { STRKEY_C, loadChecks } from "./data.js";

function chain(d, r) {
  const role = primaryRole(r);
  const steps = [{ title: short(r.contract), sub: nameOf(d, r.contract) || "Contract", cls: "root" }];
  const edges = [];
  if (!role) return { steps, edges, text: "No role-like address is stored in this contract's instance storage." };
  edges.push(role.path);
  const held = role.held_by || {};
  if (held.kind === "contract") {
    steps.push({ title: short(role.address), sub: `Contract (${(held.contract_kind || "unknown").replace(/_/g, " ")})` });
    const k = finalKeys(held);
    if (k) {
      const owner = held.inner[0];
      edges.push(owner.path);
      steps.push({ title: short(owner.address), sub: "Stellar account" });
      edges.push("signers");
      steps.push({ title: keysText(k.n, k.of), sub: `Medium threshold ${k.threshold}`, cls: "key" });
    }
  } else {
    steps.push({ title: short(role.address), sub: held.kind === "keys" || held.kind === "locked" ? "Stellar account" : (held.kind || "").replace(/_/g, " ") });
    if (held.kind === "keys") {
      edges.push("signers");
      steps.push({ title: keysText(held.needed, held.of), sub: `Medium threshold ${held.threshold}`, cls: "key" });
    } else if (held.kind === "locked") {
      edges.push("signers");
      steps.push({ title: "No usable signer", sub: "Locked", cls: "locked" });
    }
  }
  const k = finalKeys(held);
  const text = k
    ? `The contract stores ${role.path}; following it ends at ${keysText(k.n, k.of)}.`
    : held.kind === "locked"
      ? `The contract stores ${role.path}, an account nobody can sign for.`
      : held.kind === "contract"
        ? `The contract stores ${role.path}, a contract Lever does not reduce to one set of keys.`
        : `The contract stores ${role.path}.`;
  return { steps, edges, text };
}

function authorityPanel(d, r) {
  const { steps, edges, text } = chain(d, r);
  const path = h("div", { class: `path${steps.length > 3 ? " long" : ""}`, role: "img", "aria-label": text });
  steps.forEach((s, i) => {
    if (i > 0) path.append(h("div", { class: "pedge", "aria-hidden": "true" }, h("span", {}, edges[i - 1] || "")));
    path.append(h("div", { class: `pnode ${s.cls || ""}` }, h("b", {}, s.title), h("small", {}, s.sub)));
  });
  const role = primaryRole(r);
  const k = role && finalKeys(role.held_by);
  const alone = canCallAlone(r);
  return h("section", { class: "panel dark" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Authority path / read from the chain"), h("h2", {}, k && k.n === 1 ? "One path, one key." : "Who stands behind it.")), k ? status(k.n === 1 ? "danger" : "uncertain", k.n === 1 ? "High control" : "Multisig") : null),
    path,
    alone.length ? [h("div", { class: "sub" }, `${role.path} alone can call, confirmed by simulation`), h("ul", { class: "cancall" }, alone.map((n) => h("li", {}, n)))] : null,
    h("div", { class: "summary" }, text),
    elsewhere(d, r));
}

function elsewhere(d, r) {
  const list = heldElsewhere(d.reports, r.contract);
  if (!list.length) return null;
  return [h("div", { class: "sub" }, "This contract also holds"), h("ul", { class: "cancall" }, list.map((x) => h("li", {}, h("a", { href: `contract.html?id=${x.contract}` }, `${x.path} of ${nameOf(d, x.contract)}`))))];
}

function signerPanel(d, r) {
  const role = primaryRole(r);
  const held = (role || {}).held_by || {};
  const k = finalKeys(held);
  const panel = h("section", { class: "panel" });
  const head = (title, b) => h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Signer anatomy"), h("h2", {}, title)), b);
  if (!role) {
    panel.append(head("No role found.", status("neutral", "Not found")), h("p", { class: "summary" }, "Lever found no address under a role-like name in this contract's instance storage. An admin kept elsewhere, such as in persistent storage, would not show here."));
    return panel;
  }
  if (held.kind === "locked") {
    panel.append(head("Nobody can sign.", status("good", "Locked")), h("p", { class: "mono tiny", style: "overflow-wrap:anywhere" }, role.address),
      h("p", { class: "summary" }, "The account's own key has weight 0 and there are no other signers, so no transaction can be authorized for it."));
    return panel;
  }
  const meter = h("div", { class: `keyrow${k && k.n > 1 ? " ok" : ""}`, "aria-hidden": "true" });
  for (let i = 0; i < Math.min((k || {}).of || 0, 12); i++) meter.append(h("i", { class: i < k.n ? "on" : "" }));
  panel.append(
    head(k ? (k.n === 1 ? "One key. No quorum." : `${k.n} keys of ${k.of}.`) : "Not reduced to keys.", k ? status(k.n === 1 ? "danger" : "uncertain", keysText(k.n, k.of)) : status("uncertain", controlVerdict(role))),
    h("div", { class: "eyebrow" }, `${role.path}${held.kind === "contract" ? " (a contract)" : ""}`),
    h("p", { class: "mono", style: "font-size:12px;overflow-wrap:anywhere" }, role.address),
    /^G[A-Z2-7]{55}$/.test(role.address) ? h("a", { class: "proof-link", href: explorerAccount(role.address), rel: "noopener", target: "_blank" }, "See its signers and thresholds on StellarChain ↗") : null,
    h("a", { class: "proof-link", href: `signer.html?a=${role.address}`, style: "display:block" }, "See everything this address controls ↗"),
    meter,
    k ? h("div", { class: "facts" },
      h("span", {}, "Keys needed to authorize a contract call"), h("b", {}, keysText(k.n, k.of)),
      h("span", {}, "Medium threshold (what contract calls use)", k.threshold === 0 ? h("small", { class: "note" }, "0 means any one key with weight can sign") : null), h("b", {}, String(k.threshold ?? "")),
      k.rewire != null ? [h("span", {}, "Keys needed to change its signers"), h("b", {}, String(k.rewire))] : [],
      k.other.length ? [h("span", {}, "Other signer types"), h("b", {}, String(k.other.length))] : []) : null,
    roleActivity(d, held.kind === "contract" && k ? held.inner[0].address : role.address),
    h("p", { class: "summary" }, held.kind === "contract"
      ? k
        ? `The role is held by an owner-controlled contract that ${held.can_replace_own_code ? "can" : "cannot"} replace its own code; the keys shown are its single owner's.`
        : "The role is held by a contract whose stored addresses Lever does not reduce to one owner, so no key count is shown."
      : "Source: Horizon account signers and thresholds. This is the account's signing setup, not a claim about who the people are."));
  return panel;
}

// What the account behind the role has sent, from Horizon history.
function roleActivity(d, address) {
  const e = activityOf(d.keys, address);
  if (!e) return null;
  const a = e.activity;
  if (!a) return h("p", { class: "summary" }, activityLine(e));
  const calls = a.privileged_calls || [];
  return h("div", { class: "activity" },
    h("div", { class: "sub" }, `Its history · Horizon, up to ${dateOf(a.as_of)}`),
    h("p", { style: "margin:6px 0 10px" }, activityLine(e)),
    h("div", { class: "facts" },
      h("span", {}, "Last transaction it sent"), a.last_sent ? h("a", { class: "proof-link", href: explorerMainnetTx(a.last_sent.tx), rel: "noopener", target: "_blank" }, `${dateOf(a.last_sent.time)} ↗`) : h("b", {}, "none read"),
      h("span", {}, `Contract calls in ${a.recent_days} days`), h("b", {}, `${fmt(a.contract_calls_recent)} to ${plural(a.contracts_called_recent, "contract")}`),
      h("span", {}, `Privileged-looking calls in ${a.history_days} days`), (calls.length + (a.grouped_calls || []).reduce((n, g) => n + g.count, 0)) ? h("a", { class: "proof-link", href: "alerts.html#history" }, `${fmt(calls.length + (a.grouped_calls || []).reduce((n, g) => n + g.count, 0))} ↗`) : h("b", {}, "0"),
      a.batched_calls ? [h("span", {}, "Calls found inside batches"), h("b", {}, fmt(a.batched_calls))] : []),
    a.complete ? null : h("p", { class: "muted tiny" }, `The read stopped at its page limit, back to ${dateOf(a.read_back_to)}; the counts cover only that far.`));
}

function functionsPanel(r) {
  const fns = r.admin_functions || [];
  const ok = fns.filter((f) => f.simulation && f.simulation.succeeded).length;
  const rows = fns.map((f) => {
    const s = f.simulation;
    let evidence = [status("neutral", "Not simulated")];
    if (s && s.succeeded) evidence = [status("good", "Confirmed"), h("div", { class: "proof" }, `Simulation · L ${fmt(s.ledger)}`), s.wait ? h("div", { class: "proof" }, `Writes ${s.wait.key}: the next step waits ${waitText(s.wait.seconds)}`) : null];
    else if (s) evidence = [status("uncertain", "Simulation failed"), h("div", { class: "proof" }, (s.error || "").replace("HostError: ", ""))];
    return h("tr", {}, h("td", { class: "mono" }, f.signature), h("td", { "data-label": "What it does" }, cap(f.meaning)), h("td", { "data-label": "Who must sign", style: "overflow-wrap:anywhere" }, callerText(f)), h("td", { "data-label": "Evidence" }, evidence));
  });
  const title = !fns.length ? "No admin functions found." : activeRoles(r).length ? "What the admin can do." : "Functions that look like admin actions.";
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "panelhead" }, h("div", {}, h("div", { class: "eyebrow" }, "Callable surface / mainnet simulation"), h("h2", {}, title)), fns.length ? (activeRoles(r).length ? status("good", `${ok} confirmed`) : status("uncertain", "No role found")) : null),
    fns.length ? h("div", { class: "tablewrap" }, h("table", { class: "table" }, h("thead", {}, h("tr", {}, h("th", {}, "Function"), h("th", {}, "What it does"), h("th", {}, "Who must sign"), h("th", {}, "Evidence"))), h("tbody", {}, rows))) : null,
    h("p", { class: "summary" }, "Functions are found by name and signature, then each call is simulated on mainnet to see whose signature it needs; where a function takes its caller as an argument, every role and an address that holds no role are tried. Nothing is signed or sent. A failed simulation is not proof that a function is absent."));
}

function docsPanel(r, checks) {
  const hit = checks.find((c) => (c.data.manifest.contracts || []).some((x) => x.id === r.contract));
  const panel = h("section", { class: "panel" }, h("div", { class: "eyebrow" }, "Protocol description vs chain"));
  if (!hit) {
    panel.append(h2("No manifest checked."), h("p", { class: "summary" }, "Lever has not checked a powers manifest for this contract."));
    return panel;
  }
  const mc = hit.data.manifest.contracts.find((x) => x.id === r.contract);
  const results = (hit.data.check.results || []).filter((x) => x.contract === `${mc.name} (${mc.id})`);
  const unclaimed = (hit.data.check.unclaimed || []).filter((u) => u.includes(`(${r.contract}): `)).map((u) => afterLabel(u, r.contract));
  const quoted = (mc.claims || []).map((c, i) => ({ c, res: results[i] })).filter((x) => x.c.source && x.c.source.quote);
  const verdictText = { matches: "matches the chain", differs: "differs from the chain", cannot_check: "cannot be checked from the chain" };
  panel.append(
    h2(docsHeading(results, unclaimed)),
    h("div", { class: "compare" },
      h("div", {}, h("h3", {}, "Public docs say"), quoted.length
        ? quoted.map(({ c, res }) => h("p", {}, `“${c.source.quote}”`,
            safeUrl(c.source.url) ? h("span", { class: "claim-src" }, h("a", { href: c.source.url, rel: "noopener", target: "_blank" }, new URL(c.source.url).host)) : null,
            res ? h("span", { class: "claim-src" }, `This claim ${verdictText[res.verdict] || res.verdict}.`) : null))
        : h("p", {}, "No quoted claim.")),
      h("div", {}, h("h3", {}, "Seen on chain, not in the docs"), unclaimed.length ? unclaimed.map((u) => h("p", {}, u)) : h("p", {}, "Nothing left out."))),
    h("p", { class: "summary" }, hit.data.manifest.author));
  return panel;
}

function evidencePanel(r) {
  const nf = r.network_freeze || {};
  return h("section", { class: "panel" },
    h("div", { class: "eyebrow" }, "Evidence ledger"),
    h2("Follow the proof."),
    h("div", { class: "evidence" }, (r.evidence || []).map((e) => h("div", {}, h("b", {}, cap(e.claim)), h("span", {}, e.source)))),
    h("p", { class: "summary" }, nf.read === false
      ? "CAP-77: the freeze settings could not be read for this report."
      : `CAP-77: ${nf.frozen_keys_on_network} keys frozen on the network; ${(nf.touching_this || []).length ? `this contract is touched: ${nf.touching_this.join("; ")}` : "none touch this contract or its roles"}.`));
}

function heldValue(d, r, x) {
  const hh = ((holdingsOf(d.values, r.contract) || {}).holdings || []).find((y) => y.token === x.token);
  return hh && typeof hh.value === "number" ? `, worth ${priced(hh.value, d.values.oracle)}` : "";
}

function assetsPanel(d, r) {
  const a = r.asset_powers || [];
  if (!a.length) return null;
  return h("section", { class: "panel", style: "margin:18px 0" },
    h("div", { class: "eyebrow" }, "Powers outside the protocol"),
    h2("Who else can freeze its funds."),
    a.map((x) => x.unresolved
      ? h("div", { class: "asset-row" }, h("div", {}, h("b", {}, x.path), h("div", { class: "proof" }, `Could not be read: ${x.unresolved}`)), status("uncertain", "Not read"))
      : h("div", { class: "asset-row" },
          h("div", {}, h("b", {}, x.asset.split(":")[0]), h("div", { class: "proof" }, x.balance ? `Holds ${fmt(Number(x.balance.amount) / 1e7)}${heldValue(d, r, x)} · ${x.path}` : `No balance entry · ${x.path}`), x.note ? h("div", { class: "proof" }, x.note) : null),
          h("div", { class: "badges" },
            x.can_freeze_balance ? status("danger", "Issuer can freeze") : status("neutral", "Issuer cannot freeze"),
            x.can_claw_back_balance ? status("danger", "Can claw back") : status("neutral", "No clawback")))),
    h("p", { class: "summary" }, "Freezing needs the issuer's AUTH_REVOCABLE flag; clawback needs the clawback flag on this contract's own balance entry."));
}

export async function contractPage(d) {
  const want = new URLSearchParams(location.search).get("id");
  const f = headlineFinding(d.index.contracts, d.reports);
  const id = want && STRKEY_C.test(want) ? want : f ? f.id : (d.index.contracts || [])[0]?.id;
  const r = d.reports.get(id);
  if (!r) {
    return [h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Contract inspection"), h("h1", {}, "No published report for this contract."), h("p", { class: "lead" }, "Lever maps any contract on demand from the command line:"), h("p", { class: "mono", style: "overflow-wrap:anywhere;margin:0 0 22px" }, `lever scan ${want || "<contract-id>"}`), h("a", { class: "btn outline", href: "index.html" }, "BACK TO THE REGISTER"))];
  }
  const checks = await loadChecks(d).catch(() => []);
  const name = nameOf(d, id);
  const replace = (r.code || {}).can_replace_own_code;
  const role = primaryRole(r);
  const k = role && finalKeys(role.held_by);
  const pause = pauseVerdict(r);
  const freeze = networkFreeze(r);
  const pending = (r.roles || []).filter((x) => x.pending === true);
  document.title = `${name} · Lever`;
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), ` / ${name.toUpperCase()}`), h("div", { class: "eyebrow" }, `Contract inspection · Stellar ${r.network}`),
        replace ? h("h1", { class: "h1" }, "The code can", h("br"), "be ", h("span", { class: "serif red" }, "replaced.")) : h("h1", { class: "h1" }, "The code is", h("br"), h("span", { class: "serif" }, "fixed.")),
        h("p", { class: "address" }, id)),
      h("div", {}, replace ? status("danger", "Replaceable · confirmed") : status("neutral", "Cannot replace its own code"),
        h("p", { class: "muted tiny", style: "max-width:270px;margin:12px 0 0" }, replace ? `The Wasm imports ${(r.code.replace_via || []).join(" and ")}.` : r.code.kind === "wasm" ? "The Wasm imports no host function that replaces its code." : ""))),
    h("section", { class: "verdicts" },
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "01 / Who controls it"), h("div", { class: `vmain${k && k.n === 1 ? " red" : ""}` }, controlVerdict(role)), h("p", {}, controlText(role), pending.length ? ` Pending, not yet in force: ${pending.map((x) => x.path).join(", ")}.` : "")),
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "02 / Pause state"), h("div", { class: "vmain" }, pause.main), h("p", { class: "mono-wrap" }, pause.text)),
      h("div", { class: "verdict" }, h("div", { class: "vlabel" }, "03 / Network freeze"), h("div", { class: "vmain" }, freeze.main), h("p", {}, freeze.text))),
    h("div", { class: "layout2" }, authorityPanel(d, r), signerPanel(d, r)),
    functionsPanel(r),
    assetsPanel(d, r),
    h("div", { class: "layout2" }, docsPanel(r, checks), evidencePanel(r)),
    (r.delays || []).length || (r.notes || []).length ? h("section", { class: "panel", style: "margin:18px 0" }, h("div", { class: "eyebrow" }, "Protocol facts"), [...(r.delays || []), ...(r.notes || [])].map((x) => h("div", { class: "event", style: "grid-template-columns:1fr" }, h("div", {}, h("strong", {}, x.text), safeUrl(x.source) ? h("div", { class: "claim-src" }, h("a", { href: x.source, rel: "noopener", target: "_blank" }, x.source)) : h("div", { class: "claim-src" }, x.source))))) : null,
    h("section", { class: "panel", style: "margin-bottom:55px" }, h("div", { class: "eyebrow" }, "Limits"), (r.limits || []).map((l) => h("p", { class: "summary" }, l))),
  ];
}
