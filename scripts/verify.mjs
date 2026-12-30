// Rechecks Lever's track record with no account and no keys.
//   1. The version the site shows (data/latest.json) must be anchored and pass.
//   2. For each anchored version: every file in its folder is listed in SHA256SUMS and matches
//      it, and the SHA-256 of SHA256SUMS is the hash that was anchored.
//   3. Each anchor transaction on Stellar testnet succeeded, was sent by Lever's publisher,
//      called `publish` on Lever's registry with subject `site`, and carried exactly that hash.
//      The registry and publisher are fixed below, not read from anchors.json.
//   4. In a local copy, every version folder must be anchored.
//   5. No anchored version may be missing from the live site. A clone carries only some of them:
//      it says how many it lacks, and fails on them only with --all.
// Usage: node scripts/verify.mjs [site folder or URL] [--all]    (needs network access to Horizon testnet)
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

// the trust root: Lever's registry on testnet and the key the track job signs with
export const REGISTRY = "CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ";
export const PUBLISHER = "GAQONBEFW3XRVOGA6JTZWPRYJVLRQF2ZMLDUEONZ4QKL4NL3GZV2MUYR";
const HORIZON = "https://horizon-testnet.stellar.org";
const VERSION = /^\d{8}T\d{6}Z$/;

const args = process.argv.slice(2);
const root = args.find((x) => x !== "--all") || ".";
const remote = /^https?:\/\//.test(root);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// At most 16 requests at once. A dropped connection or a busy server is tried again; when it
// still cannot be read the check stops and says so, since that is not a verdict on the record.
class Unread extends Error {}
let open = 0;
const queue = [];
async function get(url) {
  if (open >= 16) await new Promise((go) => queue.push(go));
  open++;
  try {
    for (let attempt = 1; ; attempt++) {
      let why;
      try {
        const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
        if (r.status !== 429 && r.status < 500) return { ok: r.ok, status: r.status, body: Buffer.from(await r.arrayBuffer()) };
        why = `answered ${r.status}`;
      } catch (e) {
        why = (e.cause && e.cause.code) || e.name;
      }
      if (attempt === 5) throw new Unread(`${url} could not be read (${why})`);
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt));
    }
  } finally {
    open--;
    const next = queue.shift();
    if (next) next();
  }
}

async function read(path) {
  if (remote) {
    const r = await get(`${root.replace(/\/$/, "")}/${path}`);
    if (!r.ok && r.status !== 404) throw new Unread(`${path} answered ${r.status}`);
    return r.ok ? r.body : null;
  }
  const p = join(root, path);
  return existsSync(p) ? readFileSync(p) : null;
}

function filesUnder(dir, base = dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesUnder(p, base) : [p.slice(base.length + 1).replaceAll("\\", "/")]; // Windows writes \
  });
}

// strkey (G... or C...) to its 32 raw bytes, checking the CRC16-XModem checksum
function strkeyBytes(key) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const out = [];
  for (const ch of key) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const data = out.slice(0, 33);
  let crc = 0;
  for (const b of data) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  if (out[33] !== (crc & 0xff) || out[34] !== crc >> 8) throw new Error(`bad checksum in ${key}`);
  return Buffer.from(data.slice(1)).toString("hex");
}

// An ScVal from Horizon's operation parameters: Bytes (13), Symbol (15) and Address (18) are read.
function scval(b64) {
  const raw = Buffer.from(b64, "base64");
  const type = raw.readUInt32BE(0);
  if (type === 13) return { bytes: raw.subarray(8, 8 + raw.readUInt32BE(4)).toString("hex") };
  if (type === 15) return { symbol: raw.subarray(8, 8 + raw.readUInt32BE(4)).toString("utf8") };
  if (type === 18) {
    // ScAddress: a contract is 32 bytes after its type; an account has a 4-byte key type first
    const contract = raw.readUInt32BE(4) === 1;
    return { address: raw.subarray(contract ? 8 : 12, contract ? 40 : 44).toString("hex"), contract };
  }
  return { type };
}

async function checkAnchor(a) {
  const problems = [];
  if (a.registry !== REGISTRY) problems.push(`anchors.json names registry ${a.registry}, not Lever's`);
  if (a.publisher !== PUBLISHER) problems.push(`anchors.json names publisher ${a.publisher}, not Lever's`);
  const sums = await read(`data/${a.version}/SHA256SUMS`);
  if (!sums) return [...problems, `data/${a.version}/SHA256SUMS is not in this copy of the site`];
  const listed = new Set();
  problems.push(...(await Promise.all(sums.toString().trim().split("\n").map(async (line) => {
    const [hash, rel] = line.split("  ");
    listed.add(rel);
    const file = await read(`data/${a.version}/${rel}`);
    if (!file) return `${rel} is listed but missing`;
    return sha256(file) === hash ? null : `${rel} does not match SHA256SUMS`;
  }))).filter(Boolean));
  if (!remote) {
    for (const rel of filesUnder(join(root, "data", a.version))) {
      if (rel !== "SHA256SUMS" && !listed.has(rel)) problems.push(`${rel} is in the folder but not in SHA256SUMS`);
    }
  }
  if (sha256(sums) !== a.sha256) problems.push("SHA256SUMS does not hash to the anchored value");
  const r = await get(`${HORIZON}/transactions/${a.tx}/operations`);
  if (!r.ok) return [...problems, `Horizon answered ${r.status} for the anchor transaction`];
  const op = JSON.parse(r.body)._embedded.records[0];
  if (!op.transaction_successful) problems.push("anchor transaction did not succeed");
  if (op.type !== "invoke_host_function") problems.push("anchor transaction is not a contract call");
  const p = (op.parameters || []).map((x) => scval(x.value));
  if (!p[0] || p[0].address !== strkeyBytes(REGISTRY)) problems.push("anchor did not call Lever's registry");
  if (!p[1] || p[1].symbol !== "publish") problems.push("anchor did not call publish");
  if (!p[2] || p[2].address !== strkeyBytes(PUBLISHER)) problems.push("anchor was not published by Lever's key");
  if (!p[3] || p[3].symbol !== "site") problems.push("anchor subject is not site");
  if (!p[5] || p[5].bytes !== a.sha256) problems.push("anchor transaction does not carry this hash");
  if (op.source_account !== PUBLISHER) problems.push("anchor was not sent by Lever's key");
  return problems;
}

process.on("uncaughtException", (e) => {
  console.log(e instanceof Unread ? `NOT CHECKED ${e.message}. This says nothing about the record; try again.` : e.stack);
  process.exit(2);
});

const fail = [];
const anchorsRaw = await read("data/anchors.json");
const latestRaw = await read("data/latest.json");
if (!anchorsRaw || !latestRaw) {
  console.log("FAIL data/anchors.json or data/latest.json is missing");
  process.exit(1);
}
const anchors = JSON.parse(anchorsRaw).filter((a) => a.tx);
const shown = JSON.parse(latestRaw).version;
const byVersion = new Map(anchors.map((a) => [a.version, a]));

// all versions are read side by side and reported in order
const strict = remote || args.includes("--all");
const results = await Promise.all(anchors.map(async (a) => {
  if (!strict && a.version !== shown && !(await read(`data/${a.version}/SHA256SUMS`))) return null;
  return { a, problems: await checkAnchor(a) };
}));
let checked = 0;
for (const { a, problems } of results.filter(Boolean)) {
  checked++;
  const link = `https://stellar.expert/explorer/testnet/tx/${a.tx}`;
  if (problems.length) {
    fail.push(a.version);
    console.log(`FAIL ${a.version}  ${link}\n  ${problems.join("\n  ")}`);
  } else {
    console.log(`ok   ${a.version}  ${a.sha256.slice(0, 16)}…  ${link}`);
  }
}
if (!byVersion.has(shown)) {
  fail.push(shown);
  console.log(`FAIL ${shown}  the version the site shows (data/latest.json) has no anchor transaction`);
}
if (!remote) {
  for (const v of readdirSync(join(root, "data")).filter((n) => VERSION.test(n))) {
    if (!byVersion.has(v)) {
      fail.push(v);
      console.log(`FAIL ${v}  data folder with no anchor transaction`);
    }
  }
}
const absent = results.filter((r) => !r).length;
if (absent) console.log(`${absent} more anchored versions are on the live site and not in this copy`);
if (fail.length) {
  console.log(`FAIL ${fail.length} problem${fail.length === 1 ? "" : "s"}; the site shows ${shown}`);
  process.exit(1);
}
console.log(`PASS the site shows ${shown}; ${checked} anchored version${checked === 1 ? " matches its files and its" : "s match their files and their"} testnet transaction${checked === 1 ? "" : "s"}`);
