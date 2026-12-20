import { Hono } from "hono";
import { CATALOG_JOB_TARGETS, catalogJobsViewSchema, type OwnerCatalogJobs } from "@hsk-ai-shop/shared";
import { authorize } from "../auth/policy";
import { fail, type AppEnv } from "../http";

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
              CASE WHEN lease_owner_kind = 'owner' THEN 1 ELSE 0 END AS owner_holding,
              priority, created_at, updated_at
       FROM agent_jobs
       WHERE target_kind IN (${CATALOG_JOB_TARGETS.map(() => "?").join(", ")})
         AND (${FROM_WHERE[view.data]})
       ORDER BY ${order}
       LIMIT ? OFFSET ?
     )
     SELECT j.id, j.kind, j.target_kind, j.target_ref, j.state, j.external_effect_state, j.owner_holding,
            j.updated_at, p.title_tj, p.title_ru
     FROM page j
     LEFT JOIN offers o ON j.target_kind = 'offer' AND o.id = j.target_ref
     LEFT JOIN skus s ON (j.target_kind = 'sku' AND s.id = j.target_ref) OR s.id = o.sku_id
     LEFT JOIN products p ON p.id = CASE WHEN j.target_kind = 'product' THEN j.target_ref ELSE s.product_id END
     ORDER BY ${order.split(", ").map((key) => `j.${key}`).join(", ")}`,
  ).bind(...CATALOG_JOB_TARGETS, PAGE + 1, offset).all<Row>();
  const page: OwnerCatalogJobs = {
    items: rows.results.slice(0, PAGE).map((row) => ({ ...row, owner_holding: row.owner_holding === 1 })),
    next_offset: rows.results.length > PAGE && offset < 20_000 ? offset + PAGE : null,
  };
  return c.json(page, 200, { "Cache-Control": "no-store" });
});
