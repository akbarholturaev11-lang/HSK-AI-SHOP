// Enumerate OpenSpec scenarios deterministically without declaring implementation
// complete. Test evidence belongs to a specific scenario, run and commit.
// Usage: node scripts/shop-scenario-inventory.mjs [review-evidence.json] > scenarios.json
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../openspec/changes/hsk-ai-shop-discovery/specs/", import.meta.url);
const ledgers = readdirSync(root, { withFileTypes: true }).filter((file) => file.isDirectory())
  .map((file) => file.name).sort();
const scenarios = [];
for (const area of ledgers) {
  const source = new URL(area + "/spec.md", root);
  const lines = readFileSync(source, "utf8").split(/\r?\n/);
  let requirement = null, head;
  const flush = () => {
    if (!head) return;
    const notes = head.notes.join("\n").trim();
    scenarios.push({
      id: area + ":" + head.line, path: "openspec/changes/hsk-ai-shop-discovery/specs/" + area + "/spec.md",
      line: head.line, requirement: head.requirement, title: head.title,
      acceptance: notes, status: "not-verified", evidence: [],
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

const ledger = process.argv[2] ? Object.entries(JSON.parse(readFileSync(process.argv[2], "utf8"))) : [];
const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
const allowed = new Set(["fixture-e2e", "fixture-partial", "device-or-operator-gated", "not-verified"]);
for (const [id, record] of ledger) {
  const row = byId.get(id);
  if (!row || !record || !allowed.has(record.status) || !Array.isArray(record.evidence) || !record.evidence.every((entry) => typeof entry === "string" && entry.trim())
    || (record.status !== "not-verified" && !record.evidence.length)) {
    throw Error(`Invalid scenario evidence: ${id}`);
  }
  row.status = record.status;
  row.evidence = record.evidence;
}
const counts = Object.fromEntries([...allowed].map((status) => [status, scenarios.filter((scenario) => scenario.status === status).length]));
process.stdout.write(JSON.stringify({ count: scenarios.length, counts, specs: fileURLToPath(root).split("/openspec/").at(-1), scenarios }, null, 2) + "\n");
