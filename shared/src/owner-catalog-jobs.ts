import { z } from "zod";
import { jobEffectSchema, jobStateSchema, jobViewSchema } from "./api";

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
    blocker_code: z.string().nullable(),
    revision: z.number().int().min(1),
    updated_at: z.string(),
  }).strict()).max(20),
  next_offset: z.number().int().nonnegative().nullable(),
}).strict();
// S06.07a. One owner step on one job. settle records what really happened
// outside when a runner stopped in the middle; complete closes a job the
// owner finished by hand.
export const ownerJobControlSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["take_over", "hand_back", "unblock", "cancel", "complete"]), expected_revision: z.number().int().min(1) }).strict(),
  z.object({ action: z.literal("settle"), effect: z.enum(["DONE", "NONE"]), expected_revision: z.number().int().min(1) }).strict(),
]);
export type OwnerJobControl = z.infer<typeof ownerJobControlSchema>;
export const ownerJobControlResponseSchema = z.object({ job: jobViewSchema }).strict();
export type OwnerCatalogJobs = z.infer<typeof ownerCatalogJobsSchema>;
