// The small pieces every page is built from. Text always goes in through textContent.

import { short } from "./read.js";
import { stillKnown } from "./guard.js";

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// independent explorer views, so a judge can check a key count without trusting Lever
export const explorerAccount = (g) => `https://stellarchain.io/accounts/${g}?tab=technical`;
export const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);
export const fmt = (n) => Number(n).toLocaleString("en-US");
export const status = (cls, text) => h("span", { class: `status ${cls}` }, text);
export const badge = (l) => status(l.cls, l.text);
export const pad2 = (n) => String(n).padStart(2, "0");
export const h2 = (text) => h("h2", { class: "panel-title" }, text);

export async function getJSON(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path} answered HTTP ${r.status}`);
  return r.json();
}

export function idLine(id) {
  return h("div", { class: "idline" }, h("span", { class: "trunc", title: id }, short(id)), h("button", { class: "copy", type: "button", "data-copy": id, "aria-label": "Copy full contract ID" }, "COPY"));
}

// how a contract check is labelled, by verdict level
// Who can pause it, while it still runs the code that was read. Known for the contracts Lever maps in full.
export const pausedBy = (c) => (c.verdict.level !== "unknown" && (stillKnown(c) || {}).pause) || "";
export const levelOf = (v) => [LEVEL[v.level][0], v.label || LEVEL[v.level][1]];
export const explorerContract = (id) => `https://stellar.expert/explorer/public/contract/${id}`;
export const LEVEL = { danger: ["danger", "Can change now"], warn: ["uncertain", "Can change"], unknown: ["uncertain", "Not read"], fixed: ["good", "Fixed"], asset: ["neutral", "Stellar asset"] };
