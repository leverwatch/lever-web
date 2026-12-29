// The exit's test, on Stellar testnet: two savers in one pool, and only one signed an exit order.
// The pool's admin schedules code that keeps every withdrawal. One of three watchers sees it, a
// stranger sends the order for its tip, the wait ends, the code goes live, and the other saver
// tries to leave. Runs in Node and in the browser: `S` is @stellar/stellar-sdk.
const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const XLM = 10_000_000n;
const SAVED = 1_000n * XLM;
const TIP = XLM / 2n;
const WAIT = 45; // seconds; the pools this stands for wait 3 days
const DAY = 17_280; // ledgers

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Connections drop, and one lost answer should not end the test: every request is asked again.
async function again(ask) {
  for (let i = 1; ; i++) {
    try {
      return await ask(i);
    } catch (e) {
      if (i === 8) throw e;
      await pause(1000 * Math.min(i, 3));
    }
  }
}

/** What the test and the watcher both need: sending calls, and reading and signing exit orders. */
export function exitTools(S, exit) {
  const net = S.Networks.TESTNET;
  const server = new S.rpc.Server(RPC);
  const { scvVec, scvMap } = S.xdr.ScVal;
  const address = (a) => new S.Address(a.publicKey?.() ?? a).toScVal();
  const symbol = (s) => S.nativeToScVal(s, { type: "symbol" });
  const i128 = (n) => S.nativeToScVal(n, { type: "i128" });
  const u32 = (n) => S.nativeToScVal(n, { type: "u32" });
  const bytes = (b) => S.nativeToScVal(b);
  // a contract's struct is a map with its fields in order
  const struct = (fields) =>
    scvMap(Object.keys(fields).sort().map((key) => new S.xdr.ScMapEntry({ key: symbol(key), val: fields[key] })));
  const invoke = (contract, fn, args, auth = []) =>
    S.Operation.invokeContractFunction({ contract, function: fn, args, auth });

  async function prepare(source, op) {
    const account = await again(() => server.getAccount(source.publicKey()));
    const tx = new S.TransactionBuilder(account, { fee: "1000000", networkPassphrase: net })
      .addOperation(op)
      .setTimeout(180)
      .build();
    const sim = await again(() => server.simulateTransaction(tx));
    return { tx, sim, refused: S.rpc.Api.isSimulationError(sim) ? sim.error : null };
  }

  async function run(source, op) {
    const { tx, sim, refused } = await prepare(source, op);
    if (refused) throw new Error(refused);
    const ready = S.rpc.assembleTransaction(tx, sim).build();
    ready.sign(source);
    let tries;
    const sent = await again((i) => ((tries = i), server.sendTransaction(ready)));
    // the network takes a transaction once: if the answer was lost, a second copy may be refused,
    // and only the result tells
    if (sent.status === "ERROR" && tries === 1) throw new Error(`the network did not accept ${sent.hash}`);
    const result = await again(() => server.pollTransaction(sent.hash, { attempts: 60 }));
    if (result.status !== "SUCCESS") throw new Error(`transaction ${sent.hash} failed`);
    return { hash: sent.hash, value: result.returnValue, fee: sim.minResourceFee };
  }

  /** Asks a contract something, without sending anything. */
  async function read(source, contract, fn, args = []) {
    const { sim, refused } = await prepare(source, invoke(contract, fn, args));
    if (refused) throw new Error(refused);
    return sim.result.retval;
  }

  /** The code a pool has scheduled, from its own storage: { running, waiting, ready }. */
  async function waitingCode(pool) {
    const entry = await again(() => server.getContractData(pool, S.xdr.ScVal.scvLedgerKeyContractInstance()));
    const instance = entry.val.contractData.val.instance;
    const stored = new Map((instance.storage || []).map((e) => [[S.scValToNative(e.key)].flat().join(), e.val]));
    const find = (name) => [...stored].find(([key]) => name.test(key))?.[1];
    const [ready, code] = [find(/^UpgradeDeadline$/), find(/^FutureWasm$/i)];
    const running = String(instance.executable.wasmHash);
    if (!ready || !code || S.scValToNative(ready) === 0n) return { running, waiting: null };
    const waiting = hex(S.scValToNative(code));
    return { running, waiting: waiting === running ? null : waiting, ready: Number(S.scValToNative(ready)) };
  }

  /**
   * The owner signs one order. No transaction is made, and the order cannot be sent until an alarm.
   * `payer` is only the account a simulation needs to find out what the withdrawal itself asks for.
   */
  async function signOrder(user, payer, { pool, fn, args, least, watchers, settings = [], tip, days }) {
    const { running } = await waitingCode(pool);
    const { sim, refused } = await prepare(payer, invoke(pool, fn, args));
    if (refused) throw new Error(refused);
    const until = sim.latestLedger + Math.round(days * DAY);
    const amount = (a) => struct({ token: address(a.token), amount: i128(a.amount) });
    const order = struct({
      user: address(user),
      pool: address(pool),
      code: bytes(unhex(running)),
      function: symbol(fn),
      args: scvVec(args),
      least: scvVec(least.map(amount)),
      watchers: scvVec(watchers.map(address)),
      settings: scvVec(settings.map((s) => struct({ read: symbol(s.read), args: scvVec([]), value: scvVec([s.value]) }))),
      tip: amount(tip),
      until: u32(until),
    });
    const call = (contract, name, list, under = []) =>
      new S.xdr.SorobanAuthorizedInvocation({
        function: S.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new S.xdr.InvokeContractArgs({ contractAddress: new S.Address(contract).toScAddress(), functionName: name, args: list }),
        ),
        subInvocations: under,
      });
    // exactly this: the order, the withdrawal it names, and the tip
    const withdrawal = sim.result.auth.map((e) => e.rootInvocation);
    const paid = tip.amount > 0n ? [call(tip.token, "transfer", [address(user), address(exit), i128(tip.amount)])] : [];
    const approval = await S.authorizeInvocation({
      signer: user,
      validUntilLedgerSeq: until,
      invocation: call(exit, "run", [order], [...withdrawal, ...paid]),
      networkPassphrase: net,
    });
    return { order, approval, until };
  }

  const sendOrder = (order, approval, sender) => invoke(exit, "run", [order, address(sender)], [approval]);

  /** Every order still on chain for a pool, as its owner signed it. */
  async function ordersFor(source, pool) {
    const n = S.scValToNative(await read(source, exit, "count", [address(pool)]));
    const found = await Promise.all(Array.from({ length: n }, (_, i) => read(source, exit, "left", [address(pool), u32(i)])));
    return found.flatMap((left, i) => {
      if (left.type !== "scvMap") return []; // expired
      const field = (name) => left.map.find((e) => S.scValToNative(e.key) === name).val;
      return [{ n: i, order: field("order"), approval: S.xdr.SorobanAuthorizationEntry.fromXDR(S.scValToNative(field("approval"))) }];
    });
  }

  return { S, net, server, address, symbol, i128, u32, bytes, invoke, prepare, run, read, waitingCode, signOrder, sendOrder, ordersFor };
}

export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const unhex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));

export async function runExitTest(S, { exit, pool: code, swapped }, on = () => {}) {
  const t = exitTools(S, exit);
  const { address, i128, bytes, invoke, run } = t;
  const xlm = S.Asset.native().contractId(t.net);

  async function newAccount() {
    for (let i = 0; i < 6; i++) {
      // a new key each time: friendbot funds an account once, even if its answer was lost
      const key = S.Keypair.random();
      const r = await fetch(`https://friendbot.stellar.org?addr=${key.publicKey()}`).catch(() => null);
      if (r?.ok) return key;
      await pause(1500 * (i + 1));
    }
    throw new Error("Testnet's friendbot did not fund a test account. Try again in a minute.");
  }
  const balance = (key) =>
    again(async () => {
      const account = await (await fetch(`${HORIZON}/accounts/${key.publicKey()}`, { cache: "no-store" })).json();
      return Number(account.balances.find((b) => b.asset_type === "native").balance);
    });

  const [admin, signed, unsigned, stranger, watcher] = await Promise.all(Array.from({ length: 5 }, newAccount));
  // the other two watchers are never heard from: they need no account to be named
  const watchers = [S.Keypair.random(), watcher, S.Keypair.random()];
  const upload = async (source, wasm) => S.scValToNative((await run(source, S.Operation.uploadContractWasm({ wasm }))).value);
  const [good, bad] = await Promise.all([upload(admin, code), upload(stranger, swapped)]);
  const deployed = await run(
    admin,
    S.Operation.createCustomContract({
      address: new S.Address(admin.publicKey()),
      wasmHash: good,
      constructorArgs: [address(admin), address(xlm), S.nativeToScVal(BigInt(WAIT), { type: "u64" })],
    }),
  );
  const pool = String(S.scValToNative(deployed.value));
  await Promise.all([signed, unsigned].map((who) => run(who, invoke(pool, "deposit", [address(who), i128(SAVED)]))));
  on({ step: "saved", contract: pool });

  const { order, approval } = await t.signOrder(signed, stranger, {
    pool,
    fn: "withdraw",
    args: [address(signed), i128(SAVED)],
    least: [{ token: xlm, amount: SAVED }],
    watchers,
    settings: [{ read: "get_emergency_mode", value: S.nativeToScVal(false) }],
    tip: { token: xlm, amount: TIP },
    days: 1,
  });
  const left = await run(signed, invoke(exit, "leave", [order, bytes(approval.toXDR())]));
  on({ step: "signed", hash: left.hash });

  const early = await t.prepare(stranger, t.sendOrder(order, approval, stranger));
  if (!early.refused?.includes("Error(Contract, #2)")) throw new Error(`expected NoAlarm, got ${early.refused}`);
  on({ step: "early" });

  const change = await run(admin, invoke(pool, "commit_upgrade", [bytes(bad)]));
  const { waiting, ready } = await t.waitingCode(pool);
  if (waiting !== hex(bad)) throw new Error("the scheduled code was not found in the pool's storage");
  on({ step: "scheduled", hash: change.hash, wait: WAIT });

  const alarm = await run(watcher, invoke(exit, "raise", [address(watcher), address(pool), bytes(unhex(waiting))]));
  on({ step: "alarm", hash: alarm.hash });

  // the stranger knows only the pool: the order comes from the chain
  const [found] = await t.ordersFor(stranger, pool);
  const [ownerBefore, strangerBefore] = await Promise.all([balance(signed), balance(stranger)]);
  const out = await run(stranger, t.sendOrder(found.order, found.approval, stranger));
  const [got, earned] = [(await balance(signed)) - ownerBefore, (await balance(stranger)) - strangerBefore];
  on({ step: "out", hash: out.hash, got, earned });

  const again2 = await t.prepare(stranger, t.sendOrder(found.order, found.approval, stranger));
  if (!again2.refused) throw new Error("the same order could be sent twice");

  while (Date.now() / 1000 < ready + 6) await pause(1000);
  const live = await run(admin, invoke(pool, "apply_upgrade", []));
  on({ step: "live", hash: live.hash });

  const [unsignedBefore, adminBefore] = await Promise.all([balance(unsigned), balance(admin)]);
  const late = await run(unsigned, invoke(pool, "withdraw", [address(unsigned), i128(SAVED)]));
  const [lateGot, taken] = [(await balance(unsigned)) - unsignedBefore, (await balance(admin)) - adminBefore];
  on({ step: "late", hash: late.hash, got: lateGot, taken });

  const paid = [got, taken].map((x) => Math.round(x * 10) / 10);
  if (paid.join() !== "999.5,1000" || lateGot > 0 || earned <= 0) {
    throw new Error(`the balances are not what this test describes: ${[...paid, lateGot, earned]}`);
  }
  return {
    pool, order_id: hex(S.scValToNative(await t.read(stranger, exit, "id", [order]))),
    left: left.hash, scheduled: change.hash, alarm: alarm.hash, out: { hash: out.hash, got, earned },
    live: live.hash, late: { hash: late.hash, got: lateGot, taken },
  };
}
