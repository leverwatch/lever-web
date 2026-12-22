# lever-web

The public pages for [Lever](https://github.com/leverwatch/lever): a register of who can replace, pause, hand over or freeze Stellar DeFi contracts, read from the chain with the evidence attached.

It is a static site. Every number and sentence about a contract is rendered from the JSON that `lever publish` writes into `data/`; nothing about a contract is typed into the pages.

## Pages

| Page | What it shows |
| --- | --- |
| `index.html` | The register: one row per contract (code, who controls it, pause, issuer freeze), a headline finding computed from the data, and the watcher's published runs. |
| `contract.html?id=C...` | One contract: the authority path from the contract to the keys behind it, signer thresholds, every admin function with its mainnet simulation, asset powers, docs against chain, evidence and limits. |
| `manifests.html` | Each powers manifest checked claim by claim, the powers it leaves out, and any declaration on the Lever registry by an address that holds a role. |
| `alerts.html` | Watcher runs and recorded changes. An example alert is shown and labelled as an example. |

## Data in this snapshot

- 12 Stellar mainnet contracts from Blend v2, Soroswap, Aquarius and DeFindex, read live on 22 Dec 2026 (the time is in `data/<version>/index.json`).
- 5 manifest checks: four drafted by Lever from each protocol's public docs (they say so in their `author` field; none was published by the protocol), and one for Lever's demo protocol on testnet, declared on the registry by its admin.
- Two published watcher runs on 22 Dec 2026, each comparing all 12 contracts with the previous snapshot; upgrade events were read continuously from ledger 66,130,991 to 66,133,358. Lever does not claim anything about the time before or after the published runs.

## Run it

```sh
python3 -m http.server 8000     # then open http://localhost:8000
node scripts/check-site.mjs     # data and page code checks, as in CI
node --test scripts/read.test.mjs   # what each page says, against small fixture reports
```

Fonts load from Google Fonts; everything else is served from this folder.

## Refresh the data

```sh
LEVER_DIR=../lever WATCH_DIR=../watch scripts/build-data.sh
```

This runs the watcher once and `lever publish` against mainnet (read only), writes a new `data/<version>/` folder, then moves `data/latest.json` to it. Older versions stay in place, so a reader mid-load never sees a half-written one.

## Data format

`data/latest.json` points at `data/<version>/index.json`, which lists the contracts (with `ok: false` and the reason when one could not be read), the manifest checks and the watcher files. Reports are under `reports/<contract>.json`, checks under `checks/<name>.json`. The report schema is defined in the lever repository, `crates/graph/src/report.rs`.

## License

MIT
