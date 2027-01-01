# lever-web

**Lever's live site. Who can drain the Stellar contract holding your money? See the keys. Stop the payment. Get out in time.**

Paste a contract address or a transaction. In a few seconds you see whether the code can be replaced, by whom, and how many keys that takes. No wallet needed, and nothing is signed or sent.

[![The Check page on a real swap: it can run 17 contracts, and one key can replace the code of the contract it calls, at once](https://raw.githubusercontent.com/leverwatch/lever/main/docs/images/check-swap.gif)](https://leverwatch.pages.dev/sign.html)

**[Demo video, 2 minutes](https://www.youtube.com/watch?v=HNnNRJXty5k)** · **[Live site](https://leverwatch.pages.dev/)** · **[Check a transaction](https://leverwatch.pages.dev/sign.html)** · **[Search 470 contracts](https://leverwatch.pages.dev/directory.html)** · [Engine and CLI (lever, start there)](https://github.com/leverwatch/lever) · [Contracts](https://github.com/leverwatch/lever-contracts) · [Open data](https://leverwatch.pages.dev/data/latest.json)

[![ci](https://github.com/leverwatch/lever-web/actions/workflows/ci.yml/badge.svg)](https://github.com/leverwatch/lever-web/actions/workflows/ci.yml) [![track](https://github.com/leverwatch/lever-web/actions/workflows/track.yml/badge.svg)](https://github.com/leverwatch/lever-web/actions/workflows/track.yml) Same site on GitHub Pages: [leverwatch.github.io/lever-web](https://leverwatch.github.io/lever-web/).

## What it has done so far

Since 22 Dec 2026 (the site's first screen shows the live count):

- **470 contracts from 57 projects checked**: the whole of StellarExpert's public directory. One signature can replace the code of 51 of them at once, across 24 projects (26 Dec 2026).
- **22 contracts mapped in full** from Blend v2, Soroswap, Aquarius, DeFindex and FxDAO, with the evidence for each answer.
- **The last 90 days of admin calls** by every role account (Alerts page, "History"). Each code or control change on a mapped contract links to its mainnet transaction; routine calls are counted by function.
- **About $98M held** on 26 Dec 2026 by the mapped contracts, priced by the oracle the mapped Blend pools use (home page, "Where the money is").
- **Every published version recorded on Stellar testnet**, starting with [this one](https://stellar.expert/explorer/testnet/tx/a08b2afbf4cc18fdcd756aa2df8340ac0a785a9a8961474ee0506d980eb718e4). [`data/anchors.json`](https://leverwatch.pages.dev/data/anchors.json) lists them all, and `node scripts/verify.mjs https://leverwatch.pages.dev/` rechecks them with no keys.
- **Watcher runs** that compare every mapped contract with its previous snapshot. On 29 Dec 2026 at 09:35 UTC they found their first: new code had been scheduled for Aquarius contracts an hour earlier ([Alerts](https://leverwatch.pages.dev/alerts.html)).

## Judges: start here

| Path | What you will see | Time | What you need |
| --- | --- | --- | --- |
| [Home page](https://leverwatch.pages.dev/): paste any mainnet contract address, or press one of three sample addresses | Whether its code can be replaced, and each stored role with its key count, read live in your browser | under 1 minute | nothing |
| Home page headline, then "See the evidence" | The Soroswap aggregator v3: one key, the authority path, every admin call with its mainnet simulation | 1 minute | nothing |
| Manifests page | Four protocols' public docs checked claim by claim against the chain, and what the docs leave out | 1 minute | nothing |
| Home page, "What Lever found on mainnet" | Findings computed from the data on every run, each with its transactions: the key that upgraded the Soroswap aggregator v3 on 23 Nov; Aquarius's emergency key switching off the 3-day upgrade wait on 6 Dec while the code of all 5 mapped Aquarius contracts was replaced; the one key that can replace the contract administering FxDAO's USDx | 1 minute | nothing |
| [Check page](https://leverwatch.pages.dev/sign.html): press "A real swap", or paste your own transaction | Every contract that transaction can run, nested ones included (17 for that swap), who can change each one, who can pause the ones Lever maps in full, and new code already scheduled. Under it, the most that can leave your account (10 XLM), and what your signature does not promise; read live, nothing signed or sent | 1 minute | nothing |
| Check page: press "A swap with new code waiting" | What 1 XLM buys today, and what it would buy with the scheduled code of 2 contracts in place, from two simulations. These belong to a second deployment labelled Aquarius, not to the 205 contracts of the forecast. If that upgrade has landed or been called off since, there is nothing waiting and no such box | 1 minute | nothing |
| [Home page, Lever Guard](https://leverwatch.pages.dev/#guard): press "Run this test now" | Your browser makes test accounts on Stellar testnet and sends the same approved payment with and without the guard, after a fee is raised to 90% and after code is replaced. With the guard, both are refused. Each transaction is linked | 1 minute | nothing |
| [Home page, Lever Exit](https://leverwatch.pages.dev/#exit): press "Run this test now" | Two people save in the same pool on Stellar testnet, and its admin schedules code that keeps every withdrawal. The one who signed an exit order gets out: a stranger sends it, for a tip. The other gets nothing. Each transaction is linked | 1.5 minutes | nothing |
| [Wallet page](https://leverwatch.pages.dev/wallet.html): press "A wallet that swaps", or paste your own address | Every contract its latest 200 transactions ran, the ones inside a swap included, who can change each one, which waits can be skipped, and what changed since Lever's published reading of 26 Dec 2026. On your next visit it says what changed since your last one | 1 minute | nothing |
| [Signer page](https://leverwatch.pages.dev/signer.html): press "See them" on any row | Every contract one signer has a part in changing, what it can do to each, and whether it needs anyone else | 1 minute | nothing |
| Check page, after checking a transaction: press "Make the pins" | The code and settings, such as fee and admin, that the guard would hold each contract to, read live from mainnet | 1 minute | nothing |
| [Directory page](https://leverwatch.pages.dev/directory.html): search a project by name | For every contract in StellarExpert's public directory: whether its code can be replaced, whose signature that takes, whether there is a wait, and upgrades already scheduled with the time they unlock | 1 minute | nothing |
| Alerts page, "History" | Each code, control and fund call on a mapped contract in the last 90 days, including calls inside batches, with its mainnet transaction; the call that installed each contract's running code is marked; everything else grouped by function | 1 minute | nothing |
| Alerts page, "Checked against real upgrades" | Every code upgrade on mainnet the RPC keeps (about 7 days), each with its transaction, the addresses that authorized it, the signer Lever names, and whether they match. When a signer changed after an upgrade, Lever compares with its own earlier published readings | 1 minute | nothing |
| [Forecast page](https://leverwatch.pages.dev/forecast.html) | What the code scheduled for 205 Aquarius contracts will pay, pool by pool, recorded on Stellar before it goes live. Once it is live, the real numbers and any miss | 1 minute | nothing |
| `node scripts/forecast.mjs` | Every forecast checked against its hash on testnet, and every result against a forecast recorded before the upgrade's own transaction, ending in PASS or FAIL | under 1 minute | Node 18+ |
| [Early calls](https://leverwatch.pages.dev/early.html) | Upgrades named from the moment their code is uploaded, recorded on Stellar before the contract switches, with what they change for users. Wrong and late ones stay on the page | 1 minute | nothing |
| `node scripts/early.mjs` | Every early call checked against its hash on testnet, its upload on mainnet and the switch that followed, ending in PASS or FAIL | under 1 minute | Node 18+ |
| Alerts page, "Track record" | Every anchored data version with its testnet transaction | 30 seconds | nothing |
| `node scripts/verify.mjs https://leverwatch.pages.dev/` | The version the site shows and every anchored version checked against Lever's registry and key on testnet, ending in PASS or FAIL | about 30 seconds | Node 18+ |

## Who it is for

Depositors and wallets deciding where money goes; integrators choosing which contracts to route funds through; protocols that want their powers shown in a form anyone can check.

## What is on each page

| Page | What it shows |
| --- | --- |
| `index.html` | The live quick check for any contract, the headline finding computed from the data, the track record counter, and the register: one row per contract (code, who controls it, pause, issuer freeze). |
| `contract.html?id=C...` | One contract: the authority path down to the keys behind it, signer thresholds, every admin function with its mainnet simulation (where a function names its caller, every role and an outsider are tried), asset powers, docs against chain, evidence and limits. |
| `sign.html` | Check before you sign: paste a transaction (XDR) and see every contract it can run and who can change each one, then make the guard's pins for them. The contracts come from the transaction's own footprint, or from a simulation when it has none. |
| `wallet.html` | Paste an account address: every contract its latest 200 transactions ran, read live, and what changed since the last visit. |
| `signer.html?a=G...` | One signer: every contract it has power over, in the directory and the mapped set. Without an address, the signers with a part in the most contracts. |
| `directory.html` | The census: every contract in StellarExpert's public directory, searchable by project, domain or address, each linked to its full report or the live quick check. Where a timelock or multisig signs, it is followed to its wait, its signers and any role that can skip the wait. Made once a day by `.github/workflows/census.yml` with `lever census`. |
| `manifests.html` | Each powers manifest checked claim by claim, the powers it leaves out, and any declaration on the Lever registry by an address that holds a role. |
| `forecast.html` | The forecast of the scheduled Aquarius upgrade, and how it turned out. |
| `early.html` | Upgrades Lever named before they happened, and how each one turned out. |
| `alerts.html` | The anchored track record, the watcher runs and any recorded changes. An example alert is shown and labelled as an example. |

Every number and sentence about a contract is rendered from the JSON that `lever publish` writes into `data/`, or, for the quick check, read live from public endpoints. Nothing about a contract is typed into the pages. `assets/read.js` decides what each page says and is tested in `scripts/read.test.mjs`.

## Check before you sign, in your own wallet or app

The same check is on npm as [`lever-check`](https://www.npmjs.com/package/lever-check), with no dependencies, for browsers and Node 20 or later:

```sh
npm install lever-check
```

```js
import { checkTransaction } from "lever-check";

const { summary, contracts } = await checkTransaction(envelopeXdr);
// summary:   "This transaction can run 17 contracts. Six can have their code replaced."
// contracts: [{ id, called, pending, code, roles, verdict: { level: "danger" | "warn" | "fixed" | "asset" | "unknown", text } }]
```

On its own it reads each contract live from public RPC and Horizon, and says who must sign was not confirmed. To name the signer and warn about a single key, give it what Lever confirmed by simulation. The published data is open to any site:

```js
import { knownContract } from "./read.js"; // assets/read.js in this repo, not in the npm package

const json = async (path) => (await fetch("https://leverwatch.pages.dev/" + path)).json();
const { path } = await json("data/latest.json");
const base = path.replace("index.json", "");
const [index, census] = await Promise.all([json(path), json(base + "census.json")]);
const mapped = index.contracts.filter((c) => c.ok);
const reports = new Map(await Promise.all(mapped.map(async (c) => [c.id, await json(`${base}reports/${c.id}.json`)])));

const known = (id) => knownContract({ index, census, reports }, id);
const { summary } = await checkTransaction(envelopeXdr, { known });
// "This transaction can run 17 contracts. One can have its code replaced at once by a single key. Five more can have their code replaced."
```

If a contract's code has changed since Lever confirmed its signer, the module drops that answer and says so. `scripts/guard.test.mjs` runs it on four real mainnet transactions.

### The most a signature can cost

A contract can move a signer's Stellar assets only through payments listed in the signature, each with its amount. So the list is a limit, whatever the contracts do. `assets/loss.js` works it out, and says what the signature leaves to the contracts:

```js
import { worstCase } from "https://leverwatch.pages.dev/assets/loss.js";

const [approval] = await worstCase(await checkTransaction(envelopeXdr));
approval.title; // "At most 10 XLM can leave your account."
approval.lines; // "... The call asks for at least 1.0850164 USDC back. Your signature does not promise it: only the code of Soroswap aggregator v3 does."
```

**Tested against what really happened.** `node scripts/check-limits.mjs` takes mainnet transactions spread over the last 7 days and compares each limit with what Horizon says left the account. On 28 Dec 2026 it compared 801 transactions: none let out more than Lever's limit.

It does not count the network fee, allowances given earlier, or money a contract already holds. For a token that is not a Stellar asset, the token's own code keeps the limit, and Lever says so. The name of the token asked back is shown only when the contract names it in its arguments.

### Your call under the waiting code

When a contract in the transaction has new code scheduled, that code is already on the ledger. `assets/next.js`, also in the npm package, asks what your call would do once it is live:

```js
import { checkTransaction, nextVersion } from "lever-check"; // 1.2.0 or later

const next = await nextVersion(await checkTransaction(envelopeXdr));
next.title; // "With the new code, you would get the same."
next.lines; // "You would pay 1 XLM and get 606.4305127 AQUA, now and with the new code." (29 Dec 2026)
```

It simulates your call twice, once as it is and once after the calls that put the waiting code in place, and compares the money that moves in and out of your account. Both run through a batch contract already on mainnet, which has no owner and cannot be changed. If an upgrade still has to wait, it can be tried only when the contract has an emergency switch. A contract whose upgrade cannot be tried is named. If the call fails today only because the price moved past the minimum it asks for, both runs leave that minimum out, and the result says so. `nextVersion` returns null when nothing is waiting.

The answer is for this call, at this moment. The same result does not prove the new code is safe.

### Hold them to what you checked

A contract can still change between the check and the call. `pinsFor` turns a check into pins for [Lever's guard contract](https://github.com/leverwatch/lever-contracts#guard), which refuses the call if any pin no longer holds:

```js
import { pinsFor, guardArgs } from "lever-check";

const { pins, left } = await pinsFor(await checkTransaction(envelopeXdr));
// pins: [{ contract, code: "<hash>", settings: [{ read: "get_fee_fraction", value: "<ScVal XDR>", shown: "30" }] }]
// left: how many could not be pinned
```

It pins the contract you call and the others whose code can be replaced. For settings, it reads the contract's own list of functions, tries those named like a fee, an admin or an oracle, and keeps a read only if its simulation writes nothing and asks for no signature. `guardArgs(sdk, ...)` turns the pins into the guard's arguments. The guard has had no outside audit. Try it on testnet. We have used it once on mainnet, with our own money.

The npm package is built from the same files the site uses, with types. `scripts/pack-npm.sh` puts it together in `npm/dist` and tries it.

## Your wallet, and what changed since you last looked

`assets/wallet.js` reads the account's latest 200 transactions from public Horizon and takes the contracts from each one's own footprint, so a pool called by a router is there too. It reads up to 60 of them live in a few requests: the code, the stored roles and any upgrade that is waiting. Who must sign comes from the last published directory pass.

It then compares each contract with an earlier reading: the code hash, the waiting upgrade and the upgrade's signers. The first time, that is the published directory of 26 Dec 2026. After that it is your own last visit, kept in your browser's local storage, for the last five addresses, until you press "Forget this address". A signer that could not be read is never reported as a change.

What it does not do: it does not see contracts used before those 200 transactions, does not know how much of your money a contract holds, and does not run while the page is closed.

`assets/reach.js` answers the opposite question: everything one signer has power over. It counts upgrade calls and skipped waits confirmed in simulation, the right to call off a waiting upgrade, and roles in the mapped contracts, and follows multisigs and timelocks to the signers behind them.

## The live quick check

`assets/quick.js` runs in the browser against public mainnet RPC and Horizon: `rpc.lightsail.network` first, and gateway.fm when that one is busy or does not answer. It reads the contract instance, fetches the Wasm and asks the browser (`WebAssembly.Module.imports`) whether it imports `update_current_contract_wasm` or `update_current_contract_executable_ref`; it lists addresses stored under role-like names and counts the keys each account needs at its medium threshold. It does not simulate calls or follow contracts that hold roles; the full report does both. On 22 Dec 2026 its answers matched the full reports for all 12 contracts then published, and on 26 Dec for all 22.

## The track record

`.github/workflows/track.yml` runs several times a day (its trigger is hourly; GitHub has started it every 4 to 9 hours): it builds lever, runs the watcher and `lever publish`, then calls the registry's `publish` on Stellar testnet with the SHA-256 of the new version's `SHA256SUMS`, signed by a testnet-only key held as a repository secret.

The anchor is appended to `data/anchors.json`. The job commits nothing: the run history lives in the Actions cache and the built site is an artifact. The `data/` folder in this repository holds the first two versions, the one the README of lever links to for the upgrade check, and the one published on 26 Dec 2026 at 21:42 UTC, which a clone shows; the live site is newer.

`.github/workflows/census.yml` reads the whole directory once a day. It refuses a census in which any count fell by more than 10% since the last one. If the drop is real, run it by hand with `accept_drop` ticked.

`scripts/verify.mjs` rechecks it all with no keys: no anchored version may be missing from the live site; the version it shows must be anchored; every file must match `SHA256SUMS`; its hash must match the anchor; and the anchor must be a successful `publish` call with subject `site` on Lever's registry, sent by Lever's key. Those two are fixed in the script and are the trust root:

- registry: `CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ`
- publisher: `GAQONBEFW3XRVOGA6JTZWPRYJVLRQF2ZMLDUEONZ4QKL4NL3GZV2MUYR`

If an anchor fails, the run's new version is dropped and the site stays on the last anchored one.

## The forecast

`.github/workflows/forecast.yml` runs [lever-contracts/forecast](https://github.com/leverwatch/lever-contracts/tree/main/forecast) every half hour, and every 5 minutes once the new code can go live. Each round records the SHA-256 of its forecast on Stellar testnet, with subject `forecast`, and pushes the file to the [`forecast` branch](https://github.com/leverwatch/lever-web/tree/forecast). It has its own testnet key, `GBC7MINLIOGKVFPINNVALJBBSLTM4OAH4HT5XBVBB3LZCDZIUKDWVO2O`, and never touches `data/` or the site.

When a contract's code is replaced, the round compares its real answers with the last forecast recorded before that:

| Result | What it means |
| --- | --- |
| Exact | Every amount is the one forecast, to the last digit |
| As forecast; the pool traded in between | The amounts moved with the pool. On the pool as it is now, the old and the new code differ exactly as forecast |
| Code as forecast | The pool holds no money, so only its code could be compared |
| Missed | Anything else. Misses are listed first |

## Early calls

The forecast needs an upgrade that waits. Most contracts have no wait, but their new code still has to be uploaded first. `.github/workflows/early.yml` reads every operation on mainnet, a few seconds after it happens. For each upload it:

1. lists the contracts the uploader used or made before, and picks those whose code offers the functions most like the new one's, at least half of them shared. A contract that cannot replace its code is left out;
2. records that on Stellar testnet with subject `early` and pushes it to the [`early` branch](https://github.com/leverwatch/lever-web/tree/early);
3. takes up to 15 calls people really made to the contract, runs each with the old and the new code on a copy of mainnet, and records what differs;
4. once the contract switches, marks the call right or late and runs the same calls again.

Before going live the rule was tried on the 21 new codes that contracts on mainnet took in the week to 30 December 2026, using only what was visible before each upload: 14 right, 1 wrong, 6 without a match. In 12 of the 14 the switch came more than 25 seconds after the upload, about what a record takes. None of these count on the page. `node scripts/early-past.mjs` runs the same test on the week before today.

It has its own testnet key, `GDSHR5B43HJ4SEFTHS6L7WCMI62YWG2X5SZ5NSILEWMSYSHVQ6CGEMZG`. On 31 Dec one call came true, [recorded on testnet](https://stellar.expert/explorer/testnet/tx/a41cd780476c0d59d8c9ac1006f3a4157c92245feb3ca0ac3e06806793ec7c94) 9 seconds after the upload and 11 seconds before [the switch on mainnet](https://stellar.expert/explorer/public/tx/2ff701c4a174e58b46a8548302c943703899af862485d36b28a7986cc6b9a95a). On 1 Jan a second one came true, [recorded](https://stellar.expert/explorer/testnet/tx/ab2c5fc1577c647bbf67b4e066907468d7421466b87a372e3e7db72b709b0b46) 9 seconds after the upload and 26 seconds before [the switch](https://stellar.expert/explorer/public/tx/49f9cdf42436a750beaba826645ecd713ab7c91036fccc7c3f9544fff055d667). Neither contract is ours. What each change does was worked out after the switch.

It cannot beat someone who uploads and switches within seconds, and an upload that never goes live stays on the page as "no switch yet". The first call, on 30 Dec at 04:43 UTC, will stay that way: it named a contract that cannot replace its code, before the rule left those out. Code that is put back in the same transaction moves data and is not counted as an upgrade.

## How to run

The site is live at [leverwatch.pages.dev](https://leverwatch.pages.dev/). To run it from a clone (no build step, no keys):

```sh
python3 -m http.server 8000                                   # then open http://localhost:8000
node scripts/check-site.mjs                                   # data and page code checks, as in CI
node --test scripts/*.test.mjs                                # page wording, quick check, transaction check, census rules
npm ci && npm run lint                                        # the code checker, the only thing npm installs here
node scripts/live-check.mjs https://leverwatch.pages.dev/     # every page in Chrome, and a real swap; CI runs it on each push before anything goes live
node scripts/verify.mjs                                       # the track record, against testnet
node scripts/forecast.mjs                                     # the forecast, against testnet and mainnet
node scripts/status.mjs <live site URL>                       # is the live demo usable today (a repo copy's data is not refreshed)
```

Fonts load from Google Fonts; everything else is served from this folder. Node 18 or later.

## Refresh the data by hand

```sh
LEVER_DIR=../lever WATCH_DIR=../watch scripts/build-data.sh
```

This runs the watcher once and `lever publish` against mainnet (read only), writes a new `data/<version>/` folder, then moves `data/latest.json` to it. Older versions stay in place, so a reader mid-load never sees a half-written one.

## Data format

`data/latest.json` points at `data/<version>/index.json`, which lists the contracts (with `ok: false` and the reason when one could not be read), the manifest checks and the watcher files. Reports are under `reports/<contract>.json`, checks under `checks/<name>.json`, each role account's Horizon history in `keys.json`, priced holdings in `values.json`, and `SHA256SUMS` lists every file of the version. `data/anchors.json` lists each anchored version with its hash and transaction. The report schema is defined in the lever repository, `crates/graph/src/report.rs`.

## Two addresses, one site

The site is published on GitHub Pages. Some networks cannot reach GitHub Pages (on 26 Dec 2026, MTN Nigeria could not), so `leverwatch.pages.dev` answers from it through a small Cloudflare relay, `mirror/_worker.js`. It holds no copy of its own, and `verify.mjs` gives the same result on both.

## Limits

- The 22 mapped contracts are a chosen set from five protocols, not all of Stellar DeFi.
- Calls inside a batch are read when the batch passes each call as a contract, a function name and its arguments; other batch shapes count as one call.
- Role history counts only operations an account sent itself, and only as far back as public Horizon keeps (about a year); an admin can also authorize a call inside someone else's transaction. Privileged calls are picked by function name.
- Holdings count the tokens the pricing oracle lists plus those the contract references; funds lent out or placed in another contract are not counted, and tokens the oracle has no price for are shown in units.
- The quick check reads storage and signers only; it can miss an admin kept in persistent storage or under an unusual name, and does not confirm callers by simulation.
- Watcher runs cover the times they ran; between runs, changes are caught by the next snapshot comparison and by code-upgrade events, which public RPC keeps for about 7 days.
- Anchors are on testnet. They prove when a version's hash was recorded, not that the data is right; `lever`'s `scripts/validate.py` re-checks the reports independently.

## License

MIT
