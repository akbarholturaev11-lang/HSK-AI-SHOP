// The owner's list of customer orders (PLAN S11.02): one row per order, read
// from the canonical states. No customer identity, address or phone.
import { z } from "zod";

export const ownerOrderViewSchema = z.enum(["active", "history"]);
export type OwnerOrderView = z.infer<typeof ownerOrderViewSchema>;

export const ownerOrderSchema = z.object({
  order_ref: z.string(),
  label: z.string().nullable(),
  quantity: z.number().int().min(1),
  order_status: z.enum(["inquiry_submitted", "quote_pending", "quote_ready", "awaiting_payment", "active", "completed", "cancelled", "expired", "exception"]),
  payment_state: z.enum(["not_started", "awaiting_payment", "pending_verification", "partially_paid", "verified_paid", "refund_pending", "refunded", "exception"]),
  procurement_state: z.enum(["not_started", "sourcing", "quote_ready", "quote_expired", "ready_to_purchase", "purchasing", "purchased", "exception"]),
  logistics_state: z.enum(["not_started", "cargo_accepted", "in_transit", "arrived_tj", "ready_for_collection", "delivery_requested", "out_for_delivery", "received", "exception"]),
  total_tjs_minor: z.number().int().min(0).nullable(),
  created_at: z.string(),
  // The source and the amounts are checked: only the owner's yes is missing.
  quote_prepared: z.boolean().optional(),
  // The money came and the goods are not bought yet.
  to_purchase: z.boolean().optional(),
}).strict();
export type OwnerOrder = z.infer<typeof ownerOrderSchema>;

export const ownerOrdersSchema = z.object({ items: z.array(ownerOrderSchema).max(100), has_more: z.boolean() }).strict();
