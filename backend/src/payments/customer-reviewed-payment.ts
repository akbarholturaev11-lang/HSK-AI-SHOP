// Exact C07 instructions only after the owning customer accepted a witnessed
// quote, present seller/agency approval and native-approved merchant proof.
// These actions never transfer money or change a recorded payment.
import { loadEvidence } from "../evidence/store";
import type { Principal } from "../auth/policy";
import { computeAvailableCapacity } from "../finance/capacity";
import {
  customCheckoutCurrentDocs, customCheckoutCustomerEligible, customCheckoutMatchPinnedRoute, customCheckoutPolicyEligible,
  customCheckoutRouteJoins, customCheckoutValidCustomer, newShopOrderAllowed, pinnedCustomQuoteCalculation,
} from "../quotes/checkout-authority";
import { quarantinedSql } from "../recovery/gates";
import { issuePaymentInstruction, submitCustomerReceipt } from "./instructions";
import { eligibleReviewedReceivingMethod } from "./owner-receiving-activation";

const acceptedJoins = `JOIN customers c ON c.id = o.customer_id
  JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision AND q.status = 'accepted' AND q.accepted_at IS NOT NULL
  JOIN custom_quote_checkout_bindings binding ON binding.quote_id = q.id AND binding.order_id = o.id
  JOIN custom_quote_checkout_acceptances a ON a.quote_id = q.id AND a.order_id = o.id AND a.customer_id = c.id AND a.policy_version = binding.policy_version
  JOIN custom_checkout_policy_versions policy ON policy.version = a.policy_version
  JOIN custom_checkout_source_reviews src ON src.id = binding.source_review_id AND src.order_id = o.id AND src.supplier_evidence_ref = q.source_evidence_ref
  JOIN evidence_objects supply ON supply.id = src.supplier_evidence_ref AND supply.kind = 'supplier_document' AND supply.owner_kind = 'owner'
    AND supply.owner_ref = src.approved_by AND NOT ${quarantinedSql("evidence", "supply.id")}`;
const fundingJoins = `${acceptedJoins} ${customCheckoutRouteJoins}
  JOIN receiving_methods r ON r.active = 1 AND r.verified = 1 AND trim(r.recipient_name) = trim(policy.seller_legal_name)
    AND ${eligibleReviewedReceivingMethod}
  JOIN receiving_method_approvals m ON m.receiving_method_id = r.id AND m.version = r.version AND m.policy_version = policy.version
    AND julianday(m.valid_until) >= julianday(q.expires_at)
  WHERE o.order_ref = ? AND c.id = ? AND (${customCheckoutValidCustomer}) AND (${customCheckoutCustomerEligible})
    AND o.order_kind = 'custom_inquiry' AND o.order_status = 'awaiting_payment' AND o.payment_state = 'awaiting_payment' AND o.consent_revision > 0
    AND (${customCheckoutMatchPinnedRoute}) AND (${customCheckoutPolicyEligible}) AND (${pinnedCustomQuoteCalculation}) AND (${newShopOrderAllowed})
    AND policy.payment_collection_approved = 1 AND julianday(q.expires_at) > julianday('now')
    AND julianday(src.valid_until) >= julianday(q.expires_at) AND julianday(policy.valid_until) >= julianday(q.expires_at)
    AND EXISTS (SELECT 1 FROM finance_settings_versions f WHERE f.version = (SELECT MAX(version) FROM finance_settings_versions)
      AND f.budget_tjs_minor IS NOT NULL AND f.protected_reserve_tjs_minor IS NOT NULL)`;
const funding = `FROM orders o ${fundingJoins}`;
const params = (ref: string, p: Principal) => [ref,p.ref,p.credentialId,...customCheckoutCurrentDocs];

export async function readReviewedCustomerPayment(db: D1Database, p: Principal, ref: string, receiptOperationKey?:string) {
  if (p.kind !== "customer") return { state: "unavailable" } as const;
  // Existing obligations remain visible even when new submission, seller or
  // route is temporarily unavailable. Never prompt repeat payment on them.
  const known = await db.prepare(`SELECT i.id, i.payment_state, i.exact_amount_tjs_minor, i.currency,
      i.expires_at, i.receiving_method_version, x.funds_certainty, o.payment_state AS order_payment_state,
      EXISTS (SELECT 1 FROM payment_instruction_receipts r WHERE r.instruction_id = i.id) AS has_receipt,
      EXISTS (SELECT 1 FROM operation_journal op WHERE op.operation_key = ? AND op.actor = c.id
        AND op.action = 'payment.submit_receipt' AND op.resource_type = 'payment_instructions' AND op.resource_id = i.id) AS receipt_operation_recorded,
      EXISTS (SELECT 1 FROM bank_reconciliation_transactions b WHERE b.instruction_id = i.id) AS has_bank_record,
      EXISTS (SELECT 1 FROM bank_reconciliation_transactions b JOIN payment_receipt_commits r ON r.bank_tx_id = b.id
        WHERE b.instruction_id = i.id AND b.reconciliation_status = 'exact' AND b.is_late = 0 AND r.funds_protected = 1)
        AS has_booked_exact
    FROM orders o JOIN payment_instructions i ON i.order_ref = o.order_ref AND i.screen_code = 'C07'
    JOIN custom_quote_checkout_acceptances a ON a.quote_id = i.custom_quote_id AND a.order_id = o.id AND a.customer_id = o.customer_id
    JOIN payable_intentions x ON x.id = i.intention_id JOIN customers c ON c.id = o.customer_id
    WHERE o.order_ref = ? AND c.id = ? AND (${customCheckoutValidCustomer})`).bind(receiptOperationKey??null,ref,p.ref,p.credentialId).first<{
      id:string;payment_state:string;exact_amount_tjs_minor:number;currency:string;expires_at:string;receiving_method_version:number;funds_certainty:string;
      order_payment_state:string;has_receipt:number;has_bank_record:number;has_booked_exact:number;receipt_operation_recorded:number;
    }>();
  if (known) {
    if (known.order_payment_state === "refunded") return {state:"refunded",can_submit_receipt:false} as const;
    if (known.has_receipt === 1 || known.has_bank_record === 1 || known.funds_certainty !== "none" || known.payment_state === "verified_paid") {
      return { state: known.payment_state === "verified_paid" && known.has_booked_exact === 1 ? "verified" as const : "review" as const,
        can_submit_receipt:known.payment_state !== "verified_paid",
        ...(receiptOperationKey===undefined?{}:{receipt_operation_recorded:known.receipt_operation_recorded===1}) };
    }
    // Project the actual account only from this single statement; there is
    // no second, weaker read after a policy/route/evidence check.
    const payment = await db.prepare(`SELECT i.order_ref AS orderRef, i.snap_bank_name AS bankName,
        i.snap_recipient_name AS recipientName, i.snap_account_or_card AS accountOrCard, i.exact_amount_tjs_minor AS exactAmountTjsMinor,
        i.currency, i.expires_at AS expiresAt, i.receiving_method_version AS receiving_version
      FROM payment_instructions i JOIN orders o ON o.order_ref = i.order_ref ${fundingJoins}
      AND EXISTS (SELECT 1 FROM payment_instructions safe WHERE safe.id = i.id
        AND safe.receiving_method_id = r.id AND safe.receiving_method_version = r.version AND safe.custom_quote_id = q.id
        AND safe.custom_carrier_id = binding.carrier_id AND safe.custom_carrier_version = binding.carrier_version
        AND safe.destination_locality_id = binding.carrier_locality_id AND safe.exact_amount_tjs_minor = q.quoted_total_tjs_minor
        AND safe.currency = 'TJS' AND safe.screen_code = 'C07' AND safe.payment_state = 'awaiting_transfer'
        AND julianday(safe.expires_at) > julianday('now')
        AND NOT EXISTS (SELECT 1 FROM payment_instruction_receipts uploaded WHERE uploaded.instruction_id = safe.id)
        AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_transactions recorded WHERE recorded.instruction_id = safe.id))
      AND EXISTS (SELECT 1 FROM payable_intentions payable WHERE payable.id = i.intention_id AND payable.state = 'active'
        AND payable.funds_certainty = 'none') LIMIT 1`)
      .bind(...params(ref,p)).first<{orderRef:string;bankName:string;recipientName:string;accountOrCard:string;
        exactAmountTjsMinor:number;currency:"TJS";expiresAt:string;receiving_version:number}>();
    if (payment) return { state:"payable", ...payment, can_submit_receipt:true } as const;
    return { state:"unavailable", can_submit_receipt:true } as const;
  }
  const ready = await db.prepare(`SELECT 1 AS eligible ${funding} LIMIT 1`).bind(...params(ref,p)).first();
  return { state:ready ? "ready" as const : "unavailable" as const };
}

export async function prepareReviewedCustomerPayment(db:D1Database,p:Principal,ref:string,key:string) {
  if (p.kind !== "customer") return null;
  // On response loss, read the one existing instruction and never issue a
  // second one after the first is under review or expired.
  const existing = await readReviewedCustomerPayment(db,p,ref);
  if (existing.state !== "ready") return existing;
  const selected = await db.prepare(`SELECT q.id, binding.carrier_id, binding.carrier_version, binding.carrier_locality_id, binding.delivery_deadline_at,
      q.quoted_total_tjs_minor AS total, q.service_fee_tjs_minor AS fee, q.expires_at, policy.terms_evidence_ref, r.id AS method
      ${funding}
    ORDER BY r.updated_at DESC,r.id ASC LIMIT 1`).bind(...params(ref,p)).first<{
      id:string;carrier_id:string;carrier_version:number;carrier_locality_id:string;delivery_deadline_at:string;total:number;fee:number;
      expires_at:string;terms_evidence_ref:string;method:string;
    }>();
  if (!selected) return { state:"unavailable" } as const;
  const limits = await computeAvailableCapacity(db);
  const issued = await issuePaymentInstruction(db,p,{
    key,screenCode:"C07",orderRef:ref,expectedPoolRevision:limits.pool_revision,consentAccepted:true,eligible:true,
    exactAmountTjsMinor:selected.total,destinationLocalityId:selected.carrier_locality_id,deliveryDeadlineAt:selected.delivery_deadline_at,
    hasActiveNotificationChannel:true,totalExposureTjsMinor:selected.total-selected.fee,expiresAt:selected.expires_at,receivingMethodId:selected.method,
    customAgreement:{quoteId:selected.id,carrierId:selected.carrier_id,carrierVersion:selected.carrier_version,termsEvidenceRef:selected.terms_evidence_ref},
    reviewedCustomerCheckout:true,
  });
  if (issued.outcome === "issued" || issued.outcome === "conflict") return readReviewedCustomerPayment(db,p,ref);
  return { state:"unavailable" } as const;
}

export async function submitReviewedCustomerReceipt(db:D1Database,p:Principal,ref:string,key:string,evidenceId:string) {
  if (p.kind !== "customer") return {outcome:"not_found"} as const;
  const evidence = await loadEvidence(db,evidenceId);
  if (!evidence || evidence.kind !== "payment_receipt" || evidence.owner_ref !== p.ref || evidence.owner_kind !== "customer") {
    return {outcome:"not_found"} as const;
  }
  const known = await db.prepare(`SELECT i.id FROM orders o JOIN payment_instructions i ON i.order_ref = o.order_ref AND i.screen_code = 'C07'
    JOIN custom_quote_checkout_acceptances a ON a.quote_id = i.custom_quote_id AND a.order_id = o.id AND a.customer_id = o.customer_id
    WHERE o.order_ref = ? AND o.customer_id = ?`).bind(ref,p.ref).first<{id:string}>();
  if (!known) return {outcome:"not_found"} as const;
  return submitCustomerReceipt(db,p,{key,instructionId:known.id,evidenceRef:evidence.id,receiptFingerprint:evidence.sha256,submittedBy:p.ref});
}
