// Checks the published data the pages read, and the page code, without a browser.
// Usage: node scripts/check-site.mjs [site-folder]
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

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
    const w = json(`${base}${f}`);
    if (w && !Array.isArray(w)) fail(`${f}: not a list`);
    if (f === "runs.json" && Array.isArray(w)) {
      for (const x of w) if (typeof x.read !== "number" || typeof x.ledger !== "number") fail("runs.json: entry without read or ledger");
    }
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
for (const f of ["assets/app.js", "assets/read.js", "assets/quick.js"]) {
  if (/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(readFileSync(join(root, f), "utf8"))) fail(`${f} writes HTML from strings`);
}
const text = (dir) => readdirSync(join(root, dir)).filter((f) => /\.(html|js|css|md)$/.test(f)).map((f) => join(dir, f));
for (const f of [...text("."), ...text("assets"), ...text("scripts")]) {
  if (readFileSync(join(root, f), "utf8").includes("\u2014")) fail(`${f}: contains an em dash`);
}
for (const page of ["index.html", "contract.html", "manifests.html", "alerts.html"]) {
  if (!existsSync(join(root, page))) fail(`${page} is missing`);
}

if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join("\n"));
  process.exit(1);
}
console.log(`site ok: ${index.contracts.length} contracts, ${(index.checks || []).length} checks, data ${latest.version}`);
