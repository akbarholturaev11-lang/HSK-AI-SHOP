// A04.1 read-only projection: no customer contacts, evidence IDs or mutations.
import { Hono } from "hono";
import type { CarrierDirectoryPage } from "@hsk-ai-shop/shared";
import { fail, type AppEnv } from "../http";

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
