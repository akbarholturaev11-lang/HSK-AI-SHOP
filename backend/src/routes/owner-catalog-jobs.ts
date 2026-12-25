import { Hono } from "hono";
import {
  CATALOG_JOB_TARGETS, catalogJobsViewSchema, OPERATION_KEY_HEADER, operationKeySchema, ownerJobControlSchema,
  type OwnerCatalogJobs, type OwnerJobControl,
} from "@hsk-ai-shop/shared";
import { currentPolicyRevisions, jobDenialCode } from "../adapters/jobs-commands";
import { authorize, type Principal } from "../auth/policy";
import { fail, jsonBody, type AppEnv } from "../http";
import { INTAKE_JOB_KIND } from "../intake";
import { cancelJob, completeJob, handBack, loadJob, saveCheckpoint, takeOver, unblockJob, type JobResult, type JobRow } from "../jobs";

export const ownerCatalogJobs = new Hono<AppEnv>();
const PAGE = 20;
const FROM_WHERE = {
  waiting: "state IN ('QUEUED', 'RUNNING', 'RETRY_WAIT') AND external_effect_state <> 'UNKNOWN'",
  attention: "state IN ('BLOCKED', 'FAILED') OR external_effect_state = 'UNKNOWN'",
  finished: "state IN ('SUCCEEDED', 'CANCELLED') AND external_effect_state <> 'UNKNOWN'",
} as const;
type Row = Omit<OwnerCatalogJobs["items"][number], "owner_holding"> & { owner_holding: number };

ownerCatalogJobs.get("/catalog/jobs", async (c) => {
  const principal = c.get("principal");
  if (principal?.kind !== "owner") return fail(c, "forbidden");
  const decision = authorize(principal, { action: "product.read", resource: { type: "product" } });
  if (!decision.allow) return fail(c, decision.code);
  const view = catalogJobsViewSchema.safeParse(c.req.query("view") ?? "waiting");
  const rawOffset = c.req.query("offset") ?? "0";
  const offset = Number(rawOffset);
  if (!view.success || !/^\d{1,5}$/.test(rawOffset) || offset % PAGE !== 0 || offset > 20_000) {
    return fail(c, "invalid_request");
  }
  // Only SQL constants and fixed placeholder count are interpolated. No job
  // raw checkpoint, evidence ID, actor identity, execution token or private
  // commerce state is returned from this owner catalog list.
  const order = view.data === "finished" ? "updated_at DESC, id" : "priority, created_at, id";
  const rows = await c.env.SHOP_DB.prepare(
    `WITH page AS (
       SELECT id, kind, target_kind, target_ref, state, external_effect_state,
              CASE WHEN lease_owner_kind = 'owner' THEN 1 ELSE 0 END AS owner_holding, blocker_code, revision,
              priority, created_at, updated_at
       FROM agent_jobs
       WHERE target_kind IN (${CATALOG_JOB_TARGETS.map(() => "?").join(", ")})
         AND (${FROM_WHERE[view.data]})
       ORDER BY ${order}
       LIMIT ? OFFSET ?
     )
     SELECT j.id, j.kind, j.target_kind, j.target_ref, j.state, j.external_effect_state, j.owner_holding, j.blocker_code, j.revision,
            j.updated_at, p.title_tj, p.title_ru
     FROM page j
     LEFT JOIN offers o ON j.target_kind = 'offer' AND o.id = j.target_ref
     LEFT JOIN supplier_sources ss ON j.target_kind = 'source' AND ss.id = j.target_ref
     LEFT JOIN skus s ON s.id = CASE WHEN j.target_kind = 'sku' THEN j.target_ref ELSE COALESCE(o.sku_id, ss.sku_id) END
     LEFT JOIN products p ON p.id = CASE WHEN j.target_kind = 'product' THEN j.target_ref ELSE s.product_id END
     ORDER BY ${order.split(", ").map((key) => `j.${key}`).join(", ")}`,
  ).bind(...CATALOG_JOB_TARGETS, PAGE + 1, offset).all<Row>();
  const page: OwnerCatalogJobs = {
    items: rows.results.slice(0, PAGE).map((row) => ({ ...row, owner_holding: row.owner_holding === 1 })),
    next_offset: rows.results.length > PAGE && offset < 20_000 ? offset + PAGE : null,
  };
  return c.json(page, 200, { "Cache-Control": "no-store" });
});

// S06.07a: at any point of an unfinished agent job the owner may take it over
// without AI, return it with its saved work, or stop it. Taking over raises
// the lease generation, so a late write of the previous runner is refused.
async function control(db: D1Database, principal: Principal, row: JobRow, input: OwnerJobControl, key: string): Promise<JobResult> {
  const target = { key, jobId: row.id, expectedRevision: input.expected_revision };
  const holder = { ...target, generation: row.lease_generation };
  switch (input.action) {
    case "take_over": return takeOver(db, principal, target);
    case "unblock": return unblockJob(db, principal, target);
    case "cancel": return cancelJob(db, principal, target);
    case "hand_back": return handBack(db, principal, holder);
    case "complete": return completeJob(db, principal, { ...holder, policy: await currentPolicyRevisions(db) });
    case "settle": return saveCheckpoint(db, principal, { ...holder, checkpoint: JSON.parse(row.checkpoint) as Record<string, unknown>, effect: input.effect });
  }
}

ownerCatalogJobs.post("/catalog/jobs/:id", async (c) => {
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = ownerJobControlSchema.safeParse(await jsonBody(c, 1024));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const principal = c.get("principal");
  const decision = authorize(principal, {
    action: "owner_job.control", resource: { type: "job" }, operationKey: key.data, expectedRevision: body.data.expected_revision,
    fields: Object.keys(body.data).filter((k) => k !== "expected_revision"),
  });
  if (!decision.allow) return fail(c, decision.code);
  const row = await loadJob(c.env.SHOP_DB, c.req.param("id"));
  if (row === null || row.runner !== "agent") return fail(c, "not_found");
  // An intake ends only when the server has made its SKU and offer.
  if (row.kind === INTAKE_JOB_KIND && body.data.action === "complete") return fail(c, "state_conflict");
  const r = await control(c.env.SHOP_DB, principal, row, body.data, key.data);
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ job: r.job }, 200, { "Cache-Control": "no-store" });
  return fail(c, r.outcome === "none_available" ? "state_conflict" : jobDenialCode(r.outcome));
});
