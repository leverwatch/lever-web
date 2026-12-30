// Renders Lever's published data (data/latest.json -> data/<version>/...) into the pages.
// Text always goes in through textContent; only http(s) links are ever made clickable.
// What each page says is decided in read.js; this file only builds the DOM.

import {
  short, cap, plural, keysText, tidy, afterLabel, activeRoles, primaryRole, finalKeys, controlText,
  controlVerdict, codeLabel, pauseLabel, freezeLabel, networkFreeze, pauseVerdict, callerText,
  canCallAlone, statsOf, headlineFinding, runVerdict, runsSummary, CHANGE_KINDS, docsHeading,
  declarationState, mainnetSigned, trackRecord, explorerTx, explorerMainnetTx, CALL_KIND,
  activityOf, activityLine, historyOf, installedBy, historySplit, switchAround, installFindings, groupedOf, money, priced, holdingsOf, moneyRows, heldElsewhere, rolesSummary, waitText, upgradeWait, upgradeSummary, UPGRADE_VERDICT, censusCode, censusSigners, censusSummary, censusFilter, scheduled, utcMinute, confirmedUpgrade, oneKeyAtOnce, atOnce, upgradeSigner, matchSplit, settleChanged, versionsToAsk, dateOf, nameOf, knownContract, waitLines, signerLine, waitingLine, waitingNow,
} from "./read.js";
import { quickCheck } from "./quick.js";
import { checkTransaction, verdict, stillKnown, whatToDo } from "./guard.js";
import { pinsFor } from "./pins.js";
import { worstCase } from "./loss.js";
import { nextVersion } from "./next.js";
import { isAccount } from "./wallet.js";
import { h, explorerAccount, safeUrl, fmt, status, badge, pad2, h2, getJSON, idLine, levelOf, explorerContract } from "./dom.js";
import { walletPage, signerPage, signerLinks } from "./people.js";
import { forecastCard, forecastPage } from "./forecast-page.js";
import { earlyPage } from "./early-page.js";

const PAGE = document.body.dataset.page;
const STRKEY_C = /^C[A-Z2-7]{55}$/;

async function loadData() {
  const pointer = await getJSON("data/latest.json");
  if (typeof pointer.path !== "string" || !/^data\/\d{8}T\d{6}Z\/index\.json$/.test(pointer.path)) {
    throw new Error("data/latest.json does not point at a published version");
  }
  const base = pointer.path.replace(/index\.json$/, "");
  const index = await getJSON(pointer.path);
  const ok = (index.contracts || []).filter((c) => c.ok && STRKEY_C.test(c.id));
  const reports = new Map();
  await Promise.all(ok.map(async (c) => reports.set(c.id, await getJSON(`${base}reports/${c.id}.json`))));
  const files = index.watch_files || [];
  const runs = files.includes("runs.json") ? await getJSON(`${base}runs.json`).catch(() => null) : null;
  const alerts = files.includes("alerts.json") ? await getJSON(`${base}alerts.json`).catch(() => null) : null;
  let upgrades = files.includes("upgrade-check.json") ? await getJSON(`${base}upgrade-check.json`).catch(() => null) : null;
  const census = files.includes("census.json") ? await getJSON(`${base}census.json`).catch(() => null) : null;
  // the anchor log sits beside the versions, since each run appends to it
  const anchors = await getJSON("data/anchors.json").catch(() => null);
  if (upgrades && (upgrades.upgrades || []).some((x) => x.verdict === "not_named")) {
    const ask = versionsToAsk(Array.isArray(anchors) ? anchors : [], base.split("/")[1]);
    const earlier = await Promise.all(ask.map(async (version) => ({ version, doc: await getJSON(`data/${version}/upgrade-check.json`).catch(() => ({})) })));
    upgrades = settleChanged(upgrades, earlier);
  }
  // versions published before keys.json existed have none
  const keys = await getJSON(`${base}keys.json`).catch(() => null);
  const values = await getJSON(`${base}values.json`).catch(() => null);
  return { base, index, reports, runs, alerts, keys, values, upgrades, census, anchors: Array.isArray(anchors) ? anchors : null };
}

async function loadChecks(d) {
  const out = [];
  for (const c of d.index.checks || []) {
    if (!c.ok || !/^[a-z0-9-]+$/.test(c.name)) continue;
    out.push({ name: c.name, data: await getJSON(`${d.base}checks/${c.name}.json`) });
  }
  return out;
}

function runRow(x, number) {
  const v = runVerdict(x);
  return h("div", { class: "event" },
    h("time", { datetime: x.time }, dateOf(x.time).toUpperCase(), h("br"), `RUN ${pad2(number)}`),
    h("div", {}, h("strong", {}, v.headline), h("div", { class: "muted tiny" }, `${v.detail} · ledger ${fmt(x.ledger)}`)),
    badge(v.badge));
}

// ---------- page chrome ----------

function chrome(d) {
  const links = [["register", "index.html", "Register"], ["sign", "sign.html", "Check"], ["wallet", "wallet.html", "Wallet"], ["directory", "directory.html", "Directory"], ["manifests", "manifests.html", "Manifests"], ["alerts", "alerts.html", "Alerts"]];
  document.getElementById("top").replaceChildren(
    h("a", { class: "brand", href: "index.html" }, h("span", { class: "brandmark" }, "L"), "lever", h("span", { class: "eyebrow", style: "margin-left:5px" }, "/ STELLAR")),
    h("nav", { class: "nav", "aria-label": "Main" }, links.map(([p, href, label]) => h("a", { href, class: p === PAGE ? "active" : "", "aria-current": p === PAGE ? "page" : null }, label))),
    h("div", { class: "net" }, `STELLAR ${(d && d.index.network) || "MAINNET"}`.toUpperCase()),
  );
  const when = d && dateOf(d.index.generated);
  document.getElementById("foot").replaceChildren(
    h("span", {}, "LEVER / AUTHORITY REGISTER"),
    h("span", {}, when ? `DATA PUBLISHED · ${when.toUpperCase()}` : ""),
    h("span", {}, "READ THE CHAIN. NOT THE CLAIM."),
  );
}

// ---------- register (home) ----------

function stats(d) {
  const s = statsOf(d.reports.values());
  const cell = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, pad2(n)), h("span", {}, label));
  return h("section", { class: "stats stats4", "aria-label": "Summary" },
    cell(s.replaceable, "Code can be replaced", true), cell(s.oneKey, "Contracts with a 1-key role"),
    cell(s.locked, "Admins nobody can sign for", true), cell(s.signedCalls, "Admin calls whose signer simulation confirmed"));
}

// The largest upgrade waiting on mainnet now, with the time left before it can go live.
function waitingBanner(d) {
  const read = () => waitingNow(d.census, Date.now() / 1000);
  const w = read();
  if (!w) return null;
  const clock = h("b", { class: "waiting-left" });
  const tick = () => {
    const now = read();
    clock.textContent = now.left ? `Can go live in ${now.left}` : "Its wait is over: it may be live already";
  };
  tick();
  setInterval(tick, 30_000);
  return h("section", { class: "finding-card waiting", "aria-label": "New code waiting now" },
    h("div", { class: "eyebrow" }, `Happening now · read ${utcMinute(Date.parse(d.census.generated) / 1000)}`),
    h("h2", { class: "panel-title" }, w.title),
    h("p", {}, clock, ` (${w.ready}).`, w.who ? ` ${w.who}` : "", w.skippable ? " The wait can also be skipped: Lever did it in a simulation." : ""),
    h("div", { class: "finding-links" },
      h("a", { class: "proof-link", href: `directory.html?q=${encodeURIComponent(w.domain)}` }, "See the contracts and who signs ↗"),
      h("a", { class: "proof-link", href: "sign.html" }, "See what it changes for a swap ↗")));
}

// What the product has already done, each part linked to where it can be checked.
function recordBar(d) {
  const t = trackRecord(d.anchors, d.runs);
  if (!t.anchored && !t.runs) return null;
  const item = (n, label, href) => h("div", { class: "record-item" }, h("b", {}, typeof n === "number" ? fmt(n) : n), href ? h("a", { href }, label) : h("span", {}, label));
  return h("section", { class: "record", "aria-label": "What it has done so far" },
    h("div", { class: "eyebrow" }, "What it has done so far"),
    h("div", { class: "record-items" },
      item(t.anchored, `snapshot${t.anchored === 1 ? "" : "s"} anchored on Stellar testnet`, "alerts.html#record"),
      item(t.runs, `watcher run${t.runs === 1 ? "" : "s"} published`, "alerts.html#runs"),
      item(d.reports.size, "contracts mapped from mainnet", "#register"),
      d.census ? item(censusSummary(d.census).contracts, `directory contracts from ${censusSummary(d.census).projects} projects checked for upgrade powers`, "directory.html") : null,
      d.upgrades && upgradeSummary(d.upgrades).checked ? item(`${upgradeSummary(d.upgrades).consistent}/${upgradeSummary(d.upgrades).checked}`, `mainnet upgrades Lever could check in the last 7 days matched: ${matchSplit(upgradeSummary(d.upgrades))}`, "alerts.html#upgrades") : null,
      d.keys ? item(historySplit(historyOf(d.keys)).power.length, "code, control and fund calls on mapped contracts by their role accounts in 90 days", "alerts.html#history") : null,
      t.latest ? h("a", { class: "record-proof", href: explorerTx(t.latest.tx), rel: "noopener", target: "_blank" }, `Latest anchor · ${short(t.latest.tx)} ↗`) : null));
}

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
function findingsSection(d) {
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

// Lever's own testnet test of the guard, recorded in lever-contracts/deployments/testnet-guard-proof.json.
const GUARD_REPO = "https://github.com/leverwatch/lever-contracts#guard";
const GUARD = {
  id: "CD5VNWKC7VY5GVR5C5VGK42OE5DAGT6FNFDLB5GIP3XG6QONYDBMDVLW",
  fee: { plain: "3aec7ed1a817a5967ed48f82e6056bc5e2501209c492d5e6eb193ef13540449b", guarded: "be2d1d0a41238517cc1dab92c8feb6edcabbea99292fbb77ed4111553063da38" },
  code: { plain: "bb813305b4a6d07edb9087cbed83841f1ea8484a5aedb27d4e427e9da054a630", guarded: "430a5c88300416f0f60c3c26d5b59d82b0221435a818b8f91db347ffe0276836" },
};

function guardSection() {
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

function exitSection() {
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

// The contracts that hold money, and who could change, pause or replace them.
function moneySection(d) {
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

// One-click examples with three different answers: at once by one key, after a wait, never.
const TRY = [
  ["AllBridge", "CAWGFKEL4XSE7JHVZLFIXSDVK7HNI57VFU4OPVRV7NHECRXCZ3ZNDNTR"],
  ["An Aquarius pool", "CAB6MICC2WKRT372U3FRPKGGVB5R3FDJSMWSLPF2UJNJPYMBZ76RQVYE"],
  ["Blend's pool factory", "CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU"],
];

function lookupForm(d) {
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

// How the headline key is used, with its newest transaction one click away.
function heroActivity(d, f) {
  const e = activityOf(d.keys, f.role.address);
  const line = activityLine(e);
  if (!line) return null;
  const up = installedBy(d.keys, d.reports.get(f.id));
  const last = e.activity && e.activity.last_sent;
  const link = (tx, text) => h("a", { class: "proof-link", href: explorerMainnetTx(tx), rel: "noopener", target: "_blank" }, text);
  return h("div", { class: "finding-activity" },
    up && up.account === f.role.address ? h("p", {}, `On ${dateOf(up.time)} that key used it: its ${up.function} call installed the code running now. `, link(up.tx, "See the upgrade ↗")) : null,
    h("p", {}, line.replace(/^It /, "That key "), last ? [" ", link(last.tx, "See that transaction ↗")] : null));
}

function register(d) {
  const f = headlineFinding(d.index.contracts, d.reports);
  const right = f
    ? h("aside", { class: "hero-right" },
        h("div", { class: "finding-kicker" }, `MAINNET FINDING · ${nameOf(d, f.id).toUpperCase()}`),
        h("div", { class: "finding-number" }, `${f.k.n} `, h("span", { class: "red" }, "key.")),
        h("div", { class: "finding-copy" }, `One signature can replace the ${nameOf(d, f.id)}'s code. Its ${f.fn} call was simulated on mainnet and asked only for ${f.role.path}.`),
        heroActivity(d, f),
        h("div", { class: "evidence-line" }, h("span", {}, f.role.path.toUpperCase()), h("span", {}, keysText(f.k.n, f.k.of).toUpperCase())),
        h("div", { class: "evidence-line", style: "margin-top:0" }, h("span", {}, "SIMULATED ON MAINNET"), h("span", {}, `LEDGER ${fmt(f.ledger)}`)),
        h("div", { class: "finding-actions" },
          h("a", { class: "btn outline", href: `contract.html?id=${f.id}` }, "SEE THE EVIDENCE"),
          h("a", { class: "proof-link", href: explorerAccount(f.role.address), rel: "noopener", target: "_blank" }, "Check the signer on StellarChain ↗")))
    : null;

  const rows = (d.index.contracts || []).map((c) => {
    const r = d.reports.get(c.id);
    const label = h("div", {}, h("div", { class: "protocol" }, r ? h("a", { class: "protocol-link", href: `contract.html?id=${c.id}` }, `${c.protocol} ${c.name} `, h("span", { "aria-hidden": "true" }, "↗")) : `${c.protocol} ${c.name}`), idLine(c.id));
    if (!r) {
      return h("div", { class: "rrow" }, label, h("div", { "data-label": "Code" }, status("uncertain", "Not read")), h("div", { class: "owner", "data-label": "Control" }, c.error ? `Not read: ${c.error}` : "Not read"), h("div", {}), h("div", {}));
    }
    const role = primaryRole(r);
    const others = activeRoles(r).length - (role ? 1 : 0);
    const control = controlText(role) + (others > 0 ? ` · +${others} more role${others === 1 ? "" : "s"}` : "");
    return h("div", { class: "rrow" }, label,
      h("div", { "data-label": "Code" }, badge(codeLabel(r))),
      h("div", { class: "owner", "data-label": "Control" }, control),
      h("div", { "data-label": "Pause" }, badge(pauseLabel(r))),
      h("div", { "data-label": "Issuer freeze" }, badge(freezeLabel(r))));
  });

  const runs = Array.isArray(d.runs) ? d.runs : [];
  const watcher = h("section", { class: "bottomgrid" },
    h("div", {},
      h("div", { class: "eyebrow" }, "03 / Watcher log"),
      runs.length ? h("h2", {}, `${plural(runs.length, "run")} published.`, h("br"), h("span", { class: "serif" }, runsSummary(runs))) : h("h2", {}, "No watcher runs published yet."),
      runs.slice(0, 4).map((x, i) => runRow(x, runs.length - i))),
    h("aside", { class: "coverage" },
      h("div", { class: "eyebrow" }, "Monitoring status"),
      h("h3", {}, "Snapshots, not surveillance."),
      h("p", {}, runs.length ? `The last watcher run was on ${dateOf(runs[0].time)}. Lever shows only the runs it has published and claims nothing between them.` : "No watcher run has been published with this data."),
      h("div", { class: "mono" }, runs.length ? `LAST RUN · ${dateOf(runs[0].time).toUpperCase()}` : "NO RUNS")));

  return [
    waitingBanner(d),
    forecastCard(),
    h("section", { class: "hero" },
      h("div", {},
        h("div", { class: "eyebrow" }, `01 / Stellar authority register · ${d.reports.size} contracts mapped`),
        h("h1", { class: "h1" }, "Who holds the", h("br"), h("span", { class: "serif" }, "switch?")),
        h("p", { class: "lead" }, "See who can change, pause or drain a Stellar contract, or freeze the funds it holds, before you trust it with money. Every answer comes from the chain, with the evidence attached."),
        lookupForm(d)),
      right),
    recordBar(d),
    stats(d),
    findingsSection(d),
    guardSection(),
    exitSection(),
    moneySection(d),
    h("section", { id: "register" },
      h("div", { class: "sectiontop" },
        h("div", {}, h("div", { class: "eyebrow" }, "02 / Contract register"), h("h2", {}, "Authority, at a glance.")),
        h("p", {}, `Read from Stellar ${d.index.network}; published ${dateOf(d.index.generated)}. Select a contract to inspect its evidence.`)),
      h("div", { class: "register" }, h("div", { class: "thead", "aria-hidden": "true" }, h("span", {}, "Protocol / contract"), h("span", {}, "Code"), h("span", {}, "Who controls it"), h("span", {}, "Pause"), h("span", {}, "Issuer freeze")), rows)),
    watcher,
  ];
}

// ---------- contract ----------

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

async function contractPage(d) {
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

// ---------- manifests ----------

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

async function manifestsPage(d) {
  const checks = await loadChecks(d);
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / MANIFESTS"), h("div", { class: "eyebrow" }, "Claims against observed authority"), h("h1", { class: "h1" }, "Trust, then", h("br"), h("span", { class: "serif" }, "verify.")),
        h("p", { class: "lead" }, "A manifest is a protocol's own list of its powers. Lever checks each claim against the contract and lists the powers the manifest leaves out. A protocol can also sign its manifest on chain from an address that holds a role in the contract.")),
      h("div", {}, mainnetSigned(checks) ? status("good", "Signed on chain by a mainnet protocol") : status("uncertain", "No mainnet protocol has signed one yet"))),
    checks.map((c, i) => manifestSection(c, i)),
  ];
}

// ---------- alerts ----------

function recordPanel(d) {
  const t = trackRecord(d.anchors, d.runs);
  return h("section", { class: "panel", id: "record", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "Track record / anchored on Stellar testnet"),
    h("h2", { class: "panel-title" }, t.anchored ? `${plural(t.anchored, "snapshot")} anchored.` : "No snapshot anchored yet."),
    h("p", { class: "summary", style: "margin-top:0" }, "Since 22 Dec 2026, each scheduled watcher run publishes a new data version and records the SHA-256 of its file list (SHA256SUMS) in the Lever registry contract on Stellar testnet; a version whose anchor fails is not shown. Anyone can recheck every file against its transaction, with no account and no keys: node scripts/verify.mjs"),
    t.list.map((a) => h("div", { class: "event", style: "grid-template-columns:1fr auto" },
      h("div", {}, h("strong", {}, `Data version ${a.version}`), h("div", { class: "muted tiny" }, `SHA256SUMS ${a.sha256.slice(0, 16)}… · last watcher run at mainnet ledger ${fmt(a.data_ledger)} · anchored ${dateOf(a.time)}`)),
      h("a", { class: "status good", href: explorerTx(a.tx), rel: "noopener", target: "_blank" }, `Tx ${short(a.tx)} ↗`))));
}

// Privileged-looking calls found in the role accounts' history: past events, not watcher catches.
function historyPanel(d) {
  if (!d.keys) return null;
  const { power, grouped } = historySplit(historyOf(d.keys), groupedOf(d.keys));
  const accounts = (d.keys.accounts || []).filter((e) => e.activity);
  const unread = (d.keys.accounts || []).filter((e) => e.error);
  const partial = accounts.filter((e) => !e.activity.complete);
  const days = accounts[0] ? accounts[0].activity.history_days : 90;
  const roleText = (x) => rolesSummary(x.roles, (id) => nameOf(d, id));
  // the install of the running code is marked on the call that installed it; a commit naming it says so
  const installs = new Map();
  for (const id of d.reports.keys()) {
    const up = installedBy(d.keys, d.reports.get(id));
    if (up) installs.set(id, up);
  }
  const mark = (x) => {
    const up = installs.get(x.contract);
    if (!up || x.category !== "replace_code") return null;
    if (up.tx === x.tx && (up.steps === 1 || up.function.endsWith(x.function))) return "installed the code running now";
    const r = d.reports.get(x.contract);
    return x.code_hash && r.code && r.code.hash === x.code_hash ? "named the code running now" : null;
  };
  return h("section", { class: "panel", id: "history", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "History / found in Horizon, not caught by the watcher"),
    h("h2", { class: "panel-title" }, power.length ? `${plural(power.length, "code, control or fund call")} on mapped contracts in ${days} days.` : `No code, control or fund calls on mapped contracts in ${days} days.`),
    h("p", { class: "summary", style: "margin-top:0" }, `Every account that holds a role in a mapped contract (${plural(accounts.length, "account")} read${unread.length ? `, ${unread.length} could not be read` : ""}), and the calls it sent whose function name looks privileged, the same test used to list admin functions, including calls made from inside a batch. A name is a strong hint, not proof of what a call changed; each row links to its mainnet transaction. Calls on contracts Lever does not map, and pause and settings calls, are grouped below. Calls an admin authorized inside someone else's transaction do not appear.${partial.length ? ` ${plural(partial.length, "account")} sent so much that the read stopped at its page limit before ${days} days.` : ""}`),
    power.map((x) => h("div", { class: "event", style: "grid-template-columns:auto 1fr auto" },
      h("time", { datetime: x.time }, dateOf(x.time).toUpperCase()),
      h("div", {}, h("strong", { class: "mono" }, x.function), ` on ${nameOf(d, x.contract)}`,
        mark(x) ? h("span", { class: "status danger", style: "margin-left:8px" }, mark(x)) : null,
        h("div", { class: "muted tiny" }, `${CALL_KIND[x.category] || x.category}${x.via ? ` · inside a ${x.via} call` : ""} · sent by ${short(x.account)}, which holds ${roleText(x)}`)),
      h("a", { class: "status neutral", href: explorerMainnetTx(x.tx), rel: "noopener", target: "_blank" }, `Tx ${short(x.tx)} ↗`))),
    grouped.length ? [
      h("div", { class: "eyebrow", style: "margin-top:22px" }, `Other privileged calls · ${fmt(grouped.reduce((n, g) => n + g.count, 0))}, grouped by function (pause and settings calls, calls on contracts Lever does not map, and routine repeats)`),
      grouped.map((g) => h("div", { class: "event", style: "grid-template-columns:auto 1fr" },
        h("time", {}, `× ${fmt(g.count)}`),
        h("div", {}, h("strong", { class: "mono" }, g.function), h("div", { class: "muted tiny" }, `${CALL_KIND[g.category] || g.category} · ${plural(g.contracts, "contract")}${g.via ? ` · inside ${g.via} calls` : ""} · last on ${dateOf(g.latest)} · sent by ${short(g.account)}, which holds ${roleText(g)}`))))] : null);
}

// Every code upgrade the RPC still keeps, and whether its authorization matches who Lever names.
function upgradesPanel(d) {
  if (!d.upgrades) return null;
  const s = upgradeSummary(d.upgrades);
  const list = d.upgrades.upgrades || [];
  return h("section", { class: "panel", id: "upgrades", style: "margin-bottom:18px" },
    h("div", { class: "eyebrow" }, "Checked against real upgrades / every code replacement on mainnet the RPC keeps"),
    h("h2", { class: "panel-title" }, s.checked ? `${s.consistent} of ${s.checked} upgrades matched who Lever names${s.then ? ", or named at the time" : ""}.` : "No upgrade could be checked."),
    h("p", { class: "summary", style: "margin-top:0" }, `${plural(s.total, "code upgrade")} in ${plural(s.contracts, "contract")}, ledgers ${fmt(s.from)} to ${fmt(s.to)} (public RPC keeps about 7 days). For each one Lever read the transaction's own authorization entries and compared them with the signer its simulation names for that contract's upgrade function today: the named key signed it, the contract (a smart wallet) authorized itself, or the transaction went through the contract Lever names, such as a governance vote. ${s.consistent ? `The matches: ${matchSplit(s)}. ` : ""}${s.notChecked ? `${plural(s.notChecked, "upgrade")} could not be checked because Lever named no signer. ` : ""}If the signer has changed since an upgrade, Lever's own earlier published readings are compared instead.`),
    list.map((x) => h("div", { class: "event", style: "grid-template-columns:auto 1fr auto auto" },
      h("time", {}, `L ${fmt(x.ledger)}`),
      h("div", {}, h("span", { class: "mono" }, d.reports.has(x.contract) ? nameOf(d, x.contract) : short(x.contract)),
        h("div", { class: "muted tiny" }, `authorized by ${x.authorized_by.length ? x.authorized_by.map(short).join(", ") : "nobody read"} · Lever names ${x.named.length ? x.named.map(short).join(", ") : "nobody"}${x.then ? ` now, and named the one that signed on ${dateOf(`${x.then.slice(0, 4)}-${x.then.slice(4, 6)}-${x.then.slice(6, 8)}`)}` : ""}${x.note ? ` · ${x.note}` : ""}`)),
      badge(UPGRADE_VERDICT[x.verdict] || { cls: "uncertain", text: x.verdict }),
      h("a", { class: "status neutral", href: explorerMainnetTx(x.tx), rel: "noopener", target: "_blank" }, `Tx ${short(x.tx)} ↗`))));
}

function alertsPage(d) {
  const runs = Array.isArray(d.runs) ? d.runs : [];
  const all = Array.isArray(d.alerts) ? d.alerts : [];
  const changes = all.filter((a) => CHANGE_KINDS.includes(a.kind));
  const unreadable = all.filter((a) => a.kind === "unreadable");
  const compared = runs.filter((x) => x.compared > 0).length;
  const last = runs[0];
  const stat = (n, label, red) => h("div", { class: "stat" }, h("b", { class: red ? "red" : "" }, n), h("span", {}, label));
  const alertRow = (a, cls) => h("div", { class: "event", style: "grid-template-columns:1fr auto" }, h("div", {}, h("strong", {}, `${short(a.contract)}: ${a.detail}`), h("div", { class: "muted tiny" }, `ledger ${fmt(a.ledger)}${a.tx ? ` · transaction ${short(a.tx)}` : ""}`)), status(cls, (a.kind || "").replace(/_/g, " ")));
  return [
    h("section", { class: "pagehead" },
      h("div", {}, h("div", { class: "crumb" }, h("a", { href: "index.html" }, "REGISTER"), " / ALERTS"), h("div", { class: "eyebrow" }, "Watcher activity"), h("h1", { class: "h1" }, "Change leaves", h("br"), "a ", h("span", { class: "serif" }, "trace.")),
        h("p", { class: "lead" }, "The watcher reads every contract's code, roles and pause switches, and listens for code-upgrade events. It records only what it saw on the runs listed here."),
        (d.index.watch_files || []).includes("alerts.atom") ? h("p", { class: "tiny", style: "margin-top:12px" }, h("a", { class: "proof-link", href: "alerts.atom" }, "Subscribe to alerts (Atom feed) ↗"), h("span", { class: "muted" }, " · any feed reader; a new entry appears when the watcher records a change")) : null),
      h("div", {}, last ? status("neutral", `Last run · ${dateOf(last.time)}`) : status("uncertain", "No runs published"))),
    h("section", { class: "stats stats4" }, stat(pad2(runs.length), "Runs published"), stat(last ? pad2(last.contracts) : "00", "Contracts in the last run"), stat(pad2(changes.length), "Changes recorded", changes.length > 0), stat(last ? fmt(last.ledger) : "–", "Ledger of the last run")),
    h("div", { class: "layout2", style: "margin-bottom:18px" },
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Recorded changes"),
        changes.length
          ? changes.map((a) => alertRow(a, "danger"))
          : h("div", { class: "empty", style: "padding:28px 0" }, h("h3", {}, "No changes recorded."), h("p", { class: "muted tiny" }, compared ? `Across ${plural(compared, "run")} compared with an earlier snapshot, no code, role or switch changed.` : runs.length ? "Only a first snapshot has been taken, so nothing has been compared yet." : "No watcher run has been published yet.")),
        unreadable.length ? [h("div", { class: "eyebrow", style: "margin-top:16px" }, "Could not be read"), unreadable.map((a) => alertRow(a, "uncertain"))] : null),
      h("section", { class: "panel" },
        h("div", { class: "eyebrow" }, "Example only · not observed"),
        h("h2", { class: "panel-title" }, "An alert will look like this."),
        h("div", { class: "example" }, h("div", { class: "tag" }, "Example · code replaced"), h("p", { style: "margin:8px 0 0" }, "Contract C… : code changed from wasm <old hash> to wasm <new hash>, seen in an executable_update event"), h("p", { class: "muted tiny" }, "ledger and transaction hash appear here")),
        h("p", { class: "summary" }, "A format example. It does not describe anything that happened."))),
    historyPanel(d),
    upgradesPanel(d),
    recordPanel(d),
    h("section", { class: "panel", id: "runs", style: "margin-bottom:55px" },
      h("div", { class: "eyebrow" }, "Published runs"),
      runs.length ? runs.map((x, i) => runRow(x, runs.length - i)) : h("p", { class: "summary" }, "No runs yet.")),
  ];
}

// ---------- check before you sign ----------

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
      h("div", {}, h("div", {}, c.verdict.text), roleLine(c) ? h("div", { class: "muted tiny" }, roleLine(c)) : null),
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

async function signPage(d) {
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

// ---------- directory ----------

function directoryPage(d) {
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

// ---------- boot ----------

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  e.preventDefault();
  try {
    await navigator.clipboard.writeText(b.dataset.copy);
    const old = b.textContent;
    b.textContent = "COPIED";
    setTimeout(() => (b.textContent = old), 1100);
  } catch {
    b.textContent = "SELECT ID";
  }
});

(async () => {
  const main = document.getElementById("main");
  chrome(null);
  try {
    const d = await loadData();
    chrome(d);
    const render = { register, contract: contractPage, sign: signPage, directory: directoryPage, wallet: walletPage, signer: signerPage, manifests: manifestsPage, alerts: alertsPage, forecast: forecastPage, early: earlyPage }[PAGE];
    main.replaceChildren(...[await render(d)].flat(Infinity).filter(Boolean));
    // the page is drawn after load, so the browser could not jump to a linked section itself
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  } catch (err) {
    main.replaceChildren(h("section", { class: "err" }, h("div", { class: "eyebrow" }, "Unresolved"), h("h1", {}, "The published data could not be read."), h("p", { class: "lead" }, String(err.message || err))));
  } finally {
    main.removeAttribute("aria-busy");
  }
})();
