// Enumerate OpenSpec scenarios deterministically without declaring implementation
// complete. Test evidence belongs to a specific scenario, run and commit.
// Usage: node scripts/shop-scenario-inventory.mjs [review-evidence.json] > scenarios.json
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const sha256 = (input) => createHash("sha256").update(input).digest("hex");
const root = new URL("../openspec/changes/hsk-ai-shop-discovery/specs/", import.meta.url);
const ledgers = readdirSync(root, { withFileTypes: true }).filter((file) => file.isDirectory())
  .map((file) => file.name).sort();
const scenarios = [];
const specSources = [];
for (const area of ledgers) {
  const source = new URL(area + "/spec.md", root);
  const bytes = readFileSync(source);
  specSources.push([area, sha256(bytes)]);
  const lines = bytes.toString("utf8").split(/\r?\n/);
  let requirement = null, head;
  const flush = () => {
    if (!head) return;
    const notes = head.notes.join("\n").trim();
    scenarios.push({
      id: area + ":" + head.line, path: "openspec/changes/hsk-ai-shop-discovery/specs/" + area + "/spec.md",
      line: head.line, requirement: head.requirement, title: head.title,
      acceptance: notes, scenarioSha256: sha256(JSON.stringify([area, head.requirement, head.title, notes])),
      status: "not-verified", evidence: [],
    });
    head = undefined;
  };
  for (const [i, line] of lines.entries()) {
    if (/^#{1,4} /.test(line)) flush();
    if (line.startsWith("### Requirement: ")) requirement = line.slice(17);
    if (line.startsWith("#### Scenario: ")) {
      if (!requirement) throw Error(`No requirement at ${area}:${i + 1}`);
      head = { title: line.slice(15), line: i + 1, requirement, notes: [] };
    } else if (head) head.notes.push(line);
  }
  flush();
}

// Line numbers are human-readable references, not the evidence identity.
// Require exact spec contents, exact candidate and actionable test citations.
const specSetSha256 = sha256(JSON.stringify(specSources));
const string = (value) => typeof value === "string" && value.trim().length > 0;
const allowed = new Set(["fixture-e2e", "fixture-partial", "device-or-operator-gated", "not-verified"]);
const ledger = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : null;
const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
if (ledger && (ledger.version !== 1 || ledger.specSetSha256 !== specSetSha256 || !/^[0-9a-f]{40}$/.test(ledger.testedCommit)
  || !ledger.results || typeof ledger.results !== "object" || Array.isArray(ledger.results))) {
  throw Error("Scenario evidence must pin the exact OpenSpec source set and tested commit");
}
for (const [id, record] of Object.entries(ledger?.results ?? {})) {
  const row = byId.get(id);
  const isGate = record?.status === "device-or-operator-gated";
  const badEvidence = (entry) => (!entry || !string(entry.path)
    || !/^(?:[\w.-]+\/)*[\w.-]+$/.test(entry.path) || entry.path.split("/").includes("..")
    || !existsSync(new URL("../" + entry.path, import.meta.url))
    || !string(entry.check) || !string(entry.scope)
    || (isGate ? entry.run !== null : !string(entry.run)));
  if (!row || !record || record.scenarioSha256 !== row.scenarioSha256
    || !allowed.has(record.status) || !Array.isArray(record.evidence) || record.evidence.some(badEvidence)
    || (record.status !== "not-verified" && !record.evidence.length)) {
    throw Error(`Invalid or stale scenario evidence: ${id}`);
  }
  row.status = record.status;
  row.evidence = record.evidence;
}
const counts = Object.fromEntries([...allowed].map((status) => [status, scenarios.filter((scenario) => scenario.status === status).length]));
process.stdout.write(JSON.stringify({
  count: scenarios.length, counts, specs: fileURLToPath(root).split("/openspec/").at(-1), specSetSha256,
  testedCommit: ledger?.testedCommit ?? null, scenarios,
}, null, 2) + "\n");
