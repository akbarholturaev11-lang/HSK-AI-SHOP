import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./shop-scenario-inventory.mjs", import.meta.url));
const baseline = JSON.parse(execFileSync(process.execPath, [script], { encoding: "utf8" }));

test("lists every current OpenSpec scenario without declaring untested entries passed", () => {
  assert.equal(baseline.count, 312);
  assert.equal(baseline.counts["not-verified"], 312);
  assert.equal(new Set(baseline.scenarios.map(({ id }) => id)).size, baseline.count);
  assert.ok(baseline.scenarios.every(({ acceptance, scenarioSha256 }) =>
    acceptance.includes("**WHEN**") && acceptance.includes("**THEN**") && /^[\da-f]{64}$/.test(scenarioSha256)));
});

test("accepts pinned test evidence and rejects stale sources, absent tests and missing run IDs", () => {
  const temp = mkdtempSync(join(tmpdir(), "shop-scenario-test-"));
  const path = join(temp, "record.json");
  const sample = baseline.scenarios[0];
  const record = {
    version: 1, specSetSha256: baseline.specSetSha256, testedCommit: "c".repeat(40),
    results: { [sample.id]: {
      scenarioSha256: sample.scenarioSha256, status: "fixture-partial",
      evidence: [{ path: "scripts/shop-scenario-inventory.test.mjs", check: "fixture", scope: "fixture only", run: "local sample" }],
    } },
  };
  const run = (value) => {
    writeFileSync(path, JSON.stringify(value));
    return spawnSync(process.execPath, [script, path], { encoding: "utf8" });
  };
  try {
    assert.equal(JSON.parse(run(record).stdout).counts["fixture-partial"], 1);
    assert.equal(run({ ...record, specSetSha256: "f".repeat(64) }).status, 1);
    for (const mutate of [
      (row) => { row.scenarioSha256 = "0".repeat(64); },
      (row) => { row.evidence[0].path = "scripts/absent.mjs"; },
      (row) => { delete row.evidence[0].run; },
    ]) {
      const corrupt = JSON.parse(JSON.stringify(record));
      mutate(corrupt.results[sample.id]);
      assert.equal(run(corrupt).status, 1);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
