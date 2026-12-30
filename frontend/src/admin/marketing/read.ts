import { z } from "zod";

export const materialSchema = z.object({
  id: z.string().min(1).max(128),
  version: z.number().int().positive(),
  locale: z.enum(["tg", "ru"]),
  headline: z.string(),
  bodyCopy: z.string(),
  isVoluntaryShare: z.boolean(),
  state: z.enum(["DRAFT", "READY", "BLOCKED", "PUBLISHED", "ARCHIVED"]),
  blockerCode: z.string().nullable(),
});
export type Material = z.infer<typeof materialSchema>;
export const materialsSchema = z.object({ materials: z.array(materialSchema).max(200) });
export const destinationSchema = z.object({
  id: z.string(),
  platform: z.enum(["instagram", "telegram", "future_approved"]),
  handle: z.string(),
  enabled: z.boolean(),
  capabilityState: z.enum(["UNVERIFIED", "VERIFIED", "PAUSED", "REVOKED"]),
  revision: z.number().int().positive().default(1),
});
export type Destination = z.infer<typeof destinationSchema>;
export const destinationsSchema = z.object({
  destinations: z.array(destinationSchema),
  posting_enabled: z.boolean().optional(),
});
export const publicationSchema = z.object({
  id: z.string(),
  channel: z.enum(["instagram", "telegram"]),
  provider: z.enum(["zernio", "telegram_channel"]),
  state: z.enum(["QUEUED", "DISPATCHING", "PUBLISHED", "UNKNOWN", "BLOCKED", "HELD", "CANCELLED"]),
  blockerCode: z.string().nullable().optional(),
  externalPostId: z.string().nullable(),
  externalPostUrl: z.string().url().nullable().optional(),
  zernioReceiptRef: z.string().nullable(),
  scheduledFor: z.iso.datetime({ offset: true }).nullable(),
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
  reconciledAt: z.iso.datetime({ offset: true }).nullable(),
}).transform(({ externalPostId, zernioReceiptRef, ...value }) => ({
  ...value,
  confirmed: value.state === "PUBLISHED" && value.publishedAt !== null && !!externalPostId?.trim() && !!zernioReceiptRef?.trim(),
}));
export const publicationsSchema = z.object({ publications: z.array(publicationSchema) });
export type Publication = z.infer<typeof publicationSchema>;

export function materialViewGroup(item: Material) {
  return item.state === "DRAFT" ? 0 : item.state === "READY" ? 1 : item.state === "PUBLISHED" ? 2 : item.state === "BLOCKED" ? 3 : 4;
}
