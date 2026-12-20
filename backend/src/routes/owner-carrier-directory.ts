// A04.1: redacted directory plus the owner-only inactive service draft.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER, operationKeySchema, type CarrierDirectoryPage } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { createCarrierService, createLocality, updateCarrierService } from "../carriers";
import { createReviewedCoverage, currentCoverageReview } from "../carriers/route-review";
import { fail, jsonBody, type AppEnv } from "../http";

export const ownerCarrierDirectory = new Hono<AppEnv>();
const PAGE_SIZE = 20;
const MAX_COVERAGE = 40;
type Entry = CarrierDirectoryPage["items"][number];
type Coverage = Entry["coverage"][number];
type Row = Omit<Entry, "has_evidence" | "supports_last_mile" | "coverage" | "coverage_has_more" | "edit_revision"> & {
  has_evidence: number;
  supports_last_mile: number;
  coverage: string;
  revision: number;
};
type CoverageRow = Omit<Coverage, "supports_last_mile" | "active"> & {
  supports_last_mile: number;
  active: number;
};

ownerCarrierDirectory.get("/carrier-directory", async (c) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  const raw = c.req.query("offset") ?? "0";
  if (!/^\d{1,5}$/.test(raw)) return fail(c, "invalid_request");
  const offset = Number(raw);
  if (offset % PAGE_SIZE !== 0 || offset > 20_000) return fail(c, "invalid_request");
  const archive = c.req.query("archive") ?? "0";
  if (archive !== "0" && archive !== "1") return fail(c, "invalid_request");
  const result = await c.env.SHOP_DB.prepare(
    `WITH page AS (
       SELECT id, revision, provider_name, provider_code, service_mode, status, priority, billing_basis,
              tariff_rate_minor, tariff_currency, min_charge_minor, eta_min_days, eta_max_days,
              pickup_warehouse_address, supports_last_mile, free_storage_days, paid_storage_days,
              evidence_ref IS NOT NULL AS has_evidence, version
       FROM carrier_services
       WHERE (? = 1 AND status = 'archived') OR (? = 0 AND status <> 'archived')
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
                priority, provider_name COLLATE NOCASE, id
       LIMIT ? OFFSET ?
     )
     SELECT p.*, (
       SELECT json_group_array(json_object(
         'locality_id', sub.locality_id, 'edit_revision', sub.edit_revision,
         'name_tj', sub.name_tj, 'name_ru', sub.name_ru,
         'pickup_point_name', sub.pickup_point_name, 'pickup_point_address', sub.pickup_point_address,
         'supports_last_mile', sub.supports_last_mile, 'active', sub.active
       ))
       FROM (
         SELECT l.id AS locality_id, l.name_tj, l.name_ru, v.revision AS edit_revision, v.pickup_point_name, v.pickup_point_address,
                v.supports_last_mile, (p.status = 'active' AND v.active = 1 AND l.active = 1 AND ${currentCoverageReview("v","p")}) AS active
         FROM carrier_locality_coverage v JOIN localities l ON l.id = v.locality_id
         WHERE v.carrier_service_id = p.id
         ORDER BY active DESC, l.name_tj COLLATE NOCASE, l.id
         LIMIT ?
       ) sub
     ) AS coverage
     FROM page p
     ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
              priority, provider_name COLLATE NOCASE, id`,
  ).bind(Number(archive), Number(archive), PAGE_SIZE + 1, offset, MAX_COVERAGE + 1).all<Row>();
  const editable = c.get("principal").via !== "bridge";
  const items = result.results.slice(0, PAGE_SIZE).map(({ has_evidence, supports_last_mile, coverage, revision, ...row }) => {
    const rows = JSON.parse(coverage) as CoverageRow[];
    return {
      ...row,
      ...(editable?{edit_revision:revision}:{}),
      has_evidence: has_evidence === 1,
      supports_last_mile: supports_last_mile === 1,
      coverage: rows.slice(0, MAX_COVERAGE).map(({edit_revision,...entry}) => ({
        ...entry, ...(editable&&edit_revision?{edit_revision}:{}), supports_last_mile: entry.supports_last_mile === 1, active: entry.active === 1,
      })),
      coverage_has_more: rows.length > MAX_COVERAGE,
    };
  });
  const page: CarrierDirectoryPage = {
    items, next_offset: result.results.length > PAGE_SIZE && offset < 20_000 ? offset + PAGE_SIZE : null,
  };
  return c.json(page, 200, { "Cache-Control": "no-store" });
});

const carrierDraftSchema = z.object({
  provider_code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,47}$/),
  provider_name: z.string().trim().min(2).max(120),
  service_mode: z.enum(["ordinary", "air"]),
  billing_basis: z.enum(["weight_kg", "volume_m3", "max_weight_or_volume", "flat_parcel"]),
  tariff_rate_minor: z.number().int().positive().max(100_000_000),
  tariff_currency: z.enum(["TJS", "CNY", "USD"]),
  eta_min_days: z.number().int().min(1).max(365),
  eta_max_days: z.number().int().min(1).max(365),
  pickup_warehouse_address: z.string().trim().min(3).max(240),
  pickup_contact: z.string().trim().min(3).max(120),
}).strict().refine((body) => body.eta_max_days >= body.eta_min_days);

ownerCarrierDirectory.post("/carrier-directory/drafts", async (c) => {
  const principal = c.get("principal");
  if (principal.kind !== "owner" || principal.via === "bridge") return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = carrierDraftSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await createCarrierService(c.env.SHOP_DB, principal, {
    key: key.data, providerCode: d.provider_code, providerName: d.provider_name,
    serviceMode: d.service_mode, priority: 100, status: "draft", billingBasis: d.billing_basis,
    tariffRateMinor: d.tariff_rate_minor, tariffCurrency: d.tariff_currency,
    etaMinDays: d.eta_min_days, etaMaxDays: d.eta_max_days,
    pickupWarehouseAddress: d.pickup_warehouse_address, pickupContact: d.pickup_contact,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ carrier_id: r.id, version: r.version }, 200);
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  if (r.outcome === "conflict" || r.outcome === "evidence_missing") return fail(c, "state_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  return fail(c, r.outcome);
});

const locator = z.string().regex(/^loc_[A-Za-z0-9_-]{2,60}$/);
const serviceId = z.string().regex(/^csv_[A-Za-z0-9_-]{4,60}$/);
const proofId = z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
const rev=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER-1);
const publishedDates=z.object({effective_at:z.string().datetime(),valid_until:z.string().datetime().nullable()}).strict();
const carrierChange=z.discriminatedUnion("status",[
  z.object({status:z.literal("active"),expected_revision:rev,evidence_ref:proofId,confirmed_documented_tariff:z.literal(true),
    verified_last_mile:z.boolean(),applicability:publishedDates}).strict(),
  z.object({status:z.literal("disabled"),expected_revision:rev}).strict(),
]);
ownerCarrierDirectory.post("/carrier-directory/:id/state",async(c)=>{
  const p=c.get("principal");if(p.kind!=="owner"||p.via==="bridge")return fail(c,"forbidden");
  const id=serviceId.safeParse(c.req.param("id")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const parsed=carrierChange.safeParse(await jsonBody(c));
  if(!parsed.success||!id.success||!key.success)return fail(c,"invalid_request");
  const b=parsed.data;
  const r=await updateCarrierService(c.env.SHOP_DB,p,{
    key:key.data,carrierServiceId:id.data,expectedRevision:b.expected_revision,status:b.status,ownerVerifiedTransition:true,
    ...(b.status==="active"?{evidenceRef:b.evidence_ref,supportsLastMile:b.verified_last_mile,verifiedApplicability:{effectiveAt:b.applicability.effective_at,validUntil:b.applicability.valid_until}}:{}),
  });
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({revision:r.revision,version:r.version},200);
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="invalid")return fail(c,"invalid_request");
  if(r.outcome==="conflict")return fail(c,"revision_conflict");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  if(r.outcome==="evidence_missing")return fail(c,"state_conflict");
  return fail(c,r.outcome);
});

ownerCarrierDirectory.get("/carrier-directory/route-localities",async(c)=>{
  const p=c.get("principal");if(p.kind!=="owner"||p.via==="bridge")return fail(c,"forbidden");
  const [operational,customer]=await Promise.all([
    c.env.SHOP_DB.prepare("SELECT id,name_tj AS tj,name_ru AS ru FROM localities WHERE active=1 ORDER BY name_tj COLLATE NOCASE,id LIMIT 81").all(),
    c.env.SHOP_DB.prepare("SELECT id,label_tj AS tj,label_ru AS ru FROM delivery_localities WHERE status='ACTIVE' ORDER BY sort_order,id LIMIT 81").all(),
  ]);
  return c.json({operational:operational.results.slice(0,80),customer:customer.results.slice(0,80),
    more:operational.results.length>80||customer.results.length>80},200,{"Cache-Control":"private, no-store"});
});
const createLocalityBody=z.object({code:z.string().trim().regex(/^[a-z0-9_-]{2,48}$/),
  name_tj:z.string().trim().min(1).max(120),name_ru:z.string().trim().min(1).max(120),region_type:z.enum(["city","district"])}).strict();
ownerCarrierDirectory.post("/carrier-directory/route-localities",async(c)=>{
  const p=c.get("principal");if(p.kind!=="owner"||p.via==="bridge")return fail(c,"forbidden");
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER)),parsed=createLocalityBody.safeParse(await jsonBody(c));
  if(!parsed.success||!key.success)return fail(c,"invalid_request");
  const b=parsed.data;
  const r=await createLocality(c.env.SHOP_DB,p,{key:key.data,code:b.code,nameTj:b.name_tj,nameRu:b.name_ru,regionType:b.region_type})
    .catch((e:unknown)=>{if(e instanceof Error && /UNIQUE constraint failed: localities/.test(e.message))return {outcome:"conflict"} as const;throw e;});
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({id:r.id},200);
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="invalid")return fail(c,"invalid_request");
  if(r.outcome==="conflict"||r.outcome==="evidence_missing")return fail(c,"state_conflict");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  return fail(c,r.outcome);
});
const coverageReview = z.object({expected_revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1),carrier_version:rev,locality_id:locator,delivery_locality_id:locator,
  evidence_ref:proofId,pickup_name:z.string().trim().min(2).max(120),pickup_address:z.string().trim().min(3).max(240),
  verified_last_mile:z.boolean(),confirmed_exact_pickup_and_locality:z.literal(true),applicability:publishedDates}).strict();
ownerCarrierDirectory.post("/carrier-directory/:id/coverage",async(c)=>{
  const p=c.get("principal");if(p.kind!=="owner"||p.via==="bridge")return fail(c,"forbidden");
  const id=serviceId.safeParse(c.req.param("id")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const parsed=coverageReview.safeParse(await jsonBody(c));
  if(!parsed.success||!id.success||!key.success)return fail(c,"invalid_request");
  const b=parsed.data;
  const r=await createReviewedCoverage(c.env.SHOP_DB,p,{carrierId:id.data,carrierVersion:b.carrier_version,
    key:key.data,localityId:b.locality_id,destinationId:b.delivery_locality_id,proof:b.evidence_ref,pickupName:b.pickup_name,
    pickupAddress:b.pickup_address,lastMile:b.verified_last_mile,expectedRevision:b.expected_revision,effectiveAt:b.applicability.effective_at,validUntil:b.applicability.valid_until});
  if(r.outcome==="applied"||r.outcome==="replayed")return c.json({id:r.id},200);
  if(r.outcome==="revoked")return fail(c,"unauthorized");
  if(r.outcome==="conflict")return fail(c,"revision_conflict");
  if(r.outcome==="step_up_required")return fail(c,"forbidden");
  if(r.outcome==="key_reused")return fail(c,"operation_key_reused");
  return fail(c,r.outcome);
});
