import { z } from "zod";

const nullableText = z.string().nullable();
const units = z.number().int().nonnegative();
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const addressId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const proof = z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/);
export const carrierDeliveryBuyerCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request"), release_revision: revision, order_revision: revision, parcel_revision: revision,
    address_id: addressId, address_revision: revision }).strict(),
  z.object({ action: z.literal("choose_pickup"), intent_revision: revision, confirmed_warehouse_pickup: z.literal(true) }).strict(),
  z.object({ action: z.literal("accept"), intent_revision: revision, quote_revision: revision,
    accept_direct_carrier_fee_and_terms: z.literal(true) }).strict(),
]);
export const carrierDeliveryOwnerCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request_sent"), intent_revision: revision, request_proof: proof,
    confirmed_same_carrier_parcel_and_destination: z.literal(true) }).strict(),
  z.object({ action: z.literal("quote"), intent_revision: revision, fee_minor: units.max(Number.MAX_SAFE_INTEGER - 1),
    terms_tj: z.string().trim().min(1).max(1000), terms_ru: z.string().trim().min(1).max(1000),
    expires_at: z.iso.datetime().transform(value=>new Date(value).toISOString()), request_proof: proof, quote_proof: proof,
    confirmed_same_carrier_parcel_and_destination: z.literal(true) }).strict(),
  z.object({ action: z.literal("dispatch_unknown"), intent_revision: revision, attempt_proof: proof }).strict(),
  z.object({ action: z.literal("dispatch_not_sent"), intent_revision: revision, expected_attempt_proof: proof, cancellation_proof: proof,
    confirmed_no_competing_delivery: z.literal(true) }).strict(),
  z.object({ action: z.literal("dispatch_confirmed"), intent_revision: revision, dispatch_proof: proof,
    expected_attempt_proof: proof.optional(),
    confirmed_same_carrier_dispatched: z.literal(true) }).strict(),
]);
const carrierQuote = z.object({ revision, fee_minor: units, terms_tj: z.string(), terms_ru: z.string(), expires_at: z.iso.datetime() }).strict();
export const reviewedCarrierDeliverySchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("request_option"), release_revision: revision, order_revision: revision, parcel_revision: revision,
    carrier_name: z.string(), addresses: z.array(z.object({ id: addressId, revision, label: z.string() }).strict()).min(1).max(20) }).strict(),
  z.object({ phase: z.literal("carrier_pending") }).strict(),
  z.object({ phase: z.literal("awaiting_consent"), carrier_name: z.string(), intent_revision: revision,
    address_label: z.string(), quote: carrierQuote }).strict(),
  z.object({ phase: z.literal("delivery_consented"), quote: carrierQuote }).strict(),
  z.object({ phase: z.literal("delivery_dispatched"), fee_minor: units }).strict(),
  z.object({ phase: z.literal("pickup_option"), intent_revision: revision }).strict(),
  z.object({ phase: z.enum(["dispatch_outcome_unknown", "delivery_unavailable", "review_required"]) }).strict(),
]);
export const ownerReviewedCarrierDeliverySchema = z.object({
  phase: z.enum(["carrier_pending", "awaiting_consent", "delivery_consented", "delivery_dispatched", "dispatch_outcome_unknown", "delivery_unavailable", "review_required"]),
  intent_revision: revision,
  recipient: z.object({ name: z.string(), phone: z.string(), street: z.string(), locality: z.string() }).strict().nullable(),
  request_proof: proof.nullable(),
  attempt_proof: proof.optional(),
  quote: carrierQuote.nullable(),
}).strict();
export const reviewedDeliveryActionSchema = z.object({ revision, phase: z.enum(["carrier_pending", "awaiting_consent",
  "delivery_consented", "delivery_dispatched", "dispatch_outcome_unknown", "delivery_unavailable", "pickup_selected"]) }).strict();
export type ReviewedCarrierDelivery = z.infer<typeof reviewedCarrierDeliverySchema>;
export type OwnerReviewedCarrierDelivery = z.infer<typeof ownerReviewedCarrierDeliverySchema>;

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
  reviewed_delivery: reviewedCarrierDeliverySchema.optional(),
  receipt: z.object({
    state: z.enum(["open", "partially_received", "received"]),
    total: units, received: units, disputed: units,
  }).nullable(),
});
export type CustomerHandover = z.infer<typeof customerHandoverSchema>;
