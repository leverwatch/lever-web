# lever-web

**Who can change, pause or drain a Stellar contract: a live register, read from the chain.**

Before you deposit, you should know who can change the rules. Paste any Stellar mainnet contract address and, in a few seconds, this site tells you whether its code can be replaced and who is stored as its admin, with how many keys. For the 22 contracts it maps in full, every answer links to its evidence: on Stellar mainnet today, one key can replace the code of the Soroswap aggregator v3, and on 23 Nov 2026 that key did, installing the code the aggregator runs now ([transaction a63e8e58…ad33](https://stellar.expert/explorer/public/tx/a63e8e58a88623b4a22a0a4cab19c1514ebcc0d28702f04e384bc615e634ad33)).

[![ci](https://github.com/leverwatch/lever-web/actions/workflows/ci.yml/badge.svg)](https://github.com/leverwatch/lever-web/actions/workflows/ci.yml) [![track](https://github.com/leverwatch/lever-web/actions/workflows/track.yml/badge.svg)](https://github.com/leverwatch/lever-web/actions/workflows/track.yml)

**Live:** [leverwatch.pages.dev](https://leverwatch.pages.dev/) · the same site on GitHub Pages: [leverwatch.github.io/lever-web](https://leverwatch.github.io/lever-web/)

**Links:** [engine and CLI (lever)](https://github.com/leverwatch/lever) · [contracts (lever-contracts)](https://github.com/leverwatch/lever-contracts) · [verify script](scripts/verify.mjs) · [open data](data/) · [anchor log](data/anchors.json)

## What it has done so far

Since 22 Dec 2026 (the site's first screen shows the live count):

- **22 mainnet contracts mapped** from Blend v2, Soroswap, Aquarius, DeFindex and FxDAO (12 since 22 Dec, 10 more since 26 Dec).
- **Every role account's history** from Horizon: its last transaction, how many of the last 30 days it was active, and the privileged calls it sent in the last 90 days, including calls made from inside a batch, each linked to its mainnet transaction (Alerts page, "History").
- **What the mapped contracts hold**, priced by the oracle the mapped Blend pools use (home page, "Where the money is").
- **Data versions anchored on Stellar testnet**: several times a day (GitHub has run it every 5 to 9 hours) the `track` workflow reads every mapped contract again, publishes a new version and records the SHA-256 of its `SHA256SUMS` in the Lever registry. The first is [a08b2afb…18e4](https://stellar.expert/explorer/testnet/tx/a08b2afbf4cc18fdcd756aa2df8340ac0a785a9a8961474ee0506d980eb718e4). Every anchored version is listed with its transaction in [`data/anchors.json`](data/anchors.json) on the published site, and `node scripts/verify.mjs https://leverwatch.pages.dev/` rechecks them with no keys.
- **Watcher runs**, each comparing every contract with the previous snapshot. None has found a change so far.

## Judges: start here

| Path | What you will see | Time | What you need |
| --- | --- | --- | --- |
| Home page: paste any mainnet contract address | Whether its code can be replaced, and each stored role with its key count, read live in your browser | under 1 minute | nothing |
| Home page headline, then "See the evidence" | The Soroswap aggregator v3: one key, the authority path, every admin call with its mainnet simulation | 1 minute | nothing |
| Manifests page | Four protocols' public docs checked claim by claim against the chain, and what the docs leave out | 1 minute | nothing |
| Home page, "What Lever found on mainnet" | Findings computed from the data on every run, each with its transactions: the key that upgraded the Soroswap aggregator v3 on 23 Nov; Aquarius's emergency key switching off the 3-day upgrade wait on 6 Dec while the code of all 5 mapped Aquarius contracts was replaced; the one key that can replace the contract administering FxDAO's USDx | 1 minute | nothing |
| [Check page](https://leverwatch.pages.dev/sign.html): press "A real swap", or paste your own transaction | Every contract that transaction can run, nested ones included (17 for that swap), who can change each one, and new code already scheduled; read live, nothing signed or sent | 1 minute | nothing |
| [Directory page](https://leverwatch.pages.dev/directory.html): search a project by name | For every contract in StellarExpert's public directory: whether its code can be replaced, whose signature that takes, whether there is a wait, and upgrades already scheduled with the time they unlock | 1 minute | nothing |
| Alerts page, "History" | Each code, control and fund call on a mapped contract in the last 90 days, including calls inside batches, with its mainnet transaction; the call that installed each contract's running code is marked; everything else grouped by function | 1 minute | nothing |
| Alerts page, "Checked against real upgrades" | Every code upgrade on mainnet the RPC keeps (about 7 days), each with its transaction, the addresses that authorized it, the signer Lever names, and whether they match | 1 minute | nothing |
| Alerts page, "Track record" | Every anchored data version with its testnet transaction | 30 seconds | nothing |
| `node scripts/verify.mjs https://leverwatch.pages.dev/` | The version the site shows and every anchored version checked against Lever's registry and key on testnet, ending in PASS or FAIL | 15 seconds | Node 18+ |

## Who it is for

Depositors and wallets deciding where money goes; integrators choosing which contracts to route funds through; protocols that want their powers shown in a form anyone can check.

## What is on each page

| Page | What it shows |
| --- | --- |
| `index.html` | The live quick check for any contract, the headline finding computed from the data, the track record counter, and the register: one row per contract (code, who controls it, pause, issuer freeze). |
| `contract.html?id=C...` | One contract: the authority path down to the keys behind it, signer thresholds, every admin function with its mainnet simulation (where a function names its caller, every role and an outsider are tried), asset powers, docs against chain, evidence and limits. |
| `sign.html` | Check before you sign: paste a transaction (XDR) and see every contract it can run and who can change each one. The contracts come from the transaction's own footprint, or from a simulation when it has none. |
| `directory.html` | The census: every contract in StellarExpert's public directory, searchable by project, domain or address, each linked to its full report or the live quick check. Where a timelock or multisig signs, it is followed to its wait, its signers and any role that can skip the wait. Made once a day by `.github/workflows/census.yml` with `lever census`. |
| `manifests.html` | Each powers manifest checked claim by claim, the powers it leaves out, and any declaration on the Lever registry by an address that holds a role. |
| `alerts.html` | The anchored track record, the watcher runs and any recorded changes. An example alert is shown and labelled as an example. |

Every number and sentence about a contract is rendered from the JSON that `lever publish` writes into `data/`, or, for the quick check, read live from public endpoints. Nothing about a contract is typed into the pages. `assets/read.js` decides what each page says and is tested in `scripts/read.test.mjs`.

## Check before you sign, in your own wallet or app

`assets/guard.js` is the same check as one browser module with no dependencies:

```js
import { checkTransaction } from "./guard.js"; // needs quick.js beside it

const { summary, contracts } = await checkTransaction(envelopeXdr);
// summary:   "This transaction can run 17 contracts. One can have its code replaced at once by a single key. ..."
// contracts: [{ id, called, pending, code, roles, verdict: { level: "danger" | "warn" | "fixed" | "asset" | "unknown", text } }]
```

It reads each contract live from public RPC and Horizon. It says one key can replace the code only when the caller passes `known(id)` with what Lever confirmed by simulation, as the site does; otherwise it says the signer was not confirmed. `scripts/guard.test.mjs` runs it on four real mainnet transactions.

## The live quick check

`assets/quick.js` runs in the browser against public mainnet RPC (`rpc.lightsail.network`) and Horizon. It reads the contract instance, fetches the Wasm and asks the browser (`WebAssembly.Module.imports`) whether it imports `update_current_contract_wasm` or `update_current_contract_executable_ref`; it lists addresses stored under role-like names and counts the keys each account needs at its medium threshold. It does not simulate calls or follow contracts that hold roles; the full report does both. On 22 Dec 2026 its answers matched the full reports for all 12 contracts then published, and on 26 Dec for all 22.

## The track record

`.github/workflows/track.yml` runs several times a day (its trigger is hourly; GitHub has started it every 5 to 9 hours): it builds lever, runs the watcher and `lever publish`, then calls the registry's `publish` on Stellar testnet with the SHA-256 of the new version's `SHA256SUMS`, signed by a testnet-only key held as a repository secret. The anchor is appended to `data/anchors.json`. Nothing is committed: the run history lives in the Actions cache and the built site is an artifact. `scripts/verify.mjs` rechecks it all with no keys: the version the site shows must be anchored; every file must match `SHA256SUMS`; its hash must match the anchor; and the anchor must be a successful `publish` call with subject `site` on Lever's registry, sent by Lever's key. Those two are fixed in the script and are the trust root:

- registry: `CBDZQDWPP5GIDULOOEBPPNL5DFOV6GDDFHLR27VTQWGXU4SY25KMB6YJ`
- publisher: `GAQONBEFW3XRVOGA6JTZWPRYJVLRQF2ZMLDUEONZ4QKL4NL3GZV2MUYR`

If an anchor fails, the run's new version is dropped and the site stays on the last anchored one.

## Run it

```sh
python3 -m http.server 8000                                   # then open http://localhost:8000
node scripts/check-site.mjs                                   # data and page code checks, as in CI
node --test scripts/read.test.mjs scripts/quick.test.mjs      # page wording and quick check decoding
node scripts/verify.mjs                                       # the track record, against testnet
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
