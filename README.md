# What the waiting Aquarius code will pay

The data behind [Lever's forecast](https://leverwatch.pages.dev/forecast.html), written by the [`forecast` job](https://github.com/leverwatch/lever-web/blob/main/.github/workflows/forecast.yml).

- `forecasts/`: every forecast, as it was recorded.
- `anchors.json`: the SHA-256 of each one and the Stellar testnet transaction that recorded it.
- `latest.json`: the last recorded forecast.
- `results.json`: once new code goes live, its real answers beside the last forecast made before it.
- `upgrades.json`: the mainnet transactions that put the new code in place.

To check all of it, with no account and no key:

```
git clone https://github.com/leverwatch/lever-web && cd lever-web
node scripts/forecast.mjs
```
