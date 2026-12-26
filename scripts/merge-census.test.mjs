import { test } from "node:test";
import assert from "node:assert/strict";
import { merge, problems } from "./merge-census.mjs";

const c = (contract, error = null) => ({ contract, error, upgrade: [] });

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
