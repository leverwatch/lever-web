# AGENTS.md

Instructions for working on this repository.

## Layout

- `index.html`, `sign.html`, `directory.html`, `contract.html`, `manifests.html`, `alerts.html`: page shells. Each sets `data-page` on `<body>`; `assets/app.js` renders the page from data.
- `assets/read.js`: every decision about what a page says (no DOM). `scripts/read.test.mjs` tests it.
- `assets/quick.js`: reads one contract live in the browser. `assets/guard.js`: lists every contract a transaction can run and who can change each one; wallets can import it. `assets/pins.js`: from that check, the code and settings the guard contract should hold. `npm/`: the three as an npm package.
- `assets/loss.js`: the most a signature lets leave an account, and the sentences that say so. `scripts/check-limits.mjs` compares it with a week of real mainnet transactions (about a minute, not in CI).
- `assets/next.js`: the same call under code that is scheduled but not live, by simulating the upgrade first.
- `assets/guard-test/`: the guard's testnet test for the home page. `run.js` and the two `.wasm` files are copies of `demo/run.mjs` and `contracts/guard/fixtures/` in lever-contracts: change them there first. `stellar-sdk.min.js` is the published browser build of @stellar/stellar-sdk 17.5.0, unchanged; it loads only when the test is started.
- `assets/prototype.css`: the base design (tokens, type, layout). `assets/lever.css`: additions on top of it.
- `data/`: output of `lever publish`. Do not edit by hand.
- `scripts/check-site.mjs`: data and page code checks. `scripts/build-data.sh`: live refresh. `scripts/verify.mjs`: rechecks every published version against testnet, no keys. `scripts/live-check.mjs`: opens every page of a running site in Chrome.
- `mirror/`: the relay behind leverwatch.pages.dev. `.github/workflows`: `census` (daily), `track` (several times a day), `live` (after each deploy), `ci`.

## Commands

```sh
node --check assets/app.js
node scripts/check-site.mjs
node --test scripts/*.test.mjs
node scripts/verify.mjs https://leverwatch.pages.dev/
python3 -m http.server 8000
```

## Rules

- Contract facts come from the data only. If the data does not hold something, the page says it is unknown or not read; it never fills in a default that looks like an answer.
- Put data into the page with `textContent` (the `h()` helper does this). No `innerHTML`; links are made only from `http` or `https` URLs.
- Quote a source only when a manifest claim carries one. Powers seen on chain that no claim mentions are listed as not claimed, never quoted.
- The watcher wording covers only the runs in `runs.json`. A run with `compared: 0` is a first snapshot, not a "no change".
- No em dashes in copy or code. Check pages at 360px and desktop width before committing.
