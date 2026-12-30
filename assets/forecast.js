// What Lever said scheduled code would pay, before it went live, and what it really paid.
//
// The numbers come from lever-contracts/forecast, which runs the waiting code on a copy of mainnet.
// They live on this repository's `forecast` branch, because they change more often than the site.
// Every forecast's SHA-256 is recorded on Stellar testnet before the new code can go live.

import { Reader, scval, unb64 } from "./quick.js";

export const REGISTRY = "CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ";
export const PUBLISHER = "GBC7MINLIOGKVFPINNVALJBBSLTM4OAH4HT5XBVBB3LZCDZIUKDWVO2O";
export const SUBJECT = "forecast";
export const SOURCES = ["https://raw.githubusercontent.com/leverwatch/lever-web/forecast/", "https://cdn.jsdelivr.net/gh/leverwatch/lever-web@forecast/"];
const TESTNET = "https://horizon-testnet.stellar.org";
const FILE = /^forecasts\/\d{8}T\d{6}Z\.json$/;

// pools a reader is likely to know, shown first
export const FEATURED = [
  "CA6PUJLBYKZKUEKLZJMKBZLEKP2OTHANDEOWSFF44FTSYLKQPIICCJBE",
  "CCY2PXGMKNQHO7WNYXEWX76L2C5BH3JUW3RCATGUYKY7QQTRILBZIFWV",
  "CA6GAFOJCW4MGQQBUCQUSA3CLIH25G4SNKB2JHYKZCVWZTNW5VXMSC4O",
  "CB37QM6EHVBDDNK7MAVQESV7WPLKV6G36TR7MHAOYWPZXLPQUWSDOK4E",
  "CD2O2B6PWKXDVFXMHXHQMF25C4TWOSQAENA7DNFR5G27F5CHJ7AJP5F6",
];

/** Everything published, from the first address that answers. `read(path)` gives a file or null. */
export async function load(read) {
  const anchors = ((await read("anchors.json")) || []).filter((a) => FILE.test(a.file));
  if (!anchors.length) return null;
  const last = anchors.at(-1);
  const [latest, results, upgrades] = await Promise.all([read(last.file), read("results.json"), read("upgrades.json")]);
  return latest && { anchors, latest, results: results || [], upgrades: upgrades || [] };
}

export function reader(get = fetch, sources = SOURCES) {
  return async (path) => {
    for (const s of sources) {
      const r = await get(s + path).catch(() => null);
      if (r && r.ok) return r.json();
      if (r && r.status === 404) return null;
    }
    throw new Error(`${path} could not be read`);
  };
}

/** An exact decimal, without going through a floating point number. */
export function amount(raw, decimals) {
  const s = String(raw).padStart(decimals + 1, "0");
  const [whole, part] = [s.slice(0, s.length - decimals), decimals ? s.slice(-decimals).replace(/0+$/, "") : ""];
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (part ? `.${part}` : "");
}

export const symbol = (s) => (s === "native" ? "XLM" : s);

const money = (a) => a && JSON.stringify([a.swap, a.back, a.withdraw]);
export const same = (a, b) => Boolean(a && b) && money(a) === money(b);

/** The swap and the withdrawal of one pool, worded, under any of its answers. */
export function swapOf(f, answers) {
  const q = f.question;
  if (!q || !answers || !answers.swap) return null;
  return { gives: `${amount(q.amounts[0], q.decimals[0])} ${symbol(q.symbols[0])}`, gets: `${amount(answers.swap, q.decimals[1])} ${symbol(q.symbols[1])}` };
}
export function withdrawalOf(f, paid) {
  const q = f.question;
  return q && paid ? paid.map((x, i) => `${amount(x, q.decimals[i])} ${symbol(q.symbols[i])}`).join(" + ") : null;
}

/** The counts the pages show. Contracts already compared are out of the forecast's own counts. */
export function summary({ latest, results, anchors }) {
  const live = new Set(results.map((r) => r.contract));
  const all = [...latest.contracts.filter((f) => !live.has(f.contract)), ...results.map((r) => r.forecast).filter(Boolean)];
  const asked = all.filter((f) => f.now && f.next);
  const count = (...v) => results.filter((r) => v.includes(r.verdict)).length;
  return {
    contracts: all.length,
    installs: all.filter((f) => f.installs === f.waiting).length,
    pools: asked.length,
    same: asked.filter((f) => same(f.now, f.next)).length,
    exits: asked.filter((f) => f.exit).length,
    exitsSame: asked.filter((f) => f.exit && JSON.stringify(f.now.withdraw) === JSON.stringify(f.next.withdraw)).length,
    changed: asked.filter((f) => !same(f.now, f.next)),
    ready: Math.min(...all.map((f) => f.ready_at)),
    live: results.length,
    exact: count("exact"),
    moved: count("moved"),
    codeOnly: count("code_only"),
    missed: count("miss"),
    unforecast: count("none"),
    first: anchors[0],
    last: anchors.at(-1),
  };
}

// ---------- checking it, with no account and no key ----------

const change = (a, b, k) => JSON.stringify([a[k] != null, b[k] != null, JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null)]);
const KEYS = ["swap", "back", "withdraw"];

/** The verdict again, from the recorded numbers alone. */
export function verdictOf(r) {
  const f = r.forecast;
  if (!f) return "none";
  if (f.installs !== r.code) return "miss";
  if (!f.next || !r.real) return !f.next && !r.real ? "code_only" : "miss";
  if (same(f.next, r.real) && f.next.version === r.real.version) return "exact";
  const traded = JSON.stringify(f.reserves) !== JSON.stringify(r.reserves);
  return traded && f.now && r.old && KEYS.every((k) => change(f.now, f.next, k) === change(r.old, r.real, k)) ? "moved" : "miss";
}

/** What is wrong with one recorded forecast. `ops` is Horizon's answer for its transaction. */
export function anchorProblems(anchor, sha256, op, publisher = PUBLISHER, subject = SUBJECT) {
  const out = [];
  if (sha256 !== anchor.sha256) out.push("the file does not match its recorded hash");
  if (!op || !op.transaction_successful || op.type !== "invoke_host_function") return [...out, "its transaction is not a successful contract call"];
  const p = (op.parameters || []).map((x) => scval(new Reader(unb64(x.value))));
  const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  if (op.source_account !== publisher || !p[2] || p[2].v.id !== publisher) out.push("it was not recorded by Lever's forecast key");
  if (!p[0] || p[0].v.id !== REGISTRY || !p[1] || p[1].v !== "publish") out.push("it did not call Lever's registry");
  if (!p[3] || p[3].v !== subject) out.push("its subject is not a forecast");
  if (!p[5] || p[5].t !== "bytes" || hex(p[5].v) !== anchor.sha256) out.push("its transaction carries another hash");
  return out;
}

export const anchorOperation = (tx) => `${TESTNET}/transactions/${tx}/operations`;

/** What is wrong with one result. `anchor` holds the forecast it was compared with. */
export function resultProblems(r, anchor, file, upgrade) {
  const out = [];
  if (verdictOf(r) !== r.verdict) out.push(`recorded as ${r.verdict}, but its numbers say ${verdictOf(r)}`);
  if (r.verdict === "none") return out;
  const f = file && file.contracts.find((x) => x.contract === r.contract);
  if (JSON.stringify(f) !== JSON.stringify(r.forecast)) out.push("its forecast is not the one in the recorded file");
  if (!upgrade) out.push("its upgrade transaction was not found yet");
  else if (!anchor || Date.parse(anchor.time) >= Date.parse(upgrade.time)) out.push("its forecast was not recorded before the upgrade");
  return out;
}
