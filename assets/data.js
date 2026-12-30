// Loads the published data the pages read: data/latest.json -> data/<version>/...

import { settleChanged, versionsToAsk } from "./read.js";
import { getJSON } from "./dom.js";

export const STRKEY_C = /^C[A-Z2-7]{55}$/;

export async function loadData() {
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

export async function loadChecks(d) {
  const out = [];
  for (const c of d.index.checks || []) {
    if (!c.ok || !/^[a-z0-9-]+$/.test(c.name)) continue;
    out.push({ name: c.name, data: await getJSON(`${d.base}checks/${c.name}.json`) });
  }
  return out;
}
