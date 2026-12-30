// Checks the published data the pages read, and the page code, without a browser.
// Usage: node scripts/check-site.mjs [site-folder]
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = process.argv[2] || ".";
const problems = [];
const fail = (msg) => problems.push(msg);
const json = (p) => {
  try {
    return JSON.parse(readFileSync(join(root, p), "utf8"));
  } catch (e) {
    fail(`${p}: ${e.message}`);
    return null;
  }
};
const CID = /^C[A-Z2-7]{55}$/;

for (const page of ["index", "sign", "wallet", "signer", "directory", "contract", "manifests", "alerts", "forecast", "early"]) {
  const html = readFileSync(join(root, `${page}.html`), "utf8");
  for (const tag of ["og:title", "og:description", "og:image", "twitter:card", 'rel="icon"']) if (!html.includes(tag)) fail(`${page}.html: no ${tag}`);
}
for (const f of ["assets/card.png", "assets/icon.svg"]) if (!existsSync(join(root, f))) fail(`${f} is missing`);

const latest = json("data/latest.json");
if (latest && !/^data\/\d{8}T\d{6}Z\/index\.json$/.test(latest.path || "")) fail("data/latest.json: path is not data/<stamp>/index.json");
const index = latest && json(latest.path);
if (index) {
  const base = latest.path.replace(/index\.json$/, "");
  if (!["mainnet", "testnet"].includes(index.network)) fail("index.json: unknown network");
  if (Number.isNaN(Date.parse(index.generated))) fail("index.json: generated is not a time");
  if (!Array.isArray(index.contracts) || !index.contracts.length) fail("index.json: no contracts");
  for (const c of index.contracts || []) {
    if (!CID.test(c.id)) fail(`index.json: bad contract id ${c.id}`);
    if (!c.ok) {
      if (!c.error) fail(`${c.id}: failed read without a reason`);
      continue;
    }
    const r = json(`${base}reports/${c.id}.json`);
    if (!r) continue;
    if (r.contract !== c.id) fail(`${c.id}: report names ${r.contract}`);
    for (const k of ["code", "roles", "switches", "admin_functions", "asset_powers", "network_freeze", "evidence", "limits"]) {
      if (!(k in r)) fail(`${c.id}: report has no ${k}`);
    }
    if (!(r.evidence || []).length) fail(`${c.id}: report carries no evidence`);
  }
  for (const c of index.checks || []) {
    if (!/^[a-z0-9-]+$/.test(c.name)) fail(`index.json: unsafe check name ${c.name}`);
    if (!c.ok) continue;
    const k = json(`${base}checks/${c.name}.json`);
    if (k && !(k.manifest && k.check && k.registry)) fail(`checks/${c.name}.json: missing manifest, check or registry`);
  }
  for (const f of index.watch_files || []) {
    if (f === "alerts.atom") {
      const feed = existsSync(join(root, base, f)) ? readFileSync(join(root, base, f), "utf8") : "";
      if (!feed.startsWith("<?xml") || !feed.includes("<feed")) fail(`${f}: not an Atom feed`);
      // the fixed address feed readers use must be the latest version's feed
      if (existsSync(join(root, "alerts.atom")) && readFileSync(join(root, "alerts.atom"), "utf8") !== feed) fail("alerts.atom at the site root differs from the latest version's feed");
      continue;
    }
    if (f === "census.json") {
      const c = json(`${base}${f}`);
      if (c && !Array.isArray(c.contracts)) fail(`${f}: no contracts list`);
      for (const x of (c && c.contracts) || []) if (!CID.test(x.contract || "")) fail(`${f}: bad contract id ${x.contract}`);
      continue;
    }
    if (f === "upgrade-check.json") {
      const u = json(`${base}${f}`);
      if (u && !Array.isArray(u.upgrades)) fail(`${f}: no upgrades list`);
      for (const x of (u && u.upgrades) || []) if (!/^[0-9a-f]{64}$/.test(x.tx || "")) fail(`${f}: an upgrade without a transaction hash`);
      continue;
    }
    if (!f.endsWith(".json")) fail(`index.json: unexpected watcher file ${f}`);
    const w = json(`${base}${f}`);
    if (w && !Array.isArray(w)) fail(`${f}: not a list`);
    if (f === "runs.json" && Array.isArray(w)) {
      for (const x of w) if (typeof x.read !== "number" || typeof x.ledger !== "number") fail("runs.json: entry without read or ledger");
    }
  }
}

// role history and holdings: optional (older versions have neither), but well formed when present
if (index) {
  const base = latest.path.replace(/index\.json$/, "");
  if (existsSync(join(root, base, "keys.json"))) {
    const k = json(`${base}keys.json`);
    if (k && !Array.isArray(k.accounts)) fail("keys.json: no accounts list");
    for (const a of (k && k.accounts) || []) if (!a.activity && !a.error) fail(`keys.json: ${a.account} has neither activity nor error`);
  }
  if (existsSync(join(root, base, "values.json"))) {
    const v = json(`${base}values.json`);
    if (v && !Array.isArray(v.contracts)) fail("values.json: no contracts list");
    if (v && !v.oracle && !v.error) fail("values.json: neither an oracle nor an error");
  }
}

// the track record: every anchor names a version folder, a hash, the registry and its transaction
if (existsSync(join(root, "data/anchors.json"))) {
  const anchors = json("data/anchors.json");
  if (anchors && !Array.isArray(anchors)) fail("data/anchors.json: not a list");
  for (const a of anchors || []) {
    if (!/^\d{8}T\d{6}Z$/.test(a.version)) fail(`anchors.json: bad version ${a.version}`);
    if (!/^[0-9a-f]{64}$/.test(a.sha256)) fail(`anchors.json: bad hash for ${a.version}`);
    if (a.tx !== null && !/^[0-9a-f]{64}$/.test(a.tx)) fail(`anchors.json: bad transaction for ${a.version}`);
    if (!CID.test(a.registry) || !/^G[A-Z2-7]{55}$/.test(a.publisher)) fail(`anchors.json: bad registry or publisher for ${a.version}`);
  }
}

// page code: data goes in through textContent only, and the site copy has no em dashes
for (const f of ["assets/app.js", "assets/dom.js", "assets/people.js", "assets/wallet.js", "assets/reach.js", "assets/read.js", "assets/quick.js", "assets/guard.js", "assets/pins.js", "assets/loss.js", "assets/next.js"]) {
  if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(readFileSync(join(root, f), "utf8"))) fail(`${f} writes HTML from strings`);
}
const text = (dir) => readdirSync(join(root, dir)).filter((f) => /\.(html|js|css|md)$/.test(f)).map((f) => join(dir, f));
for (const f of [...text("."), ...text("assets"), ...text("scripts")]) {
  if (readFileSync(join(root, f), "utf8").includes("\u2014")) fail(`${f}: contains an em dash`);
}
for (const page of ["index.html", "contract.html", "sign.html", "wallet.html", "signer.html", "directory.html", "manifests.html", "alerts.html"]) {
  if (!existsSync(join(root, page))) fail(`${page} is missing`);
}

// the guard test on the home page: an unchanged copy of the SDK's own browser build, and its two contracts
const SDK = "22e181ee26d454b446b6ce1906842d007d59a3747d9e6a87109c45749eb367d7"; // @stellar/stellar-sdk 17.5.0, dist/stellar-sdk.min.js
if (createHash("sha256").update(readFileSync(join(root, "assets/guard-test/stellar-sdk.min.js"))).digest("hex") !== SDK) fail("assets/guard-test/stellar-sdk.min.js is not the published file");
for (const f of ["run.js", "pay.wasm", "pay-swapped.wasm"]) if (!existsSync(join(root, "assets/guard-test", f))) fail(`assets/guard-test/${f} is missing`);
for (const f of ["run.js", "pool.wasm", "pool-swapped.wasm"]) if (!existsSync(join(root, "assets/exit-test", f))) fail(`assets/exit-test/${f} is missing`);

if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
console.log(`site ok: ${index.contracts.length} contracts, ${(index.checks || []).length} checks, data ${latest.version}`);
