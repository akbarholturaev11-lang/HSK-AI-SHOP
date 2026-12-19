import { z } from "zod";
import { jobEffectSchema, jobStateSchema } from "./api";

export const CATALOG_JOB_TARGETS = ["product", "sku", "offer", "source", "bundle", "category", "intake"] as const;
export const catalogJobsViewSchema = z.enum(["waiting", "attention", "finished"]);
export type CatalogJobsView = z.infer<typeof catalogJobsViewSchema>;
export const ownerCatalogJobsSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    kind: z.string(),
    target_kind: z.enum(CATALOG_JOB_TARGETS),
    target_ref: z.string(),
    title_tj: z.string().nullable(),
    title_ru: z.string().nullable(),
    state: jobStateSchema,
    external_effect_state: jobEffectSchema,
    owner_holding: z.boolean(),
    updated_at: z.string(),
  }).strict()).max(20),
  next_offset: z.number().int().nonnegative().nullable(),
}).strict();
export type OwnerCatalogJobs = z.infer<typeof ownerCatalogJobsSchema>;
