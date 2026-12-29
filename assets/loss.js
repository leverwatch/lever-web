// The most a signature lets leave an account, whatever the contracts in the transaction do.
//
//   import { checkTransaction } from "./guard.js";
//   import { worstCase } from "./loss.js";
//   const approvals = await worstCase(await checkTransaction(envelopeXdr));
//   // [{ title: "At most 10 XLM can leave your account.", lines: [...] }]
//
// On Stellar a contract can move a signer's tokens only through calls listed in the signature, each
// with its amount. So the list is a limit. What the signer gets back is not on it: the contract's
// own code decides that. Nothing is signed or sent.

import { RPCS } from "./quick.js";
import { stillKnown } from "./guard.js";
import { functionsOf, readSetting } from "./pins.js";

const ENDLESS = 10n ** 30n; // allowances meant to have no limit are written as the largest number
const short = (a) => `${a.slice(0, 5)}…${a.slice(-4)}`;
const idOf = (v) => (v && v.t === "addr" ? v.v.id : null);

// 100000000 with 7 decimals is "10"
export function units(raw, decimals) {
  const n = BigInt(raw);
  const one = 10n ** BigInt(decimals);
  const rest = String(n % one).padStart(decimals, "0").replace(/0+$/, "");
  return (n / one).toLocaleString("en-US") + (decimals && rest ? `.${rest}` : "");
}

// The token calls one approval lists for its owner: transfers and burns take money out now, an
// allowance lets someone take it later. Everything else it approves is only named.
export function approved(root, owner) {
  const out = { moves: [], allowances: [], others: [] };
  const visit = ({ call, subs }) => {
    if (call) {
      const a = call.args;
      const mine = idOf(a[0]) === owner;
      const is = (name, n) => mine && call.function === name && a.length === n;
      const amount = (v) => v && v.t === "int" && BigInt(v.v) >= 0n;
      if (is("transfer", 3) && a[1].t === "addr" && amount(a[2])) out.moves.push({ token: call.contract, to: idOf(a[1]) || "", amount: BigInt(a[2].v) });
      else if (is("burn", 2) && amount(a[1])) out.moves.push({ token: call.contract, to: null, amount: BigInt(a[1].v) });
      else if (is("approve", 4) && a[1].t === "addr" && amount(a[2])) out.allowances.push({ token: call.contract, spender: idOf(a[1]) || "", amount: BigInt(a[2].v), until: Number(a[3].v) });
      else out.others.push({ contract: call.contract, function: call.function });
    }
    subs.forEach(visit);
  };
  visit(root);
  return out;
}

// The least a call asks to get back, by the names the contract gives its own arguments
// (min_out, out_min, amount_out_min). The token is known only when an argument names it too.
export function askedBack(call, args) {
  const at = args.findIndex((n, i) => /min/i.test(n) && /out/i.test(n) && call.args[i] && call.args[i].t === "int");
  if (at < 0) return null;
  const token = args.findIndex((n, i) => /^(token|asset)_?out$/i.test(n) && idOf(call.args[i]));
  return { name: args[at], amount: BigInt(call.args[at].v), token: token < 0 ? null : idOf(call.args[token]) };
}

const list = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

// The sentences for one approval. `tokens` maps a token to { symbol, decimals }, `back` is what
// askedBack found, `yours` is false when several accounts sign and each must be named.
export function explain(approval, { result, tokens, back, yours = true }) {
  const { owner, until } = approval;
  const { moves, allowances, others } = approved(approval.root, owner);
  const find = (id) => result.contracts.find((c) => c.id === id);
  const nameOf = (id) => {
    const c = find(id);
    return (c && c.known && c.known.name) || (id ? short(id) : "an account");
  };
  const sum = (token, amount) => {
    if (amount >= ENDLESS) return `any amount of ${tokens.get(token)?.symbol || short(token)}`;
    const t = tokens.get(token);
    return t ? `${units(amount, t.decimals)} ${t.symbol}` : `${amount.toLocaleString("en-US")} of the smallest units of ${short(token)}`;
  };
  const whose = yours ? "your account" : short(owner);
  const called = find(approval.root.call?.contract);
  const open = Boolean(called && !called.sac && (called.externalRef || called.code?.replaceVia.length));
  const lines = [];
  let title;

  if (moves.length) {
    const totals = new Map();
    for (const m of moves) totals.set(m.token, (totals.get(m.token) || 0n) + m.amount);
    title = `At most ${list([...totals].map(([t, n]) => sum(t, n)))} can leave ${whose}.`;
    const byNetwork = [...totals.keys()].every((t) => find(t)?.sac);
    const loose = [...totals.keys()].filter((t) => find(t) && !find(t).sac && find(t).code?.replaceVia.length);
    lines.push(byNetwork
      ? "The Stellar network enforces this limit, whatever the contracts do."
      : `A token's own code enforces this limit${loose.length ? `, and the code of ${list(loose.map((t) => tokens.get(t)?.symbol || short(t)))} can be replaced` : ""}.`);
    for (const to of new Set(moves.map((m) => m.to))) {
      const parts = moves.filter((m) => m.to === to);
      const what = moves.length > 1 ? list(parts.map((m) => sum(m.token, m.amount))) : "It";
      const many = parts.length > 1;
      if (to === null) lines.push(`${what} ${many ? "are" : "is"} destroyed.`);
      else lines.push(`${what} ${many ? "go" : "goes"} to ${nameOf(to)}.`);
    }
  } else if (allowances.length) title = `Nothing leaves ${whose} now, but this lets someone take money later.`;
  else title = `This signature sets no limit${yours ? "" : ` for ${short(owner)}`}.`;

  const inside = others.filter((o) => o.contract !== approval.root.call?.contract);
  if (moves.length && inside.length) lines.push(`It also approves ${list(inside.slice(0, 3).map((o) => `${o.function} on ${nameOf(o.contract)}`))}${inside.length > 3 ? ` and ${inside.length - 3} more calls` : ""}. Money already held there is not in this limit.`);
  for (const a of allowances) lines.push(`${nameOf(a.spender)} can take up to ${sum(a.token, a.amount)} later, until ledger ${a.until.toLocaleString("en-US")}.`);
  if (!moves.length && !allowances.length && others.length) lines.push(`It approves ${others[0].function} on ${nameOf(others[0].contract)} and lists no payment out of ${whose}. What could be lost is whatever that contract already holds for you.`);

  // a direct payment has no contract deciding what comes back
  if (called && !called.sac && others.some((o) => o.contract === called.id)) {
    const asked = back && back.amount > 0n ? (back.token ? sum(back.token, back.amount) : `${back.amount.toLocaleString("en-US")} (${back.name})`) : null;
    if (moves.length) lines.push(asked
      ? `The call asks for at least ${asked} back. Your signature does not promise it: only the code of ${nameOf(called.id)} does.`
      : `What comes back is not in your signature: only the code of ${nameOf(called.id)} decides it.`);
    const known = stillKnown(called);
    if (!open) lines.push(called.code ? "That code cannot be replaced." : "That code could not be read.");
    else {
      const who = known?.one_key ? "One key can replace that code at once." : "That code can be replaced.";
      lines.push(until
        ? `${who} Someone else can send this approval until ledger ${until.toLocaleString("en-US")}, and it still works if the code or a setting, such as a fee, changes first.`
        : `${who} If that happens first, this transaction normally fails, because it lists the code it may run. A changed setting, such as a fee, does not stop it.`);
    }
  }
  return { owner, until, moves, allowances, title, lines, guard: Boolean(until && open) };
}

export async function tokenInfo(c, rpcUrl) {
  if (c.sac) return { symbol: c.asset ? c.asset.split(":")[0] : short(c.id), decimals: 7 };
  const [symbol, decimals] = await Promise.all([readSetting(c.id, "symbol", rpcUrl), readSetting(c.id, "decimals", rpcUrl)]);
  if (!symbol || !decimals || !/^\d{1,2}$/.test(decimals.shown)) return null;
  return { symbol: symbol.shown.slice(0, 16), decimals: Number(decimals.shown) };
}

// One answer per approval in a checked transaction; null when it calls no contract.
export async function worstCase(result, { rpcUrl = RPCS } = {}) {
  const { tx } = result;
  if (!tx.call || !tx.call.contract) return null;
  if (!tx.prepared && !tx.auth.length) return [{ title: "The limit is not known yet.", lines: ["This transaction was not prepared, so it does not list what your signature allows. Paste the one your wallet asks you to sign."], moves: [], allowances: [], guard: false }];
  if (!tx.auth.length) return [{ title: "This transaction approves no payment out of your account.", lines: ["It carries no approval for any contract to act for you."], moves: [], allowances: [], guard: false }];
  const approvals = tx.auth.map((a) => ({ ...a, owner: a.by || tx.source }));
  const called = result.contracts.find((c) => c.id === tx.call.contract);
  const back = called?.code
    ? await functionsOf(called.code.hash, rpcUrl).then((fns) => fns.find((f) => f.name === tx.call.function)).then((f) => f && askedBack(tx.call, f.args)).catch(() => null)
    : null;
  const used = new Set(approvals.flatMap((a) => { const p = approved(a.root, a.owner); return [...p.moves, ...p.allowances].map((m) => m.token); }));
  if (back?.token) used.add(back.token);
  const tokens = new Map();
  await Promise.all(result.contracts.filter((c) => used.has(c.id)).map(async (c) => {
    const info = await tokenInfo(c, rpcUrl).catch(() => null);
    if (info) tokens.set(c.id, info);
  }));
  const yours = new Set(approvals.map((a) => a.owner)).size === 1;
  return approvals.map((a) => explain(a, { result, tokens, back: a.root.call?.contract === tx.call.contract ? back : null, yours }));
}
