// Step 3.7: the agent job API over REST and Remote MCP, one command layer.
// Real local D1 through the Worker's own router.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Miniflare } from "miniflare";
import { CATALOG_COMMANDS, errorCodeSchema, jobViewSchema, MCP_CATALOG_TOOLS, MCP_EVIDENCE_TOOL, ROUTINE_TOOLS, MCP_JOB_TOOLS } from "@hsk-ai-shop/shared";
import { app } from "../src/index";
import { issueCredential, resolveCredential, revokeCredential } from "../src/auth/credentials";
import { POLICY, type Principal } from "../src/auth/policy";
import { createJob, expireLeases, type JobView } from "../src/jobs";
import { STATUS } from "../src/http";
import { updateFinanceSettings } from "../src/finance/capacity";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `api-test-key-${String(++n).padStart(6, "0")}`;

let tokens: Record<"agent" | "agent2" | "noJobs" | "otherScope" | "customer", string>;
let owner: Principal;
let ownerToken: string;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const issue = async (kind: Principal["kind"], ref: string, scopes: string[] = []) =>
    (await issueCredential(db, { kind, ref, ttlSeconds: 3600, scopes })).token;
  ownerToken = await issue("owner", "akbarshoh");
  const p = await resolveCredential(db, ownerToken);
  if (p === null) throw new Error("no owner");
  owner = p;
  tokens = {
    agent: await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]),
    agent2: await issue("agent", "codex-b", ["jobs.run", "catalog.prepare"]),
    noJobs: await issue("agent", "codex-c", ["catalog.prepare"]),
    otherScope: await issue("agent", "codex-d", ["jobs.run", "support.reply"]),
    customer: await issue("customer", "cust-a"),
  };
});
afterEach(async () => {
  await mf?.dispose();
});

type Who = keyof typeof tokens;
const env = () => testEnvBindings({ SHOP_DB: db });

function rest(who: Who, method: string, path: string, body?: unknown, opKey?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${tokens[who]}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (opKey !== undefined) headers["Idempotency-Key"] = opKey;
  return app.request(
    `/api/v1/agent/jobs${path}`,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env(),
  );
}

let rpcId = 0;
function rpc(who: Who, method: string, params?: unknown, raw?: string) {
  const message = raw ?? JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, ...(params === undefined ? {} : { params }) });
  return app.request(
    "/api/v1/agent/mcp",
    { method: "POST", headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" }, body: message },
    env(),
  );
}
async function tool(who: Who, name: string, args: Record<string, unknown>) {
  const res = await rpc(who, "tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: { isError: boolean; structuredContent: Record<string, unknown> } };
  return body.result;
}
const toolCode = (r: { isError: boolean; structuredContent: Record<string, unknown> }) =>
  r.isError ? (r.structuredContent.error as { code: string }).code : "ok";

async function newJob(target: string, scope = "catalog.prepare"): Promise<string> {
  const r = await createJob(db, owner, {
    key: key(),
    kind: "catalog.prepare_offer",
    targetKind: "offer",
    targetRef: target,
    businessKey: `prepare:${target}`,
    runner: "agent",
    agentScope: scope,
    priority: "intake",
  });
  if (r.outcome !== "applied") throw new Error(r.outcome);
  return r.job.id;
}
async function claimRest(who: Who = "agent"): Promise<JobView> {
  const res = await rest(who, "POST", "/claim", {}, key());
  expect(res.status).toBe(200);
  const { job } = (await res.json()) as { job: JobView };
  expect(jobViewSchema.safeParse(job).success).toBe(true);
  return job;
}
const count = async (sql: string, ...binds: string[]) =>
  (await db.prepare(sql).bind(...binds).first<{ n: number }>())?.n ?? -1;

describe("3.7 one command layer for REST and MCP", () => {
  it("claim on REST, retry the same checkpoint on MCP: one checkpoint", async () => {
    const id = await newJob("offer-1");
    const claimed = await claimRest();
    expect(claimed).toMatchObject({ id, state: "RUNNING", lease_generation: 1, lease_owner: "agent:codex-a" });

    const write = {
      generation: claimed.lease_generation,
      expected_revision: claimed.revision,
      checkpoint: { step: "weighed" },
      outputs: [{ name: "weight_grams", value: 450, basis: "verified" }],
    };
    const opKey = key();
    const first = await rest("agent", "POST", `/${id}/checkpoint`, write, opKey);
    expect(first.status).toBe(200);
    const firstJob = ((await first.json()) as { job: JobView }).job;
    expect(firstJob.checkpoint_seq).toBe(1);

    const retried = await tool("agent", "job_checkpoint", { ...write, job_id: id, operation_key: opKey });
    expect(retried.isError).toBe(false);
    expect(retried.structuredContent).toEqual({ job: firstJob });

    expect(await count("SELECT checkpoint_seq AS n FROM agent_jobs WHERE id = ?", id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM job_outputs WHERE job_id = ?", id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'job.checkpoint'")).toBe(1);
  });

  it("business-scope:113 — reclaims the same catalog checkpoint after a silent lease expiry", async () => {
    // Date-only so the mounted handlers see lease time pass without waiting or
    // changing any Workerd/D1 timers. The silent runner never sends release.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const id = await newJob("offer-catalog-lease-fixture");
      const first = await claimRest();
      const saved = await rest("agent", "POST", `/${id}/checkpoint`, {
        generation:first.lease_generation, expected_revision:first.revision,
        checkpoint:{ step:"synthetic-unpublished-source-check" },
        outputs:[{ name:"weight_grams", value:450, basis:"verified" }],
      }, key());
      expect(saved.status).toBe(200);
      const {job:withCheckpoint}=await saved.json() as {job:JobView};
      expect(withCheckpoint).toMatchObject({id,checkpoint_seq:1,lease_generation:1});
      if (!withCheckpoint.lease_until) throw new Error("fixture lease missing");

      const premature = await rest("agent2","POST","/claim",{},key());
      expect(premature.status).toBe(200);
      expect(await premature.json()).toEqual({job:null});
      vi.setSystemTime(new Date(Date.parse(withCheckpoint.lease_until)+1000));
      const stale = await rest("agent","POST",`/${id}/checkpoint`,{
        generation:first.lease_generation, expected_revision:withCheckpoint.revision,
        checkpoint:{step:"must-not-overwrite"},
      },key());
      expect([stale.status,await stale.json()]).toEqual([409,{error:{code:"lease_lost"}}]);

      // Exercise the existing bounded worker sweep, not a new scheduler/API.
      expect(await expireLeases(db,new Date())).toBe(1);
      expect(await expireLeases(db,new Date())).toBe(0);
      const ownerView = async (view: "waiting" | "finished") => {
        const reply=await app.request(`/api/v1/owner/catalog/jobs?view=${view}`,{
          headers:{Cookie:`__Host-hsk_shop_owner=${ownerToken}`},
        },env());
        expect(reply.status).toBe(200);
        return await reply.json();
      };
      const waiting=await ownerView("waiting");
      expect(waiting).toMatchObject({items:[{id,state:"QUEUED",owner_holding:false}]});
      expect(JSON.stringify(waiting)).not.toMatch(/synthetic-unpublished-source-check|weight_grams/);

      const second=await tool("agent2","job_claim",{operation_key:key()});
      expect(second.isError).toBe(false);
      const reclaimed=jobViewSchema.parse(second.structuredContent.job);
      expect(reclaimed).toMatchObject({id,state:"RUNNING",lease_generation:2,lease_owner:"agent:codex-b",checkpoint_seq:1});
      const detail=await rest("agent2","GET",`/${id}`);
      expect(detail.status).toBe(200);
      expect(await detail.json()).toMatchObject({job:{id,checkpoint:{step:"synthetic-unpublished-source-check"}},
        outputs:[{name:"weight_grams",seq:1,value:450,basis:"verified"}]});
      const late=await rest("agent","POST",`/${id}/renew`,{generation:first.lease_generation,expected_revision:reclaimed.revision},key());
      expect([late.status,await late.json()]).toEqual([409,{error:{code:"lease_lost"}}]);

      const done=await rest("agent2","POST",`/${id}/complete`,{generation:reclaimed.lease_generation,expected_revision:reclaimed.revision},key());
      expect(done.status).toBe(200);
      expect(await done.json()).toMatchObject({job:{id,state:"SUCCEEDED",lease_generation:2,checkpoint_seq:1}});
      expect(await ownerView("finished")).toMatchObject({items:[{id,state:"SUCCEEDED"}]});
      expect(await count("SELECT COUNT(*) AS n FROM agent_jobs WHERE business_key = ?","prepare:offer-catalog-lease-fixture")).toBe(1);
      expect(await count("SELECT COUNT(*) AS n FROM job_outputs WHERE job_id = ?",id)).toBe(1);
      const noFinance=await app.request("/api/v1/owner/finance/settings",{
        headers:{Cookie:`__Host-hsk_shop_owner=${tokens.agent2}`},
      },env());
      expect([noFinance.status,await noFinance.json()]).toEqual([403,{error:{code:"forbidden"}}]);
    } finally { vi.useRealTimers(); }
  });

  it("uses the owner pricing revision across REST and MCP; a changed policy requires recalculation", async () => {
    const setPolicy = (version: number) => updateFinanceSettings(db, owner, {
      key: key(), expectedVersion: version, budgetTjsMinor: 500000,
      protectedReserveTjsMinor: 100000, minMarginBps: 2000, targetMarginBps: version === 0 ? 3000 : 3200,
      note: "synthetic reviewed settings", effectiveAt: new Date().toISOString(),
    });
    expect((await setPolicy(0)).outcome).toBe("applied");
    const id = await newJob("policy-offer");
    const claimed = await claimRest();
    const res = await rest("agent", "POST", `/${id}/checkpoint`, {
      generation: claimed.lease_generation, expected_revision: claimed.revision, checkpoint: {},
      outputs: [{ name: "draft_price", value: 9000, basis: "verified", policy: { pricing: 1 } }],
    }, key());
    expect(res.status).toBe(200);
    const { job } = await res.json() as { job: JobView };
    expect((await setPolicy(1)).outcome).toBe("applied");
    const result = await tool("agent", "job_complete", {
      job_id: id, generation: claimed.lease_generation, expected_revision: job.revision, operation_key: key(),
    });
    expect(toolCode(result)).toBe("recalculation_required");
  });

  it("a claim retried on the other transport replays the same lease", async () => {
    await newJob("offer-1");
    await newJob("offer-2");
    const opKey = key();
    const res = await rest("agent", "POST", "/claim", { lease_seconds: 120 }, opKey);
    const viaRest = (await res.json()) as { job: JobView; work: unknown };
    expect(viaRest.work).toEqual({ kind: "catalog.prepare_offer", target_kind: "offer", target_ref: "offer-1", next_action: null });
    const viaMcp = await tool("agent", "job_claim", { lease_seconds: 120, operation_key: opKey });
    expect(viaMcp.structuredContent).toEqual(viaRest);
    expect(await count("SELECT COUNT(*) AS n FROM agent_jobs WHERE state = 'RUNNING'")).toBe(1);
    // A changed body under the same key is refused on both.
    expect(toolCode(await tool("agent", "job_claim", { lease_seconds: 300, operation_key: opKey }))).toBe("operation_key_reused");
  });

  it("a revoked agent is denied by both, before and after it claimed", async () => {
    const id = await newJob("offer-1");
    const claimed = await claimRest();
    const holder = (await resolveCredential(db, tokens.agent))?.credentialId ?? "";
    await revokeCredential(db, holder);
    const viaRest = await rest("agent", "POST", `/${id}/release`, { generation: 1, expected_revision: claimed.revision }, key());
    expect(viaRest.status).toBe(401);
    expect(await viaRest.json()).toEqual({ error: { code: "unauthorized" } });
    const viaMcp = await rpc("agent", "tools/call", { name: "job_release", arguments: { job_id: id, operation_key: key(), generation: 1, expected_revision: claimed.revision } });
    expect(viaMcp.status).toBe(401);
    expect(await viaMcp.json()).toEqual({ error: { code: "unauthorized" } });
    expect((await rest("agent", "GET", `/${id}`)).status).toBe(401);
    expect((await rpc("agent", "initialize")).status).toBe(401);
    expect(await count("SELECT COUNT(*) AS n FROM audit_events WHERE action = 'job.release'")).toBe(0);
  });

  it("maps the same validation failure to the same code on both", async () => {
    const id = await newJob("offer-1");
    const claimed = await claimRest();
    const base = { generation: claimed.lease_generation, expected_revision: claimed.revision, checkpoint: {} };
    const bad: Record<string, unknown>[] = [
      { ...base, role: "owner" },
      { ...base, generation: "1" },
      { ...base, outputs: [{ name: "Bad Name", value: 1, basis: "verified" }] },
      { ...base, effect: "SENT" },
      { generation: 1, expected_revision: claimed.revision },
    ];
    for (const body of bad) {
      const r = await rest("agent", "POST", `/${id}/checkpoint`, body, key());
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: { code: "invalid_request" } });
      expect(toolCode(await tool("agent", "job_checkpoint", { ...body, job_id: id, operation_key: key() }))).toBe("invalid_request");
    }
    // A missing operation key, too.
    expect((await rest("agent", "POST", `/${id}/checkpoint`, base)).status).toBe(400);
    expect(toolCode(await tool("agent", "job_checkpoint", { ...base, job_id: id }))).toBe("invalid_request");
    // Unexpected or non-string control args on MCP are rejected, not silently dropped.
    expect(toolCode(await tool("agent", "job_claim", { operation_key: key(), job: id }))).toBe("invalid_request");
    expect(toolCode(await tool("agent", "job_read", { job_id: id, operation_key: key() }))).toBe("invalid_request");
    expect(toolCode(await tool("agent", "job_read", { job_id: 123 }))).toBe("invalid_request");
    expect(toolCode(await tool("agent", "job_claim", { operation_key: 123 }))).toBe("invalid_request");
    // Empty body without Content-Length on REST /claim still works.
    const emptyClaim = await app.request(
      "/api/v1/agent/jobs/claim",
      { method: "POST", headers: { Authorization: `Bearer ${tokens.agent}`, "Idempotency-Key": key() } },
      env(),
    );
    expect(emptyClaim.status).toBe(200);
    expect(await count("SELECT checkpoint_seq AS n FROM agent_jobs WHERE id = ?", id)).toBe(0);
  });

  it("maps lease, revision and effect refusals the same way", async () => {
    const id = await newJob("offer-1");
    const claimed = await claimRest();
    const at = (gen: number, rev: number) => ({ generation: gen, expected_revision: rev });

    const stale = await rest("agent", "POST", `/${id}/renew`, at(9, claimed.revision), key());
    expect([stale.status, await stale.json()]).toEqual([409, { error: { code: "lease_lost" } }]);
    expect(toolCode(await tool("agent", "job_renew", { ...at(9, claimed.revision), job_id: id, operation_key: key() }))).toBe("lease_lost");

    const wrongRev = await rest("agent", "POST", `/${id}/renew`, at(1, claimed.revision + 5), key());
    expect([wrongRev.status, await wrongRev.json()]).toEqual([409, { error: { code: "revision_conflict" } }]);
    expect(toolCode(await tool("agent", "job_renew", { ...at(1, claimed.revision + 5), job_id: id, operation_key: key() }))).toBe(
      "revision_conflict",
    );

    const pending = await tool("agent", "job_checkpoint", {
      ...at(1, claimed.revision),
      checkpoint: { step: "paying supplier" },
      effect: "PENDING",
      job_id: id,
      operation_key: key(),
    });
    const after = (pending.structuredContent.job as JobView).revision;
    const done = await rest("agent", "POST", `/${id}/complete`, at(1, after), key());
    expect([done.status, await done.json()]).toEqual([409, { error: { code: "state_conflict" } }]);
    expect(toolCode(await tool("agent", "job_complete", { ...at(1, after), job_id: id, operation_key: key() }))).toBe("state_conflict");

    // Another agent with the same scope sees the job but does not hold it.
    expect(toolCode(await tool("agent2", "job_release", { ...at(1, after), job_id: id, operation_key: key() }))).toBe("lease_lost");
  });
});

describe("3.7 scope", () => {
  it("needs the jobs.run scope on both", async () => {
    await newJob("offer-1");
    const r = await rest("noJobs", "POST", "/claim", {}, key());
    expect([r.status, await r.json()]).toEqual([403, { error: { code: "forbidden" } }]);
    expect(toolCode(await tool("noJobs", "job_claim", { operation_key: key() }))).toBe("forbidden");
  });

  it("hides a job outside the agent's task scope", async () => {
    const id = await newJob("offer-1");
    const r = await rest("otherScope", "POST", "/claim", {}, key());
    expect(await r.json()).toEqual({ job: null });
    expect((await rest("otherScope", "GET", `/${id}`)).status).toBe(404);
    expect(toolCode(await tool("otherScope", "job_read", { job_id: id }))).toBe("not_found");
    expect((await rest("agent", "GET", "/job_doesnotexist0000000000")).status).toBe(404);
  });

  it("reads the job, checkpoint and outputs the same on both", async () => {
    const id = await newJob("offer-1");
    const claimed = await claimRest();
    await rest(
      "agent",
      "POST",
      `/${id}/checkpoint`,
      { generation: 1, expected_revision: claimed.revision, checkpoint: { step: 2 }, next_action: "price", outputs: [{ name: "weight_grams", value: 450, basis: "verified" }] },
      key(),
    );
    const viaRest = await (await rest("agent", "GET", `/${id}`)).json();
    const viaMcp = await tool("agent", "job_read", { job_id: id });
    expect(viaMcp.structuredContent).toEqual(viaRest);
    expect(viaRest).toMatchObject({ job: { id, checkpoint: { step: 2 }, next_action: "price" }, recalculate: [] });
    // Reads take no body fields.
    expect(toolCode(await tool("agent", "job_read", { job_id: id, extra: 1 }))).toBe("invalid_request");
  });

  it("keeps other credential kinds off both", async () => {
    const r = await app.request("/api/v1/agent/mcp", { method: "POST", headers: { Authorization: `Bearer ${tokens.customer}` } }, env());
    expect(r.status).toBe(403);
    expect((await app.request("/api/v1/agent/jobs/claim", { method: "POST" }, env())).status).toBe(401);
  });
});

describe("3.7 MCP protocol", () => {
  it("initializes, lists job tools and the scoped local draft tool, and acknowledges notifications", async () => {
    const init = (await (await rpc("agent", "initialize", { protocolVersion: "2025-06-18", capabilities: {} })).json()) as {
      result: { protocolVersion: string; capabilities: unknown };
    };
    expect(init.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: false } } });
    const note = await rpc("agent", "", undefined, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(note.status).toBe(202);
    const list = (await (await rpc("agent", "tools/list")).json()) as {
      result: { tools: { name: string; inputSchema: { type: string; additionalProperties: boolean; required?: string[] } }[] };
    };
    // This client has no routine-work right, so product_save and the order tools are not offered to it.
    expect(list.result.tools.map((t) => t.name).sort()).toEqual([...Object.keys(MCP_JOB_TOOLS), ...Object.keys(MCP_CATALOG_TOOLS).filter((name) => !ROUTINE_TOOLS.has(name)), MCP_EVIDENCE_TOOL].sort());
    for (const t of list.result.tools) {
      expect(t.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      // Every write names its operation key.
      const write = t.name in MCP_JOB_TOOLS ? !["job_read", "job_list"].includes(t.name)
        : Object.entries(MCP_CATALOG_TOOLS).some(([name, { command }]) => name === t.name && CATALOG_COMMANDS[command].write);
      expect((t.inputSchema.required ?? []).includes("operation_key"), t.name).toBe(write);
    }
  });

  it("answers protocol mistakes with JSON-RPC errors", async () => {
    const parse = (await (await rpc("agent", "", undefined, "{not json")).json()) as { error: { code: number } };
    expect(parse.error.code).toBe(-32700);
    const batch = (await (await rpc("agent", "", undefined, "[]")).json()) as { error: { code: number } };
    expect(batch.error.code).toBe(-32600);
    const unknown = (await (await rpc("agent", "resources/list")).json()) as { error: { code: number } };
    expect(unknown.error.code).toBe(-32601);
    const noTool = (await (await rpc("agent", "tools/call", { name: "order_pay", arguments: {} })).json()) as { error: { code: number } };
    expect(noTool.error.code).toBe(-32602);
    const get = await app.request("/api/v1/agent/mcp", { headers: { Authorization: `Bearer ${tokens.agent}` } }, env());
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST");
  });
});

describe("3.7 contract", () => {
  const openapi = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../shared/openapi.yaml"), "utf8");

  it("documents every job route and the new error codes", () => {
    for (const path of ["", "/claim", "/{id}", "/{id}/renew", "/{id}/checkpoint", "/{id}/release", "/{id}/block", "/{id}/unblock", "/{id}/retry", "/{id}/fail", "/{id}/complete"]) {
      expect(openapi).toContain(`/api/v1/agent/jobs${path}:`);
    }
    expect(openapi).toContain("/api/v1/agent/mcp:");
    const enumBlock = openapi.slice(openapi.indexOf("ErrorEnvelope:"), openapi.indexOf("request_id:", openapi.indexOf("ErrorEnvelope:")));
    for (const code of errorCodeSchema.options) expect(enumBlock).toContain(`- ${code}`);
    for (const code of ["lease_lost", "state_conflict", "recalculation_required"] as const) expect(STATUS[code]).toBe(409);
  });

  it("keeps job actions agent-only and inside jobs.run", () => {
    for (const [action, rule] of Object.entries(POLICY)) {
      if (!action.startsWith("job.")) continue;
      expect(rule.actors, action).toEqual(["agent"]);
      expect((rule as { agentScope?: string }).agentScope, action).toBe("jobs.run");
    }
  });
});
