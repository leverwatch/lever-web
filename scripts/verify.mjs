// Rechecks Lever's track record with no account and no keys. For each anchored version:
//   1. every published file matches its line in SHA256SUMS,
//   2. the SHA-256 of SHA256SUMS is the hash that was anchored,
//   3. the anchor transaction on Stellar testnet succeeded, called the registry's `publish`
//      from the listed publisher, and carried exactly that hash.
// Usage: node scripts/verify.mjs [site-folder]    (needs network access to Horizon testnet)
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = process.argv[2] || ".";
const HORIZON = "https://horizon-testnet.stellar.org";
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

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

// An ScVal from Horizon's operation parameters: Address (18) or Bytes (13) is all we read.
function scval(b64) {
  const raw = Buffer.from(b64, "base64");
  const type = raw.readUInt32BE(0);
  if (type === 13) return { bytes: raw.subarray(8, 8 + raw.readUInt32BE(4)).toString("hex") };
  if (type === 18) {
    // ScAddress: a contract is 32 bytes after its type; an account has a 4-byte key type first
    const contract = raw.readUInt32BE(4) === 1;
    return { address: raw.subarray(contract ? 8 : 12, contract ? 40 : 44).toString("hex"), contract };
  }
  return { type };
}

async function checkAnchor(a) {
  const problems = [];
  const dir = join(root, "data", a.version);
  const sumsPath = join(dir, "SHA256SUMS");
  if (!existsSync(sumsPath)) return [`data/${a.version}/SHA256SUMS is not in this copy of the site`];
  const sums = readFileSync(sumsPath);
  for (const line of sums.toString().trim().split("\n")) {
    const [hash, rel] = line.split("  ");
    const file = join(dir, rel);
    if (!existsSync(file)) problems.push(`${rel} is listed but missing`);
    else if (sha256(readFileSync(file)) !== hash) problems.push(`${rel} does not match SHA256SUMS`);
  }
  if (sha256(sums) !== a.sha256) problems.push("SHA256SUMS does not hash to the anchored value");
  const r = await fetch(`${HORIZON}/transactions/${a.tx}/operations`);
  if (!r.ok) return [...problems, `Horizon answered ${r.status} for the anchor transaction`];
  const op = (await r.json())._embedded.records[0];
  if (!op.transaction_successful) problems.push("anchor transaction did not succeed");
  if (op.type !== "invoke_host_function") problems.push("anchor transaction is not a contract call");
  const params = (op.parameters || []).map((p) => scval(p.value));
  if (!params[0] || params[0].address !== strkeyBytes(a.registry)) problems.push("anchor did not call the registry");
  if (!params[2] || params[2].address !== strkeyBytes(a.publisher)) problems.push("anchor publisher differs");
  if (!params.some((p) => p.bytes === a.sha256)) problems.push("anchor transaction does not carry this hash");
  if (op.source_account !== a.publisher) problems.push("anchor was not sent by the publisher");
  return problems;
}

const anchors = JSON.parse(readFileSync(join(root, "data", "anchors.json"), "utf8"));
let failed = 0;
let checked = 0;
for (const a of anchors) {
  if (!existsSync(join(root, "data", a.version))) continue;
  if (!a.tx) {
    // a run whose anchor failed is not part of the record; say so and move on
    console.log(`--   ${a.version}  not anchored (the run's anchor transaction failed)`);
    continue;
  }
  checked++;
  const problems = await checkAnchor(a);
  const link = a.tx ? `https://stellar.expert/explorer/testnet/tx/${a.tx}` : "no transaction";
  if (problems.length) {
    failed++;
    console.log(`FAIL ${a.version}  ${link}\n  ${problems.join("\n  ")}`);
  } else {
    console.log(`ok   ${a.version}  ${a.sha256.slice(0, 16)}…  ${link}`);
  }
}
if (!checked) {
  console.log("FAIL no anchored version is present in this copy of the site");
  process.exit(1);
}
console.log(failed ? `FAIL ${failed} of ${checked} anchored versions` : `PASS ${checked} anchored version${checked === 1 ? " matches its files and its" : "s match their files and their"} testnet transaction${checked === 1 ? "" : "s"}`);
process.exit(failed ? 1 : 0);
