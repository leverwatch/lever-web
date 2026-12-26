// Joins the parts of a census into one file and refuses a poor one: a contract that could not
// be read, or an upgrade whose signer hit a rate limit, must stay rare.
// Usage: node scripts/merge-census.mjs <out.json> <part.json>...
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const RATE_LIMIT = /http 429|preflight queue|network error/;
const NOT_READ = (c) => (c.upgrade || []).some((u) => u.needs.some((n) => n.keys === "not read"));

export function merge(parts) {
  const seen = new Map();
  for (const p of parts) for (const c of p.contracts) seen.set(c.contract, c);
  const contracts = [...seen.values()].sort((a, b) => (a.contract < b.contract ? -1 : 1));
  const generated = parts.map((p) => p.generated).sort()[0];
  return { ...parts[0], generated, contracts };
}

export function problems(census) {
  const n = census.contracts.length;
  const limited = census.contracts.filter((c) => RATE_LIMIT.test(c.error || "") || NOT_READ(c)).length;
  const out = [];
  if (n < 100) out.push(`only ${n} contracts`);
  if (limited > n * 0.05) out.push(`${limited} of ${n} contracts hit a rate limit`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, ...files] = process.argv.slice(2);
  const census = merge(files.map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const bad = problems(census);
  if (bad.length) {
    console.error(bad.map((b) => `FAIL ${b}`).join("\n"));
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(census));
  const r = census.contracts.filter((c) => c.replaceable).length;
  const named = census.contracts.filter((c) => c.replaceable && c.upgrade.length).length;
  console.log(`${census.contracts.length} contracts, ${r} replaceable, signer named for ${named}, ${census.contracts.filter((c) => c.one_key).length} by one key at once`);
}
