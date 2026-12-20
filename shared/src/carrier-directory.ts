import { z } from "zod";

export const carrierDirectoryStatusSchema = z.enum(["draft", "active", "disabled", "archived"]);
const positive = z.number().int().positive();
export const carrierDirectoryPageSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    provider_name: z.string(),
    provider_code: z.string(),
    service_mode: z.enum(["ordinary", "air"]),
    status: carrierDirectoryStatusSchema,
    priority: positive,
    billing_basis: z.enum(["weight_kg", "volume_m3", "max_weight_or_volume", "flat_parcel"]),
    tariff_rate_minor: positive,
    tariff_currency: z.enum(["TJS", "CNY", "USD"]),
    min_charge_minor: z.number().int().nonnegative(),
    eta_min_days: positive,
    eta_max_days: positive,
    pickup_warehouse_address: z.string(),
    supports_last_mile: z.boolean(),
    free_storage_days: z.number().int().nonnegative().nullable(),
    paid_storage_days: z.number().int().nonnegative().nullable(),
    has_evidence: z.boolean(),
    version: positive,
    edit_revision: positive.nullable().optional(),
    coverage: z.array(z.object({
      locality_id: z.string(),
      edit_revision: positive.optional(),
      name_tj: z.string(),
      name_ru: z.string(),
      pickup_point_name: z.string(),
      pickup_point_address: z.string(),
      supports_last_mile: z.boolean(),
      active: z.boolean(),
    }).strict()).max(40),
    coverage_has_more: z.boolean(),
  }).strict()).max(20),
  next_offset: z.number().int().nonnegative().nullable(),
}).strict();
export type CarrierDirectoryPage = z.infer<typeof carrierDirectoryPageSchema>;
