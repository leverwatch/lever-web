// The guard's test, on Stellar testnet: the same payment approved twice, then the payment contract's
// admin changes something, then both approvals are sent. Once with a raised fee, once with new code.
// Runs in Node and in the browser: `S` is @stellar/stellar-sdk, and `on` hears about each step.
const RPC = "https://soroban-testnet.stellar.org";
const HORIZON = "https://horizon-testnet.stellar.org";
const AMOUNT = 100n * 10_000_000n;
const FEE = 100; // basis points, so 1%
const RAISED = 9_000;

// Connections drop, and one lost answer should not end the test: every request is asked again.
async function again(ask) {
  for (let i = 1; ; i++) {
    try {
      return await ask(i);
    } catch (e) {
      if (i === 8) throw e;
      await new Promise((done) => setTimeout(done, 1000 * Math.min(i, 3)));
    }
  }
}

export async function runGuardTest(S, { guard, pay, swapped }, on = () => {}) {
  const net = S.Networks.TESTNET;
  const server = new S.rpc.Server(RPC);
  const xlm = S.Asset.native().contractId(net);
  const { scvVec } = S.xdr.ScVal;
  const address = (a) => new S.Address(a.publicKey?.() ?? a).toScVal();
  const symbol = (s) => S.nativeToScVal(s, { type: "symbol" });
  const u32 = (n) => S.nativeToScVal(n, { type: "u32" });
  const invoke = (contract, fn, args, auth = []) =>
    S.Operation.invokeContractFunction({ contract, function: fn, args, auth });

  async function newAccount() {
    for (let i = 0; i < 6; i++) {
      // a new key each time: friendbot funds an account once, even if its answer was lost
      const key = S.Keypair.random();
      const r = await fetch(`https://friendbot.stellar.org?addr=${key.publicKey()}`).catch(() => null);
      if (r?.ok) return key;
      await new Promise((done) => setTimeout(done, 1500 * (i + 1)));
    }
    throw new Error("Testnet's friendbot did not fund a test account. Try again in a minute.");
  }

  async function balance(key) {
    return again(async () => {
      const account = await (await fetch(`${HORIZON}/accounts/${key.publicKey()}`, { cache: "no-store" })).json();
      return Number(account.balances.find((b) => b.asset_type === "native").balance);
    });
  }

  async function prepare(source, op) {
    const account = await again(() => server.getAccount(source.publicKey()));
    const tx = new S.TransactionBuilder(account, { fee: "1000000", networkPassphrase: net })
      .addOperation(op)
      .setTimeout(180)
      .build();
    const sim = await again(() => server.simulateTransaction(tx));
    return { tx, sim, refused: S.rpc.Api.isSimulationError(sim) ? sim.error : null };
  }

  async function send(source, tx) {
    tx.sign(source);
    let tries;
    const sent = await again((i) => ((tries = i), server.sendTransaction(tx)));
    // the network takes a transaction once: if the answer was lost, a second copy may be refused,
    // and only the result tells
    if (sent.status === "ERROR" && tries === 1) throw new Error(`the network did not accept ${sent.hash}`);
    const result = await again(() => server.pollTransaction(sent.hash, { attempts: 60 }));
    return { hash: sent.hash, ok: result.status === "SUCCESS", value: result.returnValue };
  }

  async function run(source, op) {
    const { tx, sim, refused } = await prepare(source, op);
    if (refused) throw new Error(refused);
    const done = await send(source, S.rpc.assembleTransaction(tx, sim).build());
    if (!done.ok) throw new Error(`transaction ${done.hash} failed`);
    return done;
  }

  const upload = async (source, wasm) =>
    S.scValToNative((await run(source, S.Operation.uploadContractWasm({ wasm }))).value);

  /** The user signs the call alone, not a transaction. Whoever holds the approval can submit it. */
  async function approve(user, relayer, contract, fn, args) {
    const { sim, refused } = await prepare(relayer, invoke(contract, fn, args));
    if (refused) throw new Error(refused);
    const until = sim.latestLedger + 200;
    const auth = await Promise.all(sim.result.auth.map((e) => S.authorizeEntry(e, user, until, net)));
    return invoke(contract, fn, args, auth);
  }

  /** One payment contract, one user, and one change by the contract's admin. */
  async function trial(name, code, newCode) {
    const [admin, user, shop, relayer] = await Promise.all(Array.from({ length: 4 }, newAccount));
    const deployed = await run(
      admin,
      S.Operation.createCustomContract({
        address: new S.Address(admin.publicKey()),
        wasmHash: code,
        constructorArgs: [address(admin)],
      }),
    );
    const contract = String(S.scValToNative(deployed.value));
    await run(admin, invoke(contract, "set_fee", [u32(FEE)]));
    on({ trial: name, step: "ready", contract });

    const payArgs = [address(user), address(shop), address(xlm), S.nativeToScVal(AMOUNT, { type: "i128" })];
    // the pin: this code, and a fee() that still answers 1%
    const field = (key, val) => new S.xdr.ScMapEntry({ key: symbol(key), val });
    const setting = S.xdr.ScVal.scvMap([
      field("args", scvVec([])),
      field("read", symbol("fee")),
      field("value", scvVec([u32(FEE)])),
    ]);
    const pin = S.xdr.ScVal.scvMap([
      field("code", S.nativeToScVal(code)),
      field("contract", address(contract)),
      field("settings", scvVec([setting])),
    ]);
    const guardArgs = [address(user), scvVec([pin]), address(contract), symbol("pay"), scvVec(payArgs)];

    const result = { contract };
    if (name === "fee") {
      const start = await balance(shop);
      const before = await run(relayer, await approve(user, relayer, guard, "call", guardArgs));
      result.before = { hash: before.hash, shop: (await balance(shop)) - start };
      on({ trial: name, step: "before", ...result.before });
    }

    const plain = await approve(user, relayer, contract, "pay", payArgs);
    const guarded = await approve(user, relayer, guard, "call", guardArgs);
    const early = await prepare(relayer, guarded);
    on({ trial: name, step: "approved" });
    const change = newCode
      ? await run(admin, invoke(contract, "upgrade", [S.nativeToScVal(newCode)]))
      : await run(admin, invoke(contract, "set_fee", [u32(RAISED)]));
    result.change = { hash: change.hash };
    on({ trial: name, step: "changed", hash: change.hash });

    // The guard refuses in simulation, so a wallet would never send this. It is sent here to leave a
    // record. New code is added to the entries it may load, so only the guard can be what stops it.
    const expected = newCode ? "Error(Contract, #1)" : "Error(Contract, #3)";
    const { refused } = await prepare(relayer, guarded);
    if (!refused?.includes(expected)) throw new Error(`expected ${expected}, got ${refused}`);
    const tx = S.rpc.assembleTransaction(early.tx, early.sim);
    if (newCode) {
      const key = S.xdr.LedgerKey.contractCode(new S.xdr.LedgerKeyContractCode({ hash: newCode }));
      const data = new S.SorobanDataBuilder(early.sim.transactionData.build());
      data.setReadOnly([...data.getReadOnly(), key]);
      tx.setSorobanData(data.build());
    }
    const userBefore = await balance(user);
    const stopped = await send(relayer, tx.build());
    if (stopped.ok) throw new Error("the guard let the payment through");
    result.guarded = { hash: stopped.hash, lost: userBefore - (await balance(user)) };
    on({ trial: name, step: "guarded", ...result.guarded });

    const [shopBefore, adminBefore] = [await balance(shop), await balance(admin)];
    const taken = await run(relayer, plain);
    result.plain = {
      hash: taken.hash,
      shop: (await balance(shop)) - shopBefore,
      admin: (await balance(admin)) - adminBefore,
    };
    on({ trial: name, step: "plain", ...result.plain });
    const paid = [result.before?.shop ?? 99, result.plain.shop, result.plain.admin, result.guarded.lost];
    if (paid.map(Math.round).join() !== "99,10,90,0") {
      throw new Error(`the balances are not what this test describes: ${paid}`);
    }
    return result;
  }

  on({ step: "start" });
  const setup = await Promise.all([newAccount(), newAccount()]);
  const [code, newCode] = await Promise.all([upload(setup[0], pay), upload(setup[1], swapped)]);
  const [fee, replaced] = await Promise.all([trial("fee", code), trial("code", code, newCode)]);
  return { code, newCode, fee, replaced };
}
