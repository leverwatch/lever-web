// The search box: a contract is read live in the browser, an account or a transaction opens its own page.

import { short, keysText, knownContract, signerLine } from "./read.js";
import { h, fmt, status } from "./dom.js";
import { quickCheck } from "./quick.js";
import { verdict, stillKnown } from "./guard.js";
import { isAccount } from "./wallet.js";
import { STRKEY_C } from "./data.js";

// One-click examples with three different answers: at once by one key, after a wait, never.
const TRY = [
  ["AllBridge", "CAWGFKEL4XSE7JHVZLFIXSDVK7HNI57VFU4OPVRV7NHECRXCZ3ZNDNTR"],
  ["An Aquarius pool", "CAB6MICC2WKRT372U3FRPKGGVB5R3FDJSMWSLPF2UJNJPYMBZ76RQVYE"],
  ["Blend's pool factory", "CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU"],
];

export function lookupForm(d) {
  const out = h("div", { id: "lookup-result", class: "tiny muted", "aria-live": "polite", style: "margin:9px 0 0" });
  const input = h("input", { id: "contract-address", "aria-label": "Stellar contract, account or transaction", placeholder: "Paste a contract, a transaction, or your own address…", autocomplete: "off", spellcheck: "false", required: "" });
  const form = h("form", { class: "search" }, input, h("button", { class: "btn", type: "submit" }, "CHECK IT ↗"));
  // index.html?check=C... opens with the quick check of that contract
  const wanted = new URLSearchParams(location.search).get("check");
  if (wanted && STRKEY_C.test(wanted.toUpperCase())) {
    input.value = wanted.toUpperCase();
    setTimeout(() => form.requestSubmit(), 0);
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    quickTurn++; // a check still running must not replace what this one shows
    const pasted = input.value.replace(/\s+/g, "");
    // anything long and base64 is a transaction; it goes in the fragment, which is never sent to a server
    if (pasted.length > 100 && /^[A-Za-z0-9+/=]+$/.test(pasted)) {
      location.href = `sign.html#tx=${encodeURIComponent(pasted)}`;
      return;
    }
    const v = pasted.toUpperCase();
    if (isAccount(v)) {
      location.href = `wallet.html#a=${v}`;
      return;
    }
    if (!STRKEY_C.test(v)) {
      out.textContent = "Enter a contract address (starting with C), your own address (starting with G) or a whole transaction (XDR).";
      return;
    }
    if (d.reports.has(v)) {
      location.href = `contract.html?id=${v}`;
      return;
    }
    runQuick(d, v, out);
  });
  const examples = h("div", { class: "sign-examples try" }, h("span", { class: "muted tiny" }, "Or try a sample address on mainnet:"), TRY.map(([label, id]) => {
    const b = h("button", { type: "button", class: "btn outline small" }, label);
    b.addEventListener("click", () => { input.value = id; form.requestSubmit(); });
    return b;
  }), h("a", { class: "proof-link", href: "wallet.html" }, "Check your own wallet ↗"));
  return [form, examples, out];
}

// Any contract, read live in the browser: can its code be replaced, and who is stored as a role.
let quickTurn = 0;
async function runQuick(d, id, out) {
  const mine = ++quickTurn;
  out.replaceChildren(h("span", { class: "quick-wait" }, "Reading the contract from Stellar mainnet…"));
  const started = performance.now();
  let q;
  try {
    q = await quickCheck(id);
  } catch (err) {
    if (mine !== quickTurn) return;
    out.replaceChildren(h("div", { class: "quick" }, status("uncertain", "Could not read"), h("p", {}, String(err.message || err))));
    return;
  }
  if (mine !== quickTurn) return; // a newer check was started while this one was reading
  const secs = ((performance.now() - started) / 1000).toFixed(1);
  const known = knownContract(d, id);
  const fresh = stillKnown({ ...q, known });
  const signers = fresh && fresh.signers && q.code && q.code.replaceVia.length ? signerLine(fresh) : "";
  const code = q.externalRef
    ? status("danger", "Code set by its owner")
    : q.sac
    ? status("neutral", "Stellar asset contract")
    : !q.code
      ? status("uncertain", "Code not read")
      : q.code.replaceVia.length
        ? status("danger", "Code can be replaced")
        : status("neutral", "Code is fixed");
  const keyText = (r) => {
    if (r.kind === "contract") return "held by a contract (the full report follows it)";
    if (!r.keys) return "signers not read";
    if (r.keys.missing) return "account does not exist";
    if (r.keys.locked) return "locked; nobody can sign";
    return keysText(r.keys.n, r.keys.of);
  };
  out.replaceChildren(h("div", { class: "quick" },
    h("div", { class: "eyebrow" }, `Live quick check · ledger ${fmt(q.ledger)} · read in ${secs} s`),
    h("p", { class: "quick-says" }, known ? h("b", {}, `${known.name}. `) : null, `${verdict({ ...q, known, now: Date.now() / 1000 }).text}.`),
    signers ? h("p", { class: "quick-signer" }, signers) : null,
    h("div", { class: "quick-row" }, code,
      q.externalRef ? h("span", { class: "muted tiny" }, `Its code is whatever ${short(q.externalRef.owner)} stores under "${q.externalRef.tag}", so that owner can change it.`) : null,
      q.code && q.code.replaceVia.length ? h("span", { class: "muted tiny" }, `The Wasm imports ${q.code.replaceVia.join(" and ")}.`) : null),
    q.roles.length
      ? h("ul", { class: "quick-roles" }, q.roles.map((r) => h("li", {}, h("b", {}, r.path), ` · ${short(r.address)} · ${keyText(r)}`, r.pending ? h("span", { class: "muted" }, " · pending, not yet in force") : null)))
      : h("p", { class: "muted tiny" }, "No role-like address in instance storage."),
    q.moreRoles ? h("p", { class: "muted tiny" }, `+${q.moreRoles} more role addresses not read here.`) : null,
    h("p", { class: "muted tiny quick-note" }, signers ? "The code, storage and keys were read just now. The upgrade signer comes from Lever's last published pass, which simulates the upgrade. For the full report run " : "A quick check reads the code, instance storage and account signers only. It does not simulate calls or follow contract holders. For the full report run ", h("span", { class: "mono" }, `lever scan ${id}`), ".")));
}
