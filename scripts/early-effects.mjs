// What newly uploaded code changes for the people who use a contract. Builds the question from the
// contract's own recent mainnet transactions; lever-contracts/forecast answers it on a copy.
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { functions } from "../assets/early.js";
import { codeKey, parseCode, rpc, RPCS } from "../assets/quick.js";

const run = promisify(execFile);
const TRANSACTIONS = 30;
const DAYS = 7 * 17_280; // public servers keep about a week

/** Mainnet transactions that left an event of this contract, latest first. */
export async function transactionsOf(contract, ask = (m, p) => rpc(RPCS, m, p)) {
  const health = await ask("getHealth", {});
  const start = Math.max(health.oldestLedger + 100, health.latestLedger - DAYS);
  const filters = [{ type: "contract", contractIds: [contract] }];
  const found = new Set();
  for (let cursor = null, i = 0; i < 20; i++) {
    const r = await ask("getEvents", cursor ? { filters, pagination: { cursor, limit: 1000 } } : { startLedger: start, filters, pagination: { limit: 1000 } });
    // set again, so the latest are last
    for (const e of r.events || []) { found.delete(e.txHash); found.add(e.txHash); }
    if (!r.cursor || r.cursor === cursor || Number(BigInt(r.cursor.split("-")[0]) >> 32n) >= r.latestLedger - 1) break;
    cursor = r.cursor;
  }
  const out = [];
  for (const tx of [...found].reverse().slice(0, TRANSACTIONS)) {
    const t = await ask("getTransaction", { hash: tx });
    if (t.status === "SUCCESS") out.push({ tx, envelope: t.envelopeXdr });
  }
  return out;
}

export async function requestFor(contract, from, code) {
  const key = (c) => codeKey(Uint8Array.from(Buffer.from(c, "hex")));
  const { entries } = await rpc(RPCS, "getLedgerEntries", { keys: [key(from), key(code)] });
  const names = (c) => { const e = (entries || []).find((x) => x.key === key(c)); return e ? functions(parseCode(e.xdr)) : []; };
  const after = names(code);
  return { contract, from, code, functions: names(from).filter((f) => after.includes(f)), transactions: await transactionsOf(contract) };
}

/** Runs the engine without the watch's own key in its environment. */
export async function effects(bin, request) {
  const folder = mkdtempSync(join(tmpdir(), "lever-"));
  const [ask, out] = [join(folder, "request.json"), join(folder, "effects.json")];
  writeFileSync(ask, JSON.stringify(request));
  await run(bin, ["effects", ask, out], { timeout: 240_000, env: { PATH: process.env.PATH, HOME: process.env.HOME }, maxBuffer: 1e7 });
  return JSON.parse(readFileSync(out));
}
