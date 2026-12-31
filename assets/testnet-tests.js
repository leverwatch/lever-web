// The guard and exit sections of the home page, with the tests a visitor can run on testnet.

import { explorerTx } from "./read.js";
import { h, status } from "./dom.js";

// Lever's own testnet test of the guard, recorded in lever-contracts/deployments/testnet-guard-proof.json.
const GUARD_REPO = "https://github.com/leverwatch/lever-contracts#guard";
const GUARD = {
  id: "CD5VNWKC7VY5GVR5C5VGK42OE5DAGT6FNFDLB5GIP3XG6QONYDBMDVLW",
  fee: { plain: "3aec7ed1a817a5967ed48f82e6056bc5e2501209c492d5e6eb193ef13540449b", guarded: "be2d1d0a41238517cc1dab92c8feb6edcabbea99292fbb77ed4111553063da38" },
  code: { plain: "bb813305b4a6d07edb9087cbed83841f1ea8484a5aedb27d4e427e9da054a630", guarded: "430a5c88300416f0f60c3c26d5b59d82b0221435a818b8f91db347ffe0276836" },
};

export function guardSection() {
  const card = (ok, title, verdict, text) => h("div", { class: `finding-card${ok ? " held" : ""}` },
    h("div", { class: "eyebrow" }, title),
    h("p", {}, status(ok ? "good" : "danger", verdict)),
    h("p", {}, text),
    h("div", { class: "finding-links" }, [["fee", "Fee raised ↗"], ["code", "Code replaced ↗"]].map(([k, label]) =>
      h("a", { class: "proof-link", href: explorerTx(GUARD[k][ok ? "guarded" : "plain"]), rel: "noopener", target: "_blank" }, label))));
  return h("section", { id: "guard", style: "margin-bottom:56px" },
    h("div", { class: "sectiontop" },
      h("div", {}, h("div", { class: "eyebrow" }, "Lever Guard · testnet"), h("h2", {}, "Stop a payment if the contract changes.")),
      h("p", {}, "On Stellar you can approve a payment and let someone else send it later. Your approval names the contract, not its code or its fee. We approved the same 100 XLM payment twice, changed the contract, then sent both. We did it once with the fee raised to 90%, and once with new code.")),
    h("div", { class: "finding-grid" },
      card(false, "Without the guard", "Goes through", "Both times the shop gets 10 XLM and the contract's admin takes 90."),
      card(true, "With the guard", "Refused", "Both times the contract is not what the user approved. The user loses nothing.")),
    guardTest(),
    h("p", { class: "muted tiny" }, "The guard holds only the contracts and settings you name, and a setting must be one the contract lets others read. ",
      h("a", { class: "proof-link", href: GUARD_REPO, rel: "noopener", target: "_blank" }, "How it works ↗")));
}

// The same test, run by the visitor's browser with throwaway testnet accounts.
function guardTest() {
  const out = h("div", { "aria-live": "polite" });
  const button = h("button", { type: "button", class: "btn outline small" }, "RUN THIS TEST NOW");
  const xlm = (n) => `${Math.round(n)} XLM`;
  const lines = {
    ready: () => "A payment contract with a 1% fee is on testnet",
    before: (e) => `Through the guard, nothing changed: goes through, the shop gets ${xlm(e.shop)}`,
    approved: () => "The user approved the same 100 XLM payment twice, plain and guarded",
    changed: (e) => (e.trial === "fee" ? "The contract's admin raised the fee to 90%" : "The contract's admin replaced the code"),
    guarded: (e) => `With the guard, the user loses ${xlm(e.lost)}`,
    plain: (e) => `Without it, the shop gets ${xlm(e.shop)} and the admin takes ${xlm(e.admin)}`,
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    const waiting = h("p", { class: "quick-wait" }, "Loading the Stellar SDK…");
    const lists = Object.fromEntries([["fee", "The fee is raised"], ["code", "The code is replaced"]].map(([k, title]) => [k, [title, h("ul", { class: "quick-roles" })]]));
    out.replaceChildren(h("div", { class: "quick" }, Object.values(lists).map(([title, list]) => h("div", {}, h("div", { class: "eyebrow" }, title), list)), waiting));
    const started = performance.now();
    try {
      const at = (f) => new URL(`assets/guard-test/${f}`, location.href);
      const bytes = async (f) => new Uint8Array(await (await fetch(at(f))).arrayBuffer());
      const [{ runGuardTest }, pay, swapped] = await Promise.all([import(at("run.js")), bytes("pay.wasm"), bytes("pay-swapped.wasm"), loadScript(at("stellar-sdk.min.js"))]);
      waiting.textContent = "Making test accounts and sending transactions on Stellar testnet, about a minute…";
      await runGuardTest(window.StellarSdk, { guard: GUARD.id, pay, swapped }, (e) => {
        if (!lines[e.step]) return;
        const mark = { guarded: ["good", "Refused"], plain: ["danger", "Goes through"] }[e.step];
        lists[e.trial][1].append(h("li", {}, mark ? [status(...mark), " "] : null, lines[e.step](e), e.hash ? [" ", h("a", { class: "proof-link", href: explorerTx(e.hash), rel: "noopener", target: "_blank" }, "transaction ↗")] : null));
      });
      waiting.textContent = `Done in ${Math.round((performance.now() - started) / 1000)} seconds. Every transaction above was just sent from this page.`;
    } catch (e) {
      waiting.textContent = `The test stopped: ${String(e.message || e).split("\n")[0]} Testnet may be busy; you can run it again.`;
    } finally {
      button.disabled = false;
    }
  });
  return h("div", { style: "margin:16px 0 10px;display:grid;gap:10px" },
    h("div", { class: "quick-row" }, button, h("span", { class: "muted tiny" }, "About a minute, on Stellar testnet. No wallet: it makes its own test accounts.")), out);
}

// Lever's own testnet run of the exit, recorded in lever-contracts/deployments/testnet-exit-proof.json.
const EXIT_REPO = "https://github.com/leverwatch/lever-contracts#exit";
const EXIT = {
  id: "CCGOE7GA6UG6EBA2PAKCCSYZCP3IOYPIE7PYTSMRMRG4NUVMOZCGJYV2",
  out: "945d932def68d721646531195a44793901e8a0927d89121fb6efc7760be5e472",
  late: "84e1b1d35ac7c09b1c868eca0ff1142aa17465f742b9f4a0909bb38f4c069cac",
};

export function exitSection() {
  const card = (ok, title, verdict, text, hash) => h("div", { class: `finding-card${ok ? " held" : ""}` },
    h("div", { class: "eyebrow" }, title),
    h("p", {}, status(ok ? "good" : "danger", verdict)),
    h("p", {}, text),
    h("div", { class: "finding-links" }, h("a", { class: "proof-link", href: explorerTx(hash), rel: "noopener", target: "_blank" }, "The withdrawal ↗")));
  return h("section", { id: "exit", style: "margin-bottom:56px" },
    h("div", { class: "sectiontop" },
      h("div", {}, h("div", { class: "eyebrow" }, "Lever Exit · testnet"), h("h2", {}, "Get out before the new code arrives.")),
      h("p", {}, "Some pools announce new code days before it goes live. That helps only the people who notice. With Lever Exit you sign your withdrawal in advance. Once new code is waiting, anyone can send it for you: the money goes to you, and they earn the small tip you chose. Here two people saved 1,000 XLM each in the same pool, and its admin scheduled code that keeps every withdrawal.")),
    h("div", { class: "finding-grid" },
      card(false, "Signed nothing", "Too late", "The new code goes live. This person withdraws 1,000 XLM and gets nothing. The admin gets it all.", EXIT.late),
      card(true, "Signed an exit order", "Out in time", "A stranger sends the withdrawal while the new code is still waiting. This person gets 1,000 XLM back and pays a tip of 0.5.", EXIT.out)),
    exitTest(),
    h("p", {}, "It has also worked once on mainnet, with about $4 of our own: out of a real Aquarius pool on 31 Dec 2026, 22 hours before the pool's new code could go live. ",
      h("a", { class: "proof-link", href: "https://stellar.expert/explorer/public/tx/99503e6f5439c8cb30f700d4ee18de2d1746f73d351adf2e1be927747c4aaa5e", rel: "noopener", target: "_blank" }, "The mainnet withdrawal ↗")),
    h("p", { class: "muted tiny" }, "It helps only if the new code has to wait, and if one of the watchers you named reports it in time. The first three watchers are all run by Lever. No outside audit. ",
      h("a", { class: "proof-link", href: EXIT_REPO, rel: "noopener", target: "_blank" }, "How it works ↗")));
}

// The same test, run by the visitor's browser with throwaway testnet accounts.
function exitTest() {
  const out = h("div", { "aria-live": "polite" });
  const button = h("button", { type: "button", class: "btn outline small" }, "RUN THIS TEST NOW");
  const xlm = (n) => `${(Math.round(Math.max(0, n) * 100) / 100).toLocaleString("en-US")} XLM`;
  const lines = {
    saved: () => "Two people saved 1,000 XLM each in the same pool",
    signed: () => "One of them signed an exit order, named three watchers and left it on chain",
    early: () => "A stranger tried to send it before any alarm",
    scheduled: (e) => `The pool's admin scheduled new code. Here it waits ${e.wait} seconds`,
    alarm: () => "Two watchers stayed silent. The third saw the new code and raised the alarm",
    out: (e) => `The stranger sent the order. Its owner got ${xlm(e.got)}, and the stranger earned ${xlm(e.earned)} after the network fee`,
    live: () => "The new code went live",
    late: (e) => `The other person withdrew 1,000 XLM and got ${xlm(e.got)}. The admin got ${xlm(e.taken)}`,
  };
  const marks = { early: ["good", "Refused"], out: ["good", "Out in time"], late: ["danger", "Too late"] };
  button.addEventListener("click", async () => {
    button.disabled = true;
    const waiting = h("p", { class: "quick-wait" }, "Loading the Stellar SDK…");
    const list = h("ul", { class: "quick-roles" });
    out.replaceChildren(h("div", { class: "quick" }, list, waiting));
    const started = performance.now();
    try {
      const at = (f) => new URL(`assets/${f}`, location.href);
      const bytes = async (f) => new Uint8Array(await (await fetch(at(f))).arrayBuffer());
      const [{ runExitTest }, pool, swapped] = await Promise.all([import(at("exit-test/run.js")), bytes("exit-test/pool.wasm"), bytes("exit-test/pool-swapped.wasm"), loadScript(at("guard-test/stellar-sdk.min.js"))]);
      waiting.textContent = "Making test accounts and sending transactions on Stellar testnet, about a minute and a half…";
      await runExitTest(window.StellarSdk, { exit: EXIT.id, pool, swapped }, (e) => {
        const mark = marks[e.step];
        list.append(h("li", {}, mark ? [status(...mark), " "] : null, lines[e.step](e), e.hash ? [" ", h("a", { class: "proof-link", href: explorerTx(e.hash), rel: "noopener", target: "_blank" }, "transaction ↗")] : null));
      });
      waiting.textContent = `Done in ${Math.round((performance.now() - started) / 1000)} seconds. Every transaction above was just sent from this page.`;
    } catch (e) {
      waiting.textContent = `The test stopped: ${String(e.message || e).split("\n")[0]} Testnet may be busy; you can run it again.`;
    } finally {
      button.disabled = false;
    }
  });
  return h("div", { style: "margin:16px 0 10px;display:grid;gap:10px" },
    h("div", { class: "quick-row" }, button, h("span", { class: "muted tiny" }, "About a minute and a half, on Stellar testnet. No wallet: it makes its own test accounts.")), out);
}

const loadScript = (src) => new Promise((ok, no) => {
  const s = document.createElement("script");
  s.src = src;
  s.onload = ok;
  s.onerror = () => no(new Error("the Stellar SDK did not load."));
  document.head.append(s);
});
