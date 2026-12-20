// A04.1: redacted directory plus the owner-only inactive service draft.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER, operationKeySchema, type CarrierDirectoryPage } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { createCarrierService } from "../carriers";
import { fail, jsonBody, type AppEnv } from "../http";

export const ownerCarrierDirectory = new Hono<AppEnv>();
const PAGE_SIZE = 20;
const MAX_COVERAGE = 40;
type Entry = CarrierDirectoryPage["items"][number];
type Coverage = Entry["coverage"][number];
type Row = Omit<Entry, "has_evidence" | "supports_last_mile" | "coverage" | "coverage_has_more"> & {
  has_evidence: number;
  supports_last_mile: number;
  coverage: string;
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
       SELECT id, provider_name, provider_code, service_mode, status, priority, billing_basis,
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
         'locality_id', sub.locality_id,
         'name_tj', sub.name_tj, 'name_ru', sub.name_ru,
         'pickup_point_name', sub.pickup_point_name, 'pickup_point_address', sub.pickup_point_address,
         'supports_last_mile', sub.supports_last_mile, 'active', sub.active
       ))
       FROM (
         SELECT l.id AS locality_id, l.name_tj, l.name_ru, v.pickup_point_name, v.pickup_point_address,
                v.supports_last_mile, (v.active = 1 AND l.active = 1) AS active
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
  const items = result.results.slice(0, PAGE_SIZE).map(({ has_evidence, supports_last_mile, coverage, ...row }) => {
    const rows = JSON.parse(coverage) as CoverageRow[];
    return {
      ...row,
      has_evidence: has_evidence === 1,
      supports_last_mile: supports_last_mile === 1,
      coverage: rows.slice(0, MAX_COVERAGE).map((entry) => ({
        ...entry, supports_last_mile: entry.supports_last_mile === 1, active: entry.active === 1,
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
