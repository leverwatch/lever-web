// The Check page: every contract a transaction can run, before it is signed.

import { short, keysText, knownContract, signerLine, waitingLine } from "./read.js";
import { h, fmt, status, getJSON, idLine, levelOf, pausedBy, explorerContract } from "./dom.js";
import { checkTransaction, stillKnown, whatToDo } from "./guard.js";
import { pinsFor } from "./pins.js";
import { worstCase } from "./loss.js";
import { nextVersion } from "./next.js";

function signResult(d, r) {
  const roleLine = (c) => {
    if (c.sac) return null;
    if (c.pending && c.known && c.known.calls_off) return waitingLine(c.known);
    const k = stillKnown(c);
    if (k && k.signers && ["warn", "danger"].includes(c.verdict.level)) return signerLine(k);
    if (c.verdict.level !== "warn" && c.verdict.level !== "danger") return null;
    const stored = (c.roles || []).filter((x) => !x.pending).slice(0, 3).map((x) => `${x.path} ${short(x.address)}${x.keys && x.keys.n ? ` · ${keysText(x.keys.n, x.keys.of)}` : ""}`);
    return stored.length ? `Stored roles, not confirmed as the upgrade signer: ${stored.join("; ")}` : "No role-like address in its instance storage";
  };
  return [
    h("section", { class: `panel sign-summary${r.contracts.some((c) => ["danger", "warn", "unknown"].includes(c.verdict.level)) ? "" : " calm"}`, "aria-live": "polite" },
      h("div", { class: "eyebrow" }, r.tx.call && r.tx.call.function ? `Calls ${r.tx.call.function} on ${(knownContract(d, r.tx.call.contract) || {}).name || short(r.tx.call.contract)}` : "Transaction"),
      h("h2", { class: "panel-title" }, r.summary),
      r.contracts.length ? h("p", {}, h("b", {}, "Before you sign: "), whatToDo(r.contracts)) : null,
      h("p", { class: "summary" }, r.tx.prepared
        ? "The contracts come from the transaction's own list of what it may touch, including contracts called by other contracts. Code, storage and keys were read live just now; nothing was signed or sent."
        : "This transaction was not prepared yet, so it was simulated to find every contract it would call. Code, storage and keys were read live just now; nothing was signed or sent."),
      r.more ? h("p", { class: "tiny muted" }, `${r.more} more contracts were not read.`) : null),
    lossPanel(r),
    r.contracts.some((c) => c.pending) ? nextPanel(r) : null,
    h("div", { class: "register" }, r.contracts.map((c) => h("div", { class: "sign-row" },
      h("div", {}, h("div", { class: "protocol" }, c.sac && c.asset ? `${c.asset} asset` : (c.known && c.known.name) || (c.sac ? "Stellar asset contract" : "Contract"), c.called ? h("span", { class: "muted tiny" }, " · the one you call") : null), idLine(c.id)),
      h("div", {}, h("div", {}, c.verdict.text), roleLine(c) ? h("div", { class: "muted tiny" }, roleLine(c)) : null, pausedBy(c) ? h("div", { class: "muted tiny" }, pausedBy(c)) : null),
      h("div", {}, status(...levelOf(c.verdict))),
      h("div", {}, h("a", { class: "proof-link", href: c.known && c.known.mapped ? `contract.html?id=${c.id}` : `index.html?check=${c.id}` }, c.known && c.known.mapped ? "Full report ↗" : "Look closer ↗"), h("div", { class: "tiny links" }, h("a", { class: "proof-link", href: explorerContract(c.id), rel: "noopener", target: "_blank" }, "Explorer ↗")))))),
    h("p", { class: "summary" }, "This says who could change each contract, not whether it is safe or honest. A contract that cannot be changed can still have bugs."),
    r.contracts.length ? pinsPanel(d, r) : null,
  ].filter(Boolean);
}

// The most this signature lets out, and what it leaves to the contracts. Drawn when its reads are done.
function lossPanel(r) {
  const panel = h("section", { class: "panel worst", "aria-live": "polite" }, h("div", { class: "eyebrow" }, "Worst case"), h("p", { class: "quick-wait" }, "Reading what this signature allows…"));
  worstCase(r).then((approvals) => {
    if (!approvals) return panel.remove();
    panel.replaceChildren(
      h("div", { class: "eyebrow" }, "Worst case"),
      ...approvals.flatMap((a) => [
        h("h2", { class: "panel-title" }, a.title),
        ...a.lines.map((x) => h("p", {}, x)),
        a.guard ? h("p", {}, h("a", { class: "proof-link", href: "index.html#guard" }, "See the guard stop this ↗")) : null,
      ].filter(Boolean)),
      h("p", { class: "muted tiny" }, "Not counted: the network fee, allowances you gave earlier, and money these contracts already hold for you."));
  }).catch((e) => panel.replaceChildren(h("div", { class: "eyebrow" }, "Worst case"), h("p", {}, `Could not work it out: ${String(e.message || e)}`)));
  return panel;
}

// The same call under code that is scheduled but not live yet. Drawn when both simulations are done.
function nextPanel(r) {
  const title = () => h("div", { class: "eyebrow" }, "Next version");
  const panel = h("section", { class: "panel worst", "aria-live": "polite" }, title(), h("p", { class: "quick-wait" }, "Trying the waiting code on this call…"));
  nextVersion(r).then((n) => {
    if (!n) return panel.remove();
    panel.replaceChildren(title(), h("h2", { class: "panel-title" }, n.title), ...n.lines.map((x) => h("p", {}, x)),
      h("p", { class: "muted tiny" }, `Simulated on mainnet at ledger ${fmt(n.ledger)}; nothing was signed or sent. ${n.same ? "The same result for this call does not prove the new code is safe." : "The result can change with the amount and the moment."}`));
  }).catch((e) => panel.replaceChildren(title(), h("p", {}, `Could not try it: ${String(e.message || e)}`)));
  return panel;
}

// From the check to the guard: what each contract is held to if you approve the call through it.
function pinsPanel(d, r) {
  const out = h("div", { "aria-live": "polite" });
  const button = h("button", { type: "button", class: "btn outline small" }, "MAKE THE PINS");
  const nameOfPin = (id) => (knownContract(d, id) || {}).name || "Contract";
  button.addEventListener("click", async () => {
    button.disabled = true;
    out.replaceChildren(h("p", { class: "quick-wait" }, "Reading each contract's code and settings from mainnet…"));
    try {
      const { pins, left } = await pinsFor(r);
      const json = JSON.stringify(pins.map((p) => ({ ...p, settings: p.settings.map(({ read, value }) => ({ read, value })) })), null, 1);
      out.replaceChildren(
        h("ul", { class: "quick-roles pins" }, pins.map((p) => h("li", {},
          h("b", {}, nameOfPin(p.contract)), " ", h("span", { class: "mono muted" }, short(p.contract)),
          h("div", {}, "code ", h("span", { class: "mono" }, `${p.code.slice(0, 16)}…`)),
          p.settings.length ? p.settings.map((s) => h("div", {}, h("span", { class: "mono" }, `${s.read}()`), " is ", h("span", { class: "mono" }, s.shown.replace(/[CG][A-Z2-7]{55}/g, short)))) : h("div", { class: "muted" }, "no setting it lets others read")))),
        h("div", { class: "quick-row" }, h("button", { type: "button", class: "btn outline small", "data-copy": json }, "COPY AS JSON"), left ? h("span", { class: "muted tiny" }, `${left} more could not be pinned.`) : null));
    } catch (e) {
      out.replaceChildren(h("p", { class: "summary" }, `Could not read them: ${String(e.message || e)}`));
    } finally {
      button.disabled = false;
    }
  });
  return h("div", { class: "panel", style: "margin-top:26px" },
    h("div", { class: "eyebrow" }, "Lever Guard"),
    h("h2", { class: "panel-title" }, "Hold them to what you checked."),
    h("p", {}, "Lever's guard contract refuses a call if a contract's code or settings are no longer the ones you pinned. This makes the pins for this transaction: the contract you call, and the others whose code can be replaced."),
    h("div", { class: "quick-row" }, button, h("a", { class: "proof-link", href: "index.html#guard" }, "See the guard refuse a payment ↗")),
    out,
    h("p", { class: "muted tiny" }, "The guard is on testnet only and has had no outside audit, so nothing here is sent on mainnet. A setting that moves by itself would also stop the call: drop it."));
}

export async function signPage(d) {
  const box = h("textarea", { id: "tx", rows: "5", "aria-label": "Transaction XDR", placeholder: "Paste the transaction your wallet or app shows you (XDR, a long block of text)…", spellcheck: "false", autocomplete: "off" });
  const out = h("div", { id: "sign-out" });
  const button = h("button", { class: "btn", type: "submit" }, "CHECK IT");
  let turn = 0;
  const run = async () => {
    const xdr = box.value.trim();
    if (!xdr) return;
    const mine = ++turn;
    button.disabled = true;
    out.replaceChildren(h("p", { class: "quick-wait" }, "Reading every contract this transaction can run…"));
    try {
      const r = await checkTransaction(xdr, { known: (id) => knownContract(d, id) });
      if (mine === turn) out.replaceChildren(...signResult(d, r));
    } catch (e) {
      if (mine === turn) out.replaceChildren(h("div", { class: "quick" }, status("uncertain", "Could not check"), h("p", {}, String(e.message || e))));
    } finally {
      if (mine === turn) button.disabled = false;
    }
  };
  const form = h("form", { class: "sign-form" }, box, button);
  form.addEventListener("submit", (e) => { e.preventDefault(); run(); });
  const examples = await getJSON("assets/examples.json").catch(() => []);
  const row = h("div", { class: "sign-examples" }, h("span", { class: "muted tiny" }, "No transaction at hand? Try one:"), examples.map((x) => {
    const b = h("button", { type: "button", class: "btn outline small", title: x.note }, x.label);
    b.addEventListener("click", () => { box.value = x.xdr; run(); });
    return b;
  }));
  // sign.html#tx=<XDR> checks a transaction, and #try=1 the first example, with no click
  const hash = new URLSearchParams(location.hash.slice(1));
  const given = hash.get("tx") || (examples[Number(hash.get("try")) - 1] || {}).xdr;
  // opened from a link, so bring the answer into view when it is ready
  if (given) { box.value = given; setTimeout(async () => { await run(); out.scrollIntoView({ block: "start" }); }, 0); }
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / CHECK A TRANSACTION"), h("div", { class: "eyebrow" }, "Live, in your browser"), h("h1", { class: "h1" }, "Check before", h("br"), h("span", { class: "serif" }, "you sign.")),
        h("p", { class: "lead" }, "One transaction can run many contracts you never see. Paste it here to find every contract it calls, who can change each one, and whether new code is already scheduled. No wallet needed, and nothing is signed or sent."))),
    h("section", { style: "margin-bottom:55px" }, form, row, out,
      h("div", { class: "panel", style: "margin-top:26px" },
        h("div", { class: "eyebrow" }, "For wallets and apps"),
        h("p", {}, "The same check is a small module with no dependencies:"),
        h("pre", { class: "mono codebox" }, `import { checkTransaction } from "${new URL("assets/guard.js", location.href).href}";\n\nconst { summary, contracts } = await checkTransaction(envelopeXdr);\n// contracts: [{ id, verdict: { level: "danger" | "warn" | "fixed" | "asset" | "unknown", text }, … }]`))),
  ];
}
