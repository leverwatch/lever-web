// Copies the directory files of the contracts a census could not read because the server turned it
// away, so that only those are read again.
// Usage: node scripts/census-again.mjs <directory/accounts> <out dir> <part.json>...
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { turnedAway } from "./merge-census.mjs";

const [from, to, ...files] = process.argv.slice(2);
mkdirSync(to, { recursive: true });
const again = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).contracts).filter(turnedAway);
for (const c of again) copyFileSync(join(from, `${c.contract}.json`), join(to, `${c.contract}.json`));
console.log(again.length);
