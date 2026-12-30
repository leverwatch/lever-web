# Upgrades called before they happen

Written by `scripts/early-watch.mjs`, which runs in GitHub Actions.

- `calls/`: for each new code uploaded on mainnet that Lever could match, the contracts it is for. The SHA-256 of each file is recorded on Stellar testnet.
- `calls.json`: every call with its testnet transaction and the time testnet recorded it.
- `uploads.json`: every upload seen, matched or not.
- `switches.json`: every contract on mainnet that changed its code since the watch started.
- `state.json`: how far mainnet was read, and any time it was not.
- `missed.json`, if there is one: uploads that could not be read or recorded.
