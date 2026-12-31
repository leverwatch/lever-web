# lever-check

See every contract a Stellar transaction can run, and who can change each one, before anyone signs it. No dependencies. Works in browsers and in Node 20 or later. It signs and sends nothing.

```sh
npm install lever-check
```

```js
import { checkTransaction } from "lever-check";

const { summary, contracts } = await checkTransaction(envelopeXdr);
// "This transaction can run 17 contracts. Six can have their code replaced."
for (const c of contracts) console.log(c.id, c.verdict.level, c.verdict.text);
```

Used alone it says whether each contract's code can be replaced. To also say who must sign, pass what Lever has confirmed for that contract through the `known` option; Lever's [Check page](https://leverwatch.pages.dev/sign.html) does this with the data it publishes.

## The most it can cost

A signature on Stellar lists every payment it allows, so there is a most that can leave the account, whatever the contracts do. `worstCase` works it out, and says what the signature does not promise:

```js
import { worstCase } from "lever-check";

const [approval] = await worstCase(await checkTransaction(envelopeXdr));
approval.title; // "At most 10 XLM can leave your account."
approval.lines; // "... The call asks for at least 1.0850164 USDC back. Your signature does not promise it: only the code of CARVQ…BDDC4 does."
```

It does not count the network fee, allowances given earlier, or money the contracts already hold.

## Your call under code that is not live yet

Some Stellar contracts announce new code days before it runs. That code is already on the ledger, so `nextVersion` can put it in place in a simulation, make the same call, and compare the money that moves in and out of the account:

```js
import { checkTransaction, nextVersion } from "lever-check";

const next = await nextVersion(await checkTransaction(envelopeXdr));
if (next) {
  next.same;  // true, false, or null when it could not be compared
  next.title; // "With the new code, you would get the same."
  next.lines; // "You would pay 1 XLM and get 606.4305127 AQUA, now and with the new code. ..."
}
```

It is null when no contract in the transaction has new code waiting. The answer is for this call at this moment, on mainnet; the same result does not prove the new code is safe. A transaction that already fails today cannot be compared, and it says why. It asks the RPC for several simulations, so call it after the first check is on the screen.

## Hold them to what you checked

A contract can still change after the check. `pinsFor` takes the code each one runs now and the settings it lets others read, such as its fee and admin. [Lever's guard contract](https://github.com/leverwatch/lever-contracts#guard) refuses the call if any of it is different when the call arrives.

```js
import * as sdk from "@stellar/stellar-sdk";
import { checkTransaction, pinsFor, guardArgs } from "lever-check";

const { pins } = await pinsFor(await checkTransaction(envelopeXdr, { rpcUrl }), { rpcUrl });
const op = sdk.Operation.invokeContractFunction({
  contract: GUARD, // its addresses are in the guard's README
  function: "call",
  args: guardArgs(sdk, { user, pins, target, fn: "pay", args }),
});
```

The guard has had **no outside audit**. Try it on testnet first; its one mainnet use so far was [ours](https://github.com/leverwatch/lever-contracts#on-mainnet). Drop any pinned setting that moves by itself, or it will stop the call.

It reads at most 40 contracts of a transaction, pins at most 8 and holds at most 6 settings of each. It says who could change a contract, not whether the contract is safe.

MIT. Source and tests: [leverwatch/lever-web](https://github.com/leverwatch/lever-web).
