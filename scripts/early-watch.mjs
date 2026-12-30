// Watches mainnet for new code. For each upload it works out which contract the code is for and
// records that on Stellar testnet, so the call can be checked against what happens later.
// Usage: node scripts/early-watch.mjs <folder>   (a checkout of the `early` branch)
// Needs the stellar CLI and STELLAR_ACCOUNT, a testnet key that does nothing else. With EARLY_BIN
// (lever-contracts/forecast) it also works out what the code changes for the contract's users.
// UNTIL is when to stop, in Unix seconds; PUSH=no keeps everything local.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { promisify } from "node:util";
import { called, functions, held, hex, isUpload, match, outcome, preimage, switchOf, uploadedCode, PUBLISHER, SUBJECT } from "../assets/early.js";
import { effects, requestFor } from "./early-effects.mjs";
import { REGISTRY, anchorOperation } from "../assets/forecast.js";
import { codeKey, decodeStrkey, encodeStrkey, instanceKey, parseCode, parseInstance, rpc, RPCS } from "../assets/quick.js";

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HORIZON = "https://horizon.stellar.org";
const UPDATED = "AAAADwAAABFleGVjdXRhYmxlX3VwZGF0ZQAAAA=="; // the symbol executable_update
const HISTORY = 3; // pages of 200 operations read for each uploader
const CHECKED = 3; // contracts of one call whose users are looked at
const CATCH_UP = 3600; // a longer gap is not read again, but noted

const dir = process.argv[2];
const until = Number(process.env.UNTIL || 0) || Infinity;
const file = (name) => join(dir, name);
const read = (name, or) => (existsSync(file(name)) ? JSON.parse(readFileSync(file(name))) : or);
const write = (name, value) => { writeFileSync(file(`${name}.new`), JSON.stringify(value, null, 1)); renameSync(file(`${name}.new`), file(name)); };
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const log = (...x) => console.log(new Date().toISOString().slice(11, 19), ...x);

async function horizon(path, tries = 6) {
  for (let i = 0; ; i++) {
    const r = await fetch(path.startsWith("http") ? path : HORIZON + path, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (r && r.ok) return r.json();
    if (r && r.status === 404) return null;
    if (i + 1 >= tries) throw new Error(`${path} did not answer (${r ? r.status : "no reply"})`);
    await sleep(r && r.status === 429 ? 5000 : 700 * (i + 1));
  }
}

async function entries(keys) {
  const out = new Map();
  for (let i = 0; i < keys.length; i += 100) {
    const r = await rpc(RPCS, "getLedgerEntries", { keys: keys.slice(i, i + 100) });
    for (const e of r.entries || []) out.set(e.key, e.xdr);
  }
  return out;
}

const known = new Map();
async function functionsOf(codes) {
  const need = codes.filter((c) => !known.has(c));
  const key = (c) => codeKey(Uint8Array.from(Buffer.from(c, "hex")));
  const got = await entries(need.map(key));
  for (const c of need) if (got.has(key(c))) known.set(c, functions(parseCode(got.get(key(c)))));
  return codes.map((c) => known.get(c) || []);
}

/** The contracts an account used or made before `op`, with the code each runs, the last used first. */
async function candidates(op) {
  const ops = [];
  let next = `/accounts/${op.source_account}/operations?order=desc&limit=200&cursor=${op.paging_token}`;
  for (let i = 0; i < HISTORY && next; i++) {
    const page = await horizon(next);
    const list = page ? page._embedded.records : [];
    ops.push(...list);
    next = list.length === 200 ? page._links.next.href : null;
  }
  const made = ops.filter((o) => o.transaction_successful).map(preimage).filter(Boolean).map((p) => encodeStrkey(createHash("sha256").update(p).digest(), 2 << 3));
  const ids = [...new Set([...called(ops), ...made])];
  const keys = ids.map((id) => instanceKey(decodeStrkey(id, 2 << 3)));
  const got = await entries(keys);
  const list = ids.map((contract, i) => {
    const wasm = got.has(keys[i]) && parseInstance(got.get(keys[i])).wasm;
    return { contract, code: wasm ? hex(wasm) : null };
  }).filter((c) => c.code);
  const names = await functionsOf([...new Set(list.map((c) => c.code))]);
  const by = new Map([...new Set(list.map((c) => c.code))].map((c, i) => [c, names[i]]));
  return list.map((c) => ({ ...c, functions: by.get(c.code) }));
}

// one at a time: two records of one account must not share a sequence number
let recording = Promise.resolve();
const record = (path, ledger) => {
  const done = recording.then(() => send(path, ledger));
  recording = done.catch(() => {});
  return done;
};

async function send(path, ledger) {
  const body = readFileSync(path);
  const hash = sha256(body);
  const args = ["contract", "invoke", "--id", REGISTRY, "--network", "testnet", "--", "publish", "--publisher", PUBLISHER, "--subject", SUBJECT, "--data_ledger", String(ledger), "--report_hash", hash, "--uri", `leverwatch/lever-web early ${hash.slice(0, 8)}`];
  for (let i = 0; ; i++) {
    try {
      const { stderr } = await run("stellar", args, { timeout: 60_000 });
      const tx = (stderr.match(/\/tx\/([0-9a-f]{64})/g) || []).at(-1);
      if (!tx) throw new Error("no transaction");
      let op = null;
      for (let k = 0; k < 8 && !op; k++) {
        op = (await horizon(anchorOperation(tx.slice(4))).catch(() => null))?._embedded.records[0];
        if (!op) await sleep(1500);
      }
      if (!op) throw new Error("the transaction could not be read back");
      return { sha256: hash, tx: tx.slice(4), recorded: op.created_at };
    } catch (e) {
      // the CLI's own message may hold the command; only its last lines are useful
      if (i === 2) throw new Error(`not recorded: ${String(e.stderr || e.message).split("\n").filter((l) => !/secret/i.test(l)).slice(-3).join(" ")}`);
      await sleep(2000);
    }
  }
}

const state = read("state.json", null) || { since: new Date().toISOString().replace(/\.\d+Z/, "Z"), gaps: [] };
const [uploads, calls, switches, missed, checks] = ["uploads.json", "calls.json", "switches.json", "missed.json", "effects.json"].map((f) => read(f, []));
const queue = [];
let dirty = true;

async function onUpload(op) {
  if (uploads.some((u) => u.tx === op.transaction_hash)) return;
  const tx = await horizon(`/transactions/${op.transaction_hash}`);
  const wasm = uploadedCode(tx.envelope_xdr);
  if (!wasm) return log("no code in", op.transaction_hash);
  const code = sha256(wasm);
  const names = functions(wasm);
  const list = await candidates(op);
  const found = match(code, names, list);
  const upload = { tx: op.transaction_hash, time: op.created_at, ledger: Number(BigInt(op.paging_token) >> 32n), account: op.source_account };
  const seen = { code, ...upload, used: list.length, call: null };
  if (found && !calls.some((c) => c.code === code && found.contracts.every((x) => c.contracts.includes(x)))) {
    const name = `calls/${op.created_at.replace(/[-:]/g, "")}-${code.slice(0, 8)}.json`;
    const call = { code, contracts: found.contracts, from: found.from, shared: found.shared, upload };
    writeFileSync(file(name), JSON.stringify(call, null, 1));
    const anchor = await record(file(name), upload.ledger);
    calls.push({ file: name, ...anchor, ...call });
    seen.call = name;
    log(`called ${code.slice(0, 8)} for ${found.contracts.length} contract(s), ${found.contracts[0]}, ${(Date.parse(anchor.recorded) - Date.parse(upload.time)) / 1000}s after the upload`);
  } else log(`upload ${code.slice(0, 8)}: ${found ? "already called" : `no match among ${list.length}`}`);
  uploads.push(seen);
  write("uploads.json", uploads);
  write("calls.json", calls);
  dirty = true;
}

// ---------- what the code changes for users, slower than the call and never in its way ----------

const bin = process.env.EARLY_BIN;
const tried = new Map();
let checking = null;

/** The next thing to work out: a call not looked at yet, or one whose contract has switched since. */
function nextCheck() {
  for (const call of calls.slice(-40)) {
    const { result, at } = outcome(call, switches);
    const wanted = result === "right" ? [at.contract, ...call.contracts.filter((c) => c !== at.contract)] : call.contracts;
    for (const contract of wanted.slice(0, CHECKED)) {
      const done = checks.find((e) => e.call === call.file && e.contract === contract);
      const landed = switches.some((s) => s.contract === contract && s.code === call.code && Date.parse(s.time) > Date.parse(call.recorded));
      const id = `${call.file} ${contract} ${landed && done ? "after" : "before"}`;
      if ((tried.get(id) || 0) >= 2) continue;
      if (!done) return { id, call, contract };
      if (landed && !done.after) return { id, call, contract, done };
    }
  }
  return null;
}

async function checkUsers({ id, call, contract, done }) {
  tried.set(id, (tried.get(id) || 0) + 1);
  const name = `effects/${call.file.slice(6, -5)}-${contract.slice(0, 8)}`;
  if (!done) {
    const request = await requestFor(contract, call.from, call.code);
    const answer = await effects(bin, request);
    writeFileSync(file(`${name}.json`), JSON.stringify(answer, null, 1));
    const anchor = await record(file(`${name}.json`), answer.ledgers[0]);
    writeFileSync(file(`${name}.request.json`), JSON.stringify(request));
    checks.push({ call: call.file, contract, file: `${name}.json`, ...anchor });
    log(`${contract}: ${answer.items.length} calls and questions tried with both codes`);
  } else {
    // the same calls on mainnet as the switch left it
    const answer = await effects(bin, read(`${name}.request.json`));
    writeFileSync(file(`${name}.after.json`), JSON.stringify(answer, null, 1));
    done.after = { file: `${name}.after.json`, ...held(read(done.file), answer) };
    log(`${contract}: after the switch ${done.after.same} as expected, ${done.after.other} not`);
  }
  write("effects.json", checks);
  dirty = true;
}

function startCheck() {
  const next = bin && !checking && nextCheck();
  if (!next) return;
  checking = checkUsers(next).catch((e) => { log(`${next.contract}: not checked, ${String(e.stderr || e.message).slice(0, 200)}`); }).then(push).then(() => { checking = null; });
}

async function readSwitches() {
  const filters = [{ type: "system", topics: [[UPDATED, "**"]] }];
  for (let i = 0; i < 40; i++) {
    const r = await rpc(RPCS, "getEvents", state.events ? { filters, pagination: { cursor: state.events, limit: 1000 } } : { startLedger: state.ledger, filters, pagination: { limit: 1000 } });
    for (const e of r.events || []) {
      const s = switchOf(e);
      if (switches.some((x) => x.tx === s.tx && x.contract === s.contract && x.code === s.code)) continue;
      switches.push(s);
      dirty = true;
      const call = calls.find((c) => c.code === s.code);
      log(`switched ${s.contract} to ${s.code ? s.code.slice(0, 8) : "?"}${call ? call.contracts.includes(s.contract) ? ", as called" : ", NOT the contract called" : ""}`);
    }
    const at = r.cursor ? Number(BigInt(r.cursor.split("-")[0]) >> 32n) : r.latestLedger;
    const same = r.cursor === state.events;
    state.events = r.cursor || state.events;
    if (same || at >= r.latestLedger - 1) break;
  }
  write("switches.json", switches);
}

let pushing = Promise.resolve();
const push = () => (pushing = pushing.then(async () => {
  // a run that stops early starts again at the first upload it did not finish
  write("state.json", queue.length ? { ...state, cursor: String(BigInt(queue[0].paging_token) - 1n) } : state);
  if (process.env.PUSH === "no" || !dirty) return;
  dirty = false;
  const git = (...a) => run("git", ["-C", dir, ...a]);
  await git("add", "-A");
  await git("commit", "-q", "-m", `early ${new Date().toISOString().slice(0, 16)}Z`).catch(() => null);
  for (let i = 1; i <= 3; i++) {
    try { return void (await git("push", "-q", "origin", "HEAD:early")); } catch { await sleep(3000 * i); }
  }
  dirty = true;
  log("the push failed; the next one sends it");
}));

for (const folder of ["calls", "effects"]) mkdirSync(file(folder), { recursive: true });
const newest = async () => (await horizon("/operations?order=desc&limit=1"))._embedded.records[0];
if (state.cursor && Date.now() - Date.parse(state.read) > CATCH_UP * 1000) {
  const now = await newest();
  state.gaps.push({ from: state.read, to: now.created_at });
  log(`nothing was read from ${state.read} to ${now.created_at}`);
  state.cursor = now.paging_token;
}
if (!state.cursor) {
  const now = await newest();
  Object.assign(state, { cursor: now.paging_token, read: now.created_at, ledger: Number(BigInt(now.paging_token) >> 32n) });
}

let [lastSwitches, lastPush, failed, operations] = [0, Date.now(), 0, 0];
let work = Promise.resolve();
let stopped = false;
while (!stopped && Date.now() / 1000 < until) {
  let full = false;
  try {
    const list = (await horizon(`/operations?order=asc&limit=200&cursor=${state.cursor}`))._embedded.records;
    full = list.length === 200;
    operations += list.length;
    // one at a time, off to the side: reading goes on, and two records never share a sequence number
    const found = list.filter(isUpload);
    for (const op of found) {
      queue.push(op);
      work = work.then(() => onUpload(op)).catch((e) => {
        log(`${op.transaction_hash}: ${e.message}`);
        failed++;
        missed.push({ tx: op.transaction_hash, time: op.created_at, account: op.source_account });
        write("missed.json", missed);
      }).then(() => { queue.shift(); return push(); });
    }
    if (list.length) Object.assign(state, { cursor: list.at(-1).paging_token, read: list.at(-1).created_at });
  } catch (e) { log(e.message); failed++; }
  if (Date.now() - lastSwitches > 30_000) {
    lastSwitches = Date.now();
    await readSwitches().catch((e) => { log(`switches: ${e.message}`); failed++; });
  }
  startCheck();
  if (Date.now() - lastPush > 600_000) {
    lastPush = Date.now();
    log(`${operations} operations read, last from ${state.read}; ${uploads.length} uploads, ${calls.length} calls, ${switches.length} switches`);
    dirty = true;
    await push();
  }
  if (failed > 200) stopped = true;
  if (!full) await sleep(3000);
}
await work;
await checking;
await readSwitches().catch(() => {});
dirty = true;
await push();
log(`done: ${operations} operations, ${uploads.length} uploads, ${calls.length} calls, ${switches.length} switches, ${failed} failures`);
process.exit(failed > 200 ? 1 : 0);
