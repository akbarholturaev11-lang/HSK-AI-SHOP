import { z } from "zod";
import { ownerReviewedCarrierDeliverySchema } from "./customer-handover";

const text = z.string().nullable();
const uint = z.number().int().nonnegative();
const cost = z.object({ minor: uint, currency: z.enum(["TJS", "CNY", "USD"]) }).nullable();
const phase = z.enum(["booked", "accepted", "dispatched", "arrived", "released"]);
const custody = z.enum(["booked", "carrier_accepted", "in_transit", "arrived_unreleased", "released_to_warehouse", "held_disputed"]);
const batch = z.object({
  id: z.string(), code: z.string(), carrier_name: z.string(), mode: z.enum(["land", "air"]), state: phase,
  locality_tj: text, locality_ru: text,
});
const delivery = z.object({
  state: z.enum(["pickup_active", "delivery_quote_pending_consent", "delivery_consented", "delivery_dispatched", "dispatch_outcome_unknown", "carrier_withdrawn_needs_resolution", "completed", "cancelled_verified"]),
  accepted_fee_minor: uint.nullable(), consent_confirmed: z.boolean(),
});
export const ownerLogisticsBatchesSchema = z.object({ items: z.array(batch).max(20), next_offset: uint.nullable() });
export const ownerLogisticsBatchDetailSchema = z.object({
  batch, tracking_code: text, accepted_at: text, dispatched_at: text, arrived_at: text, released_at: text,
  cost, has_carrier_evidence: z.boolean(), parcels: z.array(z.object({
    id: z.string(), code: z.string(), order_ref: z.string(), quantity: uint,
    custody, cost, has_evidence: z.boolean(),
  })).max(30), next_offset: uint.nullable(),
});
export const ownerLogisticsHandoverSchema = z.object({
  reviewed_delivery: ownerReviewedCarrierDeliverySchema.optional(),
  parcel: z.object({ code: z.string(), tracking_code: text, arrived_at: text, quantity: uint, has_evidence: z.boolean() }),
  release: z.object({
    state: z.enum(["pending_readiness", "held_missing_carrier_id", "ready_for_pickup", "delivery_requested", "delivery_outcome_unknown", "handed_over"]),
    warehouse_name: text, mode: z.enum(["self_pickup", "carrier_delivery"]),
    handed_over_at: text, has_evidence: z.boolean(), seller_freight_paid: z.boolean(),
  }).nullable(),
  delivery: delivery.nullable(),
  pickup_edits: z.object({order_revision:z.number().int().positive(),parcel_revision:z.number().int().positive()}).strict().optional(),
  handover_edits: z.object({release_revision:z.number().int().positive(),parcel_revision:z.number().int().positive()}).strict().nullable().optional(),
  tracking_edit_revision: z.number().int().positive().nullable().optional(),
  receipt: z.object({
    status: z.enum(["open", "partially_received", "received"]), received: uint, total: uint, disputed: uint, storage_exception: z.boolean(),
  }).nullable(),
});
