# Internal security review of the website

This is the Lever team's own review, done on 26 Dec 2026 and extended to the guard test and the cost limit on 28 Dec 2026. It is not an audit.

## What was checked

- **Nothing to steal.** The site never asks for a wallet, a key or a signature, and it sends nothing on mainnet. One button on the home page, "Run this test now", sends transactions on Stellar testnet, signed by test accounts it makes for that run and then forgets. It has no accounts, cookies or analytics.
- **Your transaction stays with you.** A pasted transaction is read in the browser. When it is passed between pages it travels in the part of the address after `#`, which browsers do not send to servers. One exception: a transaction that was not prepared yet is sent to a public Stellar RPC to be simulated, because that is the only way to know which contracts it would call.
- **Untrusted text.** Contract names and chain data are added to the page as text, never as HTML (the `h()` helper in `assets/dom.js`; there is no `innerHTML`).
- **Bad input.** A cut or impossible transaction gives an error, not "calls no contracts" (tests in `scripts/guard.test.mjs`). The contract list matched the Stellar CLI on 90 of 90 fresh mainnet transactions on 26 Dec 2026.
- **A limit that is too low.** "The most you can lose" must never be less than what a transaction can take. On 28 Dec 2026 `scripts/check-limits.mjs` compared it with 801 real mainnet transactions, and none went over. When a signature lists no payment, or the token uses its own code, the page says so and claims no limit from the network (tests in `scripts/loss.test.mjs`).
- **Old answers.** The confirmed upgrade signer comes from Lever's last published pass, and the page shows its date. It is dropped when the contract now runs different code.
- **Poor data.** `scripts/merge-census.mjs` refuses a directory pass with more than 5% of contracts unread, or with a sudden drop against the last one. If anchoring fails, the site stays on the last recorded version.
- **The forecast job.** It may write to one branch, `forecast`, and holds one testnet key that does nothing else. The forecast program is started without the key. The Forecast page reads that branch from GitHub, adds it to the page as text only, and shows nothing if it cannot be read. Added on 30 Dec 2026.
- **The second address.** `leverwatch.pages.dev` is a small relay (`mirror/_worker.js`). It accepts only GET and HEAD, always fetches from the one published site and keeps no separate copy. `scripts/verify.mjs` gives the same result on both addresses.
- **Scheduled jobs.** Actions are pinned to commit SHAs. Only the test workflow runs on pull requests, and it uses no secrets. There are two secrets: a read-only deploy key, and a testnet-only signing key that exists in one step, which runs no code from the engine.

## Found and fixed

Four internal review rounds covered the engine and the site. On the site, the last one (26 Dec) found wording that made a wait look certain when it can be skipped, a column that said "No" where the answer was "yes, with several keys", and a failed read that could have been shown as "cannot be replaced". All three are fixed, with tests.

## Known limitations

- The live check trusts the public RPC and Horizon servers it reads from.
- Fonts come from Google Fonts. Everything else is served from this repository, including an unchanged copy of the Stellar SDK's browser build, which loads only when the guard test or the exit test is started; `scripts/check-site.mjs` compares its SHA-256 with the published file's.
- The site sets no Content Security Policy.
- The records on testnet prove when data was published, not that it is right. Stellar resets its testnet a few times a year.
- A Cloudflare tool file with an account ID was committed by mistake on 26 Dec 2026 and removed the same day. It held no password or key.
