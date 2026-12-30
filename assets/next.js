// What your call would do under code that is scheduled but not live yet.
//
//   import { checkTransaction } from "./guard.js";
//   import { nextVersion } from "./next.js";
//   const next = await nextVersion(await checkTransaction(envelopeXdr));
//   // { title: "With the new code, you would get the same.", same: true, lines: [...] }
//
// The new code is already on the ledger. One simulated transaction puts it in place, then makes the
// same call; another makes the call alone. The difference is what the upgrade would change for you.
// simulateTransaction takes one call, so both go through a batch contract already on mainnet, which
// has no owner and cannot be changed. Nothing is signed or sent.

import { Reader, scval, address, unb64, b64, u32, rpc, RPCS, decodeStrkey } from "./quick.js";
import { errorName, functionsOf } from "./pins.js";
import { askedBack, tokenInfo, units } from "./loss.js";

export const BATCH = "CBZX5A64HWVYXGGXSSWGYZZTUYFNGVKLAESK3XOZDJXYKLOY7MTCFAEV";
const MAX_TRIED = 8;
const [G, C] = [6 << 3, 2 << 3];
const short = (a) => `${a.slice(0, 5)}…${a.slice(-4)}`;

// ---------- just enough XDR to write a batch call ----------

const text = (s) => { const b = new TextEncoder().encode(s); return [...u32(b.length), ...b, ...Array((4 - (b.length % 4)) % 4).fill(0)]; };
const scAddress = (id) => { const g = decodeStrkey(id, G); return g ? [...u32(0), ...u32(0), ...g] : [...u32(1), ...decodeStrkey(id, C)]; };
export const val = {
  bool: (b) => [...u32(0), ...u32(b ? 1 : 0)],
  bytes: (hex) => [...u32(13), ...u32(hex.length / 2), ...hex.match(/../g).map((x) => parseInt(x, 16))],
  symbol: (s) => [...u32(15), ...text(s)],
  address: (id) => [...u32(18), ...scAddress(id)],
  list: (items) => [...u32(16), ...u32(1), ...u32(items.length), ...items.flat()],
};
// `args` is either a list of values or the untouched bytes of a call's argument list
const oneCall = ({ contract, function: fn, args, xdr }) => val.list([val.address(contract), val.symbol(fn), xdr ? [...u32(16), ...u32(1), ...xdr] : val.list(args)]);

export function batchEnvelope(source, calls) {
  const args = [val.list([]), val.list(calls.map(oneCall)), val.bool(true)];
  return b64([
    ...u32(2), ...u32(0), ...decodeStrkey(source, G), ...u32(100), ...u32(0), ...u32(1), ...u32(0), ...u32(0),
    ...u32(1), ...u32(0), ...u32(24), ...u32(0), ...scAddress(BATCH), ...text("batch"), ...u32(args.length), ...args.flat(),
    ...u32(0), ...u32(0), ...u32(0), // no authorizations, no resource data, no signatures
  ]);
}

// ---------- the calls that put waiting code in place ----------

const plain = (s) => s.replace(/_/g, "").toLowerCase();

// The address to pass for an argument: the role of the same name, or the first admin or owner.
function roleFor(name, roles) {
  const held = roles.filter((r) => !r.pending);
  const role = held.find((r) => plain(r.path) === plain(name)) || (/^(admin|caller|owner)/i.test(name) && held.find((r) => /^(admin|owner)$/i.test(r.path)));
  return role ? role.address : null;
}

// The calls that finish the upgrade `c` has waiting. While it still has to wait, that works only with
// an emergency switch, turned off again before your call. Returns { why } when they cannot be built.
export function finishing(c, fns) {
  const build = (f, more = {}) => {
    const args = f.args.map((name) => {
      if (name in more) return val.bool(more[name]);
      if (/hash|wasm/i.test(name)) return c.pending.code ? val.bytes(c.pending.code) : null;
      const who = roleFor(name, c.roles || []);
      return who && val.address(who);
    });
    return args.every(Boolean) ? { contract: c.id, function: f.name, args } : null;
  };
  const last = fns.find((f) => /^(apply|execute|finalize|finish|complete)_.*(upgrade|update)/.test(f.name)) || fns.find((f) => /^upgrade(_wasm)?$/.test(f.name));
  const finish = last && build(last);
  if (!finish) return { why: "Lever does not know the call that puts it in place" };
  if (c.pending.ready_at <= c.now) return { calls: [finish] };
  const s = fns.find((f) => /^set_emergency/.test(f.name) && f.args.length === 2);
  const on = s && build(s, { [s.args[1]]: true });
  return on ? { calls: [on, finish, build(s, { [s.args[1]]: false })] } : { why: "its wait is not over" };
}

// ---------- what a run did ----------

// Tokens that moved in or out of `owner`, from the contract events of a simulation.
export function movements(events, owner) {
  const net = new Map();
  const id = (v) => (v && v.t === "addr" ? v.v.id : null);
  for (const e of events) {
    const r = new Reader(unb64(e));
    r.u32(); r.u32();
    const token = r.u32() ? { bytes: r.bytes(32) } : null;
    const type = r.u32();
    if (type !== 1 || !token) continue;
    r.u32();
    const topics = Array.from({ length: r.u32() }, () => scval(r));
    const kind = topics[0] && topics[0].t === "sym" ? topics[0].v : "";
    if (!["transfer", "mint", "burn", "clawback"].includes(kind)) continue;
    const data = scval(r);
    const n = data.t === "map" ? (data.v.find((x) => x.k.v === "amount") || {}).v : data;
    if (!n || n.t !== "int") continue;
    const from = kind === "mint" ? null : id(topics[1]);
    const to = kind === "transfer" ? id(topics[2]) : kind === "mint" ? id(topics[1]) : null;
    const key = address(new Reader(Uint8Array.from([...u32(1), ...token.bytes]))).id;
    if (from === owner) net.set(key, (net.get(key) || 0n) - BigInt(n.v));
    if (to === owner) net.set(key, (net.get(key) || 0n) + BigInt(n.v));
  }
  return new Map([...net].filter(([, n]) => n !== 0n).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Which contract refused first, and what it said: the first error event of a failed simulation.
export function causeOf(events) {
  for (const e of events) {
    try {
      const r = new Reader(unb64(e));
      r.u32(); r.u32();
      const id = r.u32() ? address(new Reader(Uint8Array.from([...u32(1), ...r.bytes(32)]))).id : null;
      r.u32(); r.u32();
      const topics = Array.from({ length: r.u32() }, () => scval(r));
      if (!id || !topics[0] || topics[0].v !== "error") continue;
      const data = scval(r);
      return { id, said: data.t === "vec" ? (data.v.find((x) => x.t === "str") || {}).v || "" : data.t === "str" ? data.v : "" };
    } catch { /* another kind of event */ }
  }
  return null;
}

// A failed call in words: what is missing, or the name the contract gives its own error.
async function whyFailed(out, result, rpcUrl) {
  const { id, said } = out.cause || {};
  const c = id && result.contracts.find((x) => x.id === id);
  const token = c && c.sac ? c.asset || "a token" : "";
  if (/balance is not|insufficient balance|not enough balance/i.test(said || "")) return `the account does not hold enough ${token || "of the token"} for it. A swap that was already made has spent that money`;
  if (/trustline entry is missing/i.test(said || "")) return `the account has no trustline for ${token || "a token"} any more, so it cannot receive or send it`;
  const number = Number((/Error\(Contract, #(\d+)\)/.exec(out.error) || [])[1]);
  const hash = c && c.code && c.code.hash;
  const name = Number.isInteger(number) && hash && (await errorName(hash, number, rpcUrl).catch(() => null));
  if (name) return `${(c.known && c.known.name) || short(id)} refuses it with its error "${name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}"`;
  return out.error;
}

async function run(source, owner, calls, rpcUrl) {
  const out = await rpc(rpcUrl, "simulateTransaction", { transaction: batchEnvelope(source, calls), authMode: "record_allow_nonroot" });
  if (out.error) return { error: String(out.error).split("\n")[0], cause: causeOf(out.events || []), ledger: out.latestLedger };
  const answers = scval(new Reader(unb64(out.results[0].xdr))).v;
  return { answer: JSON.stringify(answers.at(-1)), moved: movements(out.events || [], owner), ledger: out.latestLedger };
}

const list = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

// The sentences. `now` and `next` are the two runs, `sum(token, amount)` words an amount.
export function compare(now, next, sum) {
  if (next.error) return { same: false, title: "With the new code, this call would fail.", lines: [`Today it works. With the new code in place the network answered: ${next.error}`] };
  const side = (r, sign) => [...r.moved].filter(([, n]) => (sign > 0 ? n > 0n : n < 0n)).map(([t, n]) => sum(t, n < 0n ? -n : n));
  const [gotNow, gotNext, paidNow, paidNext] = [side(now, 1), side(next, 1), side(now, -1), side(next, -1)].map((x) => list(x) || "nothing");
  if (!now.moved.size && !next.moved.size) {
    const same = now.answer === next.answer;
    return { same, title: same ? "With the new code, this call gives the same answer." : "With the new code, this call gives a different answer.", lines: ["It moves no money of yours, now or then."] };
  }
  if (gotNow === gotNext && paidNow === paidNext) return { same: true, title: "With the new code, you would get the same.", lines: [`You would pay ${paidNow} and get ${gotNow}, now and with the new code.`] };
  return {
    same: false,
    title: gotNow === gotNext ? `With the new code, you would pay ${paidNext} instead of ${paidNow}.` : `With the new code, you would get ${gotNext} instead of ${gotNow}.`,
    lines: [`Today: pay ${paidNow}, get ${gotNow}. With the new code: pay ${paidNext}, get ${gotNext}.`],
  };
}

// The same call asking for at least 1 unit back, whatever the price now. Null when it names no
// minimum, or when its bytes are not in the argument list exactly once.
export function withoutMinimum(call, args) {
  const back = args && askedBack(call, args);
  if (!back || back.amount <= 1n || !call.xdr) return null;
  const at = [];
  for (const tag of [9, 10]) { // u128, i128
    const want = [...u32(tag), ...Array.from({ length: 16 }, (_, i) => Number((back.amount >> BigInt(8 * (15 - i))) & 255n))];
    for (let i = 0; i + want.length <= call.xdr.length; i += 4) if (want.every((b, j) => call.xdr[i + j] === b)) at.push(i);
  }
  if (at.length !== 1) return null;
  const xdr = Uint8Array.from(call.xdr);
  xdr.fill(0, at[0] + 4, at[0] + 20);
  xdr[at[0] + 19] = 1;
  return { call: { ...call, xdr }, back };
}

// Null when no contract in the transaction has new code waiting.
export async function nextVersion(result, { rpcUrl = RPCS } = {}) {
  const { tx } = result;
  const waiting = result.contracts.filter((c) => c.pending && c.code);
  if (!waiting.length || !tx.call || !tx.call.contract) return null;
  const owner = (tx.auth && tx.auth[0] && tx.auth[0].by) || tx.source;
  const nameOf = (c) => (c.known && c.known.name) || short(c.id);
  const left = waiting.slice(MAX_TRIED).map((c) => ({ id: c.id, name: nameOf(c), why: "there were too many to try" }));
  const ready = [];
  let call = tx.call;
  let now = await run(tx.source, owner, [call], rpcUrl);
  let dropped = null;
  if (now.error) {
    // an older swap often fails only because the price moved past the minimum it asked for
    const code = (result.contracts.find((c) => c.id === call.contract) || {}).code;
    const fn = code && code.hash && (await functionsOf(code.hash, rpcUrl).then((fns) => fns.find((f) => f.name === call.function)).catch(() => null));
    const open = fn && withoutMinimum(call, fn.args);
    const again = open && (await run(tx.source, owner, [open.call], rpcUrl));
    if (again && !again.error) [call, now, dropped] = [open.call, again, open.back];
    else if (again) now = again; // the price was not the only reason
  }
  if (now.error) return { same: null, title: "The new code could not be compared.", lines: [`This call already fails today, before any upgrade: ${await whyFailed(now, result, rpcUrl)}.`], tried: [], left, ledger: now.ledger };
  // each one alone first, so one that cannot be put in place does not hide the others
  await Promise.all(waiting.slice(0, MAX_TRIED).map(async (c, i) => {
    const out = await functionsOf(c.code.hash, rpcUrl).then((fns) => finishing(c, fns)).catch(() => ({ why: "its code could not be read" }));
    const alone = out.calls && (await run(tx.source, owner, out.calls, rpcUrl));
    if (alone && !alone.error) ready.push({ i, c, calls: out.calls });
    else left.push({ id: c.id, name: nameOf(c), why: out.why || "putting it in place was refused" });
  }));
  if (!ready.length) return { same: null, title: "The new code could not be tried.", lines: left.map((x) => `${x.name}: ${x.why}.`), tried: [], left, ledger: now.ledger };
  ready.sort((a, b) => a.i - b.i);
  const next = await run(tx.source, owner, [...ready.flatMap((x) => x.calls), call], rpcUrl);
  const tokens = new Map();
  await Promise.all([...new Set([...now.moved.keys(), ...(next.moved || new Map()).keys(), ...(dropped && dropped.token ? [dropped.token] : [])])].map(async (id) => {
    const info = await tokenInfo(result.contracts.find((c) => c.id === id) || { id }, rpcUrl).catch(() => null);
    if (info) tokens.set(id, info);
  }));
  const sum = (id, n) => (tokens.has(id) ? `${units(n, tokens.get(id).decimals)} ${tokens.get(id).symbol}` : `${n.toLocaleString("en-US")} of the smallest units of ${short(id)}`);
  const said = compare(now, next, sum);
  if (dropped) said.lines.push(`As written, this call fails today: it asks for at least ${dropped.token ? sum(dropped.token, dropped.amount) : dropped.amount.toLocaleString("en-US")} back, and the price has moved. Both runs leave that minimum out.`);
  const n = ready.length;
  said.lines.push(`${n === 1 ? "One contract here has" : `${n} contracts here have`} new code waiting. A simulation put it in place first, then made your call.`);
  if (left.length) said.lines.push(`Not tried: ${left.map((x) => `${x.name} (${x.why})`).join("; ")}.`);
  return { ...said, tried: ready.map((x) => x.c.id), left, ledger: next.ledger };
}
