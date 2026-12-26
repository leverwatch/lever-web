import { test } from "node:test";
import assert from "node:assert/strict";
import { merge, problems } from "./merge-census.mjs";

const c = (contract, error = null) => ({ contract, error, replaceable: false, upgrade: [] });

test("parts are joined once per contract, dated by the earliest part", () => {
  const m = merge([{ generated: "2026-12-26T05:00:00Z", source: "s", contracts: [c("CB")] }, { generated: "2026-12-26T04:00:00Z", source: "s", contracts: [c("CA"), c("CB")] }]);
  assert.deepEqual(m.contracts.map((x) => x.contract), ["CA", "CB"]);
  assert.equal(m.generated, "2026-12-26T04:00:00Z");
});

test("a census full of rate limits, or nearly empty, is refused", () => {
  const many = (bad) => ({ contracts: Array.from({ length: 200 }, (_, i) => c(`C${i}`, i < bad ? "simulating upgrade: http 429 from x" : null)) });
  assert.deepEqual(problems(many(5)), []);
  assert.equal(problems(many(20)).length, 1);
  assert.equal(problems({ contracts: [c("CA")] }).length, 1);
});

test("unread contracts and sudden drops are refused, whatever the error says", () => {
  const list = (n, over = () => ({})) => ({ contracts: Array.from({ length: n }, (_, i) => ({ ...c(`C${i}`), replaceable: true, wait_seconds: 60, upgrade: [{ needs: [] }], ...over(i) })) });
  assert.deepEqual(problems(list(470), list(470)), []);
  assert.match(problems(list(470, () => ({ replaceable: null, error: "http 503" })))[0], /470 of 470 contracts were not read/);
  assert.match(problems(list(470, (i) => (i % 2 ? { replaceable: null, error: "timeout" } : {})))[0], /235 of 470/);
  assert.match(problems(list(120), list(470))[0], /contracts fell from 470 to 120/);
  assert.deepEqual(problems(list(470, () => ({ wait_seconds: null })), list(470)), ["contracts with a wait fell from 470 to 0"]);
});
