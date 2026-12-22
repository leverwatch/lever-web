# AGENTS.md

Instructions for working on this repository.

## Layout

- `index.html`, `contract.html`, `manifests.html`, `alerts.html`: page shells. Each sets `data-page` on `<body>`; `assets/app.js` renders the page from data.
- `assets/read.js`: every decision about what a page says (no DOM). `scripts/read.test.mjs` tests it.
- `assets/prototype.css`: the base design (tokens, type, layout). `assets/lever.css`: additions on top of it.
- `data/`: output of `lever publish`. Do not edit by hand.
- `scripts/check-site.mjs`: data and page code checks. `scripts/build-data.sh`: live refresh.

## Commands

```sh
node --check assets/app.js
node scripts/check-site.mjs
node --test scripts/read.test.mjs
python3 -m http.server 8000
```

## Rules

- Contract facts come from the data only. If the data does not hold something, the page says it is unknown or not read; it never fills in a default that looks like an answer.
- Put data into the page with `textContent` (the `h()` helper does this). No `innerHTML`; links are made only from `http` or `https` URLs.
- Quote a source only when a manifest claim carries one. Powers seen on chain that no claim mentions are listed as not claimed, never quoted.
- The watcher wording covers only the runs in `runs.json`. A run with `compared: 0` is a first snapshot, not a "no change".
- No em dashes in copy or code. Check pages at 360px and desktop width before committing.
