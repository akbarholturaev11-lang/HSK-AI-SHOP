import { z } from "zod";

const nullableText = z.string().nullable();
const units = z.number().int().nonnegative();
export const customerHandoverSchema = z.object({
  pickup: z.object({
    status: z.enum(["pending_readiness", "held_missing_carrier_id", "ready_for_pickup", "delivery_requested", "delivery_outcome_unknown", "handed_over"]),
    warehouse_name: nullableText, warehouse_address: nullableText, warehouse_contact: nullableText,
    recipient_name: nullableText, recipient_phone: nullableText,
    identification: z.enum(["phone_only", "name_and_phone", "carrier_qr"]).nullable(),
    seller_freight_paid: z.boolean(),
  }).nullable(),
  delivery: z.object({
    state: z.enum(["pickup_active", "delivery_quote_pending_consent", "delivery_consented", "delivery_dispatched", "dispatch_outcome_unknown", "carrier_withdrawn_needs_resolution", "completed", "cancelled_verified"]),
    quoted_fee: units.nullable(), consented_fee: units.nullable(),
  }).nullable(),
  receipt: z.object({
    state: z.enum(["open", "partially_received", "received"]),
    total: units, received: units, disputed: units,
  }).nullable(),
});
export type CustomerHandover = z.infer<typeof customerHandoverSchema>;
