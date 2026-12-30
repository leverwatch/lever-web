// Tries the rule of the early calls on the upgrades of the last week, which public servers still
// show: for each new code, was the right contract named from what was visible before the upload?
// Nothing here is counted or published. Usage: node scripts/early-past.mjs
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { isUpload, lasting, match, switchOf } from "../assets/early.js";
import { codeKey, rpc, RPCS } from "../assets/quick.js";
import { candidates, functionsOf, horizon, UPDATED } from "./early-read.mjs";

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const RECORDED = 25; // seconds from an upload to its record
const filters = [{ type: "system", topics: [[UPDATED, "**"]] }];
const events = [];
const { oldestLedger } = await rpc(RPCS, "getHealth", {});
for (let cursor = null, i = 0; i < 60; i++) {
  const r = await rpc(RPCS, "getEvents", cursor ? { filters, pagination: { cursor, limit: 1000 } } : { startLedger: oldestLedger + 100, filters, pagination: { limit: 1000 } });
  events.push(...(r.events || []).map(switchOf));
  if (!r.cursor || r.cursor === cursor || Number(BigInt(r.cursor.split("-")[0]) >> 32n) >= r.latestLedger - 1) break;
  cursor = r.cursor;
}
const switches = lasting(events).filter((s) => s.code && s.code !== s.from);
const codes = [...new Set(switches.map((s) => s.code))];
const uploadedAt = new Map();
for (const e of (await rpc(RPCS, "getLedgerEntries", { keys: codes.map((c) => codeKey(Uint8Array.from(Buffer.from(c, "hex")))) })).entries || []) {
  uploadedAt.set(codes.find((c) => codeKey(Uint8Array.from(Buffer.from(c, "hex"))) === e.key), e.lastModifiedLedgerSeq);
}

async function upload(code) {
  let next = `/ledgers/${uploadedAt.get(code)}/operations?limit=200`;
  while (next) {
    const page = await horizon(next);
    const op = page && page._embedded.records.find(isUpload);
    if (op) return op;
    next = page && page._embedded.records.length === 200 ? page._links.next.href : null;
  }
  return null;
}

const count = { right: 0, wrong: 0, none: 0, early: 0 };
async function one(code) {
  const took = switches.filter((s) => s.code === code);
  const op = uploadedAt.has(code) && (await upload(code));
  if (!op) return void console.log(`${code.slice(0, 8)}  its upload was not found`);
  const ledger = Number(BigInt(op.paging_token) >> 32n);
  // the code each contract ran at that time, where it has changed since
  const then = (contract, now) => { const s = switches.find((x) => x.contract === contract && x.ledger >= ledger); return s ? s.from : now; };
  const found = match(code, (await functionsOf([code]))[0], await candidates(op, then));
  const lead = Math.round((Date.parse(took[0].time) - Date.parse(op.created_at)) / 1000);
  const right = found && took.some((s) => found.contracts.includes(s.contract));
  count[right ? "right" : found ? "wrong" : "none"]++;
  if (right && lead > RECORDED) count.early++;
  console.log(`${code.slice(0, 8)}  uploaded ${op.created_at}  ${String(lead).padStart(9)} s before ${took[0].contract}  ${right ? "right" : found ? "wrong" : "no match"}`);
}
for (let i = 0; i < codes.length; i += 4) await Promise.all(codes.slice(i, i + 4).map(one));
console.log(`\n${codes.length} new codes in about a week: ${count.right} right (${count.early} of them switched more than ${RECORDED} seconds after the upload), ${count.wrong} wrong, ${count.none} without a match.`);
