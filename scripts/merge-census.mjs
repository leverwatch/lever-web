// Joins the parts of a census into one file and refuses a poor one: a contract that could not
// be read, or an upgrade whose signer hit a rate limit, must stay rare.
// PREVIOUS_CENSUS, when it names a file, is the last accepted one: a sudden drop against it is refused,
// unless ACCEPT_DROP=true says someone looked and the drop is real. The other rules always hold.
// Usage: node scripts/merge-census.mjs <out.json> <part.json>...
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const RATE_LIMIT = /http 429|preflight queue|network error/;
const NOT_READ = (c) => (c.upgrade || []).some((u) => u.needs.some((n) => n.keys === "not read"));

/** The server turned the scan away here, so another try may answer. */
export const turnedAway = (c) => RATE_LIMIT.test(c.error || "") || NOT_READ(c);

/** A contract in more than one part keeps its last reading. */
export function merge(parts) {
  const seen = new Map();
  for (const p of parts) for (const c of p.contracts) seen.set(c.contract, c);
  const contracts = [...seen.values()].sort((a, b) => (a.contract < b.contract ? -1 : 1));
  const generated = parts.map((p) => p.generated).sort()[0];
  return { ...parts[0], generated, contracts };
}

const COUNTS = {
  contracts: () => true,
  "replaceable contracts": (c) => c.replaceable === true,
  "contracts with a named signer": (c) => c.replaceable === true && (c.upgrade || []).length > 0,
  "contracts with a wait": (c) => Boolean(c.wait_seconds),
};

export function problems(census, previous = null) {
  const n = census.contracts.length;
  const limited = census.contracts.filter(turnedAway).length;
  const out = [];
  if (n < 100) out.push(`only ${n} contracts`);
  if (limited > n * 0.05) out.push(`${limited} of ${n} contracts hit a rate limit`);
  const unread = census.contracts.filter((c) => c.replaceable == null).length;
  if (unread > n * 0.05) out.push(`${unread} of ${n} contracts were not read`);
  for (const [what, f] of Object.entries(previous ? COUNTS : {})) {
    const [now, before] = [census, previous].map((x) => x.contracts.filter(f).length);
    if (now < before * 0.9) out.push(`${what} fell from ${before} to ${now}`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, ...files] = process.argv.slice(2);
  const census = merge(files.map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const prev = process.env.PREVIOUS_CENSUS;
  const compare = prev && process.env.ACCEPT_DROP !== "true" && existsSync(prev);
  const bad = problems(census, compare ? JSON.parse(readFileSync(prev, "utf8")) : null);
  if (bad.length) {
    console.error(bad.map((b) => `FAIL ${b}`).join("\n"));
    process.exit(1);
  }
  writeFileSync(out, JSON.stringify(census));
  const r = census.contracts.filter((c) => c.replaceable).length;
  const named = census.contracts.filter((c) => c.replaceable && c.upgrade.length).length;
  console.log(`${census.contracts.length} contracts, ${r} replaceable, signer named for ${named}, ${census.contracts.filter((c) => c.one_key).length} by one key at once`);
}
