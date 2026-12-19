import { z } from "zod";

export const customerReturnSchema = z.object({
  case_ref: z.string().min(6).max(100),
  order_ref: z.string().min(8).max(64),
  title_tj: z.string(), title_ru: z.string(),
  quantity: z.number().int().positive(),
  reason: z.enum(["cancel_before_purchase", "delay_or_non_delivery", "defect_or_damaged", "wrong_or_missing_item", "other_lawful_remedy"]),
  status: z.enum(["active", "refunded", "closed", "verification_pending"]),
  verified_refund_tjs_minor: z.number().int().nonnegative().nullable(),
  updated_at: z.string(),
}).strict();
export const customerReturnsSchema = z.object({
  cases: z.array(customerReturnSchema).max(50), has_more: z.boolean(),
}).strict();
export type CustomerReturn = z.infer<typeof customerReturnSchema>;
export type CustomerReturns = z.infer<typeof customerReturnsSchema>;
