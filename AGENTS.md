# AGENTS.md

Instructions for working on this repository.

## Layout

- `index.html`, `sign.html`, `wallet.html`, `signer.html`, `directory.html`, `contract.html`, `manifests.html`, `alerts.html`, `forecast.html`, `early.html`: page shells. Each sets `data-page` on `<body>`; `assets/app.js` loads the data (`assets/data.js`) and calls that page's file.
- One file per page: `assets/home-page.js`, `sign-page.js`, `contract-page.js`, `directory-page.js`, `manifests-page.js`, `alerts-page.js`, `forecast-page.js`, `early-page.js`, and `people.js` for the wallet and signer pages. The home page is built from `findings.js`, `lookup.js` (the search box) and `testnet-tests.js` (the guard and exit sections).
- `assets/read.js`: every decision about what a page says (no DOM). `scripts/read.test.mjs` tests it.
- `assets/quick.js`: reads one contract live in the browser. `assets/guard.js`: lists every contract a transaction can run and who can change each one; wallets can import it. `assets/pins.js`: from that check, the code and settings the guard contract should hold. `npm/`: these three, `loss.js` and `next.js` as an npm package.
- `assets/loss.js`: the most a signature lets leave an account, and the sentences that say so. `scripts/check-limits.mjs` compares it with a week of real mainnet transactions (about a minute, not in CI).
- `assets/next.js`: the same call under code that is scheduled but not live, by simulating the upgrade first.
- `assets/wallet.js`: every contract an account's latest 200 transactions ran, read live, and what changed since the last visit (kept in this browser only) or since a published reading. `assets/reach.js`: everything one signer has power over. `assets/dom.js` holds the DOM helpers.
- `assets/guard-test/`: the guard's testnet test for the home page. `run.js` and the two `.wasm` files are copies of `demo/run.mjs` and `contracts/guard/fixtures/` in lever-contracts: change them there first. `stellar-sdk.min.js` is the published browser build of @stellar/stellar-sdk 17.5.0, unchanged; it loads only when the test is started.
- `assets/exit-test/`: the exit's testnet test, in the same way: copies of `demo/exit-run.mjs` and `contracts/exit/fixtures/` in lever-contracts. It uses the SDK file in `assets/guard-test/`.
- `assets/prototype.css`: the base design (tokens, type, layout). `assets/lever.css`: additions on top of it.
- `data/`: output of `lever publish`. Do not edit by hand.
- `scripts/check-site.mjs`: data and page code checks. `scripts/build-data.sh`: live refresh. `scripts/verify.mjs`: rechecks every published version against testnet, no keys. `scripts/live-check.mjs`: opens every page of a running site in Chrome; `ci` runs it on each push, `live` after each deploy.
- `mirror/`: the relay behind leverwatch.pages.dev. `.github/workflows`: `census` (daily), `track` (several times a day), `forecast` (writes only to the `forecast` branch), `live` (after each deploy), `ci`.

## Commands

```sh
npm ci                # the linter only; the site itself has no dependencies
npm run check         # linter, data checks and tests
npm run serve         # the site on http://localhost:8000/
npm run pages         # every page of it in Chrome (CI fetches one older data version for the wallet page first)
node scripts/verify.mjs https://leverwatch.pages.dev/
```

## Rules

- Contract facts come from the data only. If the data does not hold something, the page says it is unknown or not read; it never fills in a default that looks like an answer.
- Put data into the page with `textContent` (the `h()` helper does this). No `innerHTML`; links are made only from `http` or `https` URLs.
- Quote a source only when a manifest claim carries one. Powers seen on chain that no claim mentions are listed as not claimed, never quoted.
- The watcher wording covers only the runs in `runs.json`. A run with `compared: 0` is a first snapshot, not a "no change".
- No em dashes in copy or code. Check pages at 360px and desktop width before committing.
