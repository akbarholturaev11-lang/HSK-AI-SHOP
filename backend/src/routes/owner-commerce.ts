// Owner-only projections and guarded actions for existing Custom commerce sections.
import { Hono } from "hono";
import { refundProofKey } from "../refunds/destination-proof";
import { listCancelledToRefund, listOwedToBuyers, owedId, recordPayback } from "../refunds/payback";
import { readOwnerPayment } from "../payments/owner-view";
import { readOwnerReturnReview, returnCaseRef, saveOwnerReturnReview } from "../cases/owner-review";
import { approveReviewedReturnRefund, certifyOwnerRefundDestination, readReviewedReturnRefund, recordReviewedRefundTransfer } from "../refunds/owner-reviewed";
import { z } from "zod";
import { OPERATION_KEY_HEADER, operationKeySchema, ownerOrdersSchema, ownerOrderViewSchema, ownerQueueRecordRefSchema } from "@hsk-ai-shop/shared";
import { endCheckoutTerms, readCheckoutTerms, recordCheckoutTerms } from "../quotes/checkout-terms";
import { recordPurchaseResult } from "../procurement/paid-order";
import { isOwner, panelApproval } from "../auth/owner-guard";
import { authorize } from "../auth/policy";
import { readOwnerQuoteDraft, saveOwnerQuoteDraft } from "../quotes/owner-draft";
import { decideOwnerQuote, readOwnerQuoteDecision } from "../quotes/owner-decision";
import { issueOwnerReviewedQuote, readOwnerQuoteCheckoutReadiness, recordOwnerQuoteSourceReview } from "../quotes/owner-checkout";
import { REJECTION_REASON_CODES, reconcileActualBankReceipt, rejectReceiptSubmission } from "../payments/reconcile";
import { quarantinedSql } from "../recovery/gates";
import { fail, jsonBody, type AppEnv } from "../http";

const REFUND_APPROVED = "EXISTS (SELECT 1 FROM owner_reviewed_refund_bindings r WHERE r.order_id = o.id)";
const CANCEL_ASKED = `EXISTS (SELECT 1 FROM return_cases k WHERE k.order_ref = t.order_ref AND k.issue_key = 'buyer_pre_purchase_cancel' AND k.status <> 'closed')`;

export const ownerCommerce = new Hono<AppEnv>();
ownerCommerce.use("*", async (c, next) => {
  if (c.get("principal")?.kind !== "owner") return fail(c, "forbidden");
  await next();
});

// Every order the owner still has to carry through, or every finished one.
ownerCommerce.get("/orders", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  const view = ownerOrderViewSchema.safeParse(c.req.query("view") ?? "active");
  if (!view.success) return fail(c, "invalid_request");
  const closed = "('completed', 'cancelled', 'expired')";
  const rows = await c.env.SHOP_DB.prepare(
    `SELECT o.order_ref, COALESCE(i.inquiry_description, i.title_ru_snapshot) AS label, i.quantity, o.order_status, o.payment_state,
       o.procurement_state, o.logistics_state, q.quoted_total_tjs_minor AS total_tjs_minor, o.created_at,
       o.order_status IN ('inquiry_submitted', 'quote_pending') AND EXISTS (SELECT 1 FROM quote_drafts d
         JOIN custom_checkout_source_reviews r ON r.draft_id = d.id AND r.draft_revision = d.revision AND r.order_id = o.id
         WHERE d.order_id = o.id AND d.status IN ('draft', 'pending_evidence')
           AND julianday(r.valid_until) > julianday('now')) AS quote_prepared,
       o.order_status = 'awaiting_payment' AND NOT ${REFUND_APPROVED}
         AND EXISTS (SELECT 1 FROM procurement_preparation_tasks t WHERE t.order_ref = o.order_ref) AS to_purchase
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.line_no = 1
     LEFT JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
     WHERE o.order_status ${view.data === "active" ? "NOT IN" : "IN"} ${closed}
     ORDER BY ${view.data === "active" ? "o.created_at ASC, o.id ASC" : "o.updated_at DESC, o.id DESC"} LIMIT 101`,
  ).all<Record<string, unknown>>();
  const items = rows.results.slice(0, 100).map((row) => ({ ...row, quote_prepared: row.quote_prepared === 1, to_purchase: row.to_purchase === 1 }));
  return c.json(ownerOrdersSchema.parse({ items, has_more: rows.results.length > 100 }), 200, { "Cache-Control": "private, no-store" });
});

ownerCommerce.get("/custom-commerce/quotes", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  const refs = c.req.queries("record");
  const exact = refs?.length === 1 ? ownerQueueRecordRefSchema.safeParse(refs[0]) : undefined;
  if (refs !== undefined && !exact?.success) return fail(c, "invalid_request");
  const statement = c.env.SHOP_DB.prepare(
    `SELECT o.order_ref, i.inquiry_description AS label, i.quantity,
            o.active_quote_revision AS quote_revision,
            q.status AS quote_status, q.currency, q.quoted_total_tjs_minor AS total_minor, q.expires_at,
            d.status AS draft_status, d.cost_verified, q.source_unit_cost_minor,
            q.source_currency, q.shipping_estimate_tjs_minor, q.service_fee_tjs_minor
     FROM orders o JOIN order_items i ON i.order_id = o.id AND i.customer_id = o.customer_id AND i.line_no = 1
     LEFT JOIN quote_versions q ON q.order_id = o.id AND q.quote_revision = o.active_quote_revision
       AND q.channel = 'custom_inquiry' AND q.contract_model = 'wakalah_agency'
     LEFT JOIN quote_drafts d ON d.id = (
       SELECT qd.id FROM quote_drafts qd WHERE qd.order_id = o.id ORDER BY qd.updated_at DESC, qd.id DESC LIMIT 1
     )
     WHERE o.order_kind = 'custom_inquiry' AND i.inquiry_description IS NOT NULL
       ${exact?.success ? "AND o.order_ref = ?" : ""}
     ORDER BY o.created_at DESC, o.id DESC LIMIT 50`,
  );
  const rows = await (exact?.success ? statement.bind(exact.data) : statement).all();
  return c.json({ items: rows.results }, 200);
});

ownerCommerce.get("/custom-commerce/quotes/:ref/draft", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  if (!ref.success) return fail(c, "invalid_request");
  const draft = await readOwnerQuoteDraft(c.env.SHOP_DB, c.get("principal"), ref.data);
  c.header("Cache-Control", "private, no-store");
  return c.json({ draft }, 200);
});

ownerCommerce.post("/custom-commerce/quotes/:ref/draft", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!ref.success || !key.success) return fail(c, "invalid_request");
  const r = await saveOwnerQuoteDraft(c.env.SHOP_DB, c.get("principal"), ref.data, key.data, await jsonBody(c));
  if (r.outcome === "saved" || r.outcome === "replayed") return c.json({ draft_revision: r.revision }, 200);
  return fail(c, r.outcome);
});

ownerCommerce.get("/custom-commerce/quotes/:ref/decision", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  if (!ref.success) return fail(c, "invalid_request");
  const decision = await readOwnerQuoteDecision(c.env.SHOP_DB, c.get("principal"), ref.data);
  if (!decision) return fail(c, "not_found");
  return c.json({ decision }, 200, { "Cache-Control": "private, no-store" });
});

ownerCommerce.post("/custom-commerce/quotes/:ref/decision", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!ref.success || !key.success) return fail(c, "invalid_request");
  const result = await decideOwnerQuote(c.env.SHOP_DB, c.get("principal"), ref.data, key.data, await jsonBody(c));
  if (result.outcome === "applied" || result.outcome === "replayed") {
    return c.json({ order_revision: result.revision, state: result.state }, 200, { "Cache-Control": "private, no-store" });
  }
  return fail(c, result.outcome);
});

ownerCommerce.get("/custom-commerce/quotes/:ref/issuance", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  if (!ref.success) return fail(c, "invalid_request");
  const issuance = await readOwnerQuoteCheckoutReadiness(c.env.SHOP_DB, c.get("principal"), ref.data);
  return c.json({ issuance }, 200, { "Cache-Control": "private, no-store" });
});

ownerCommerce.post("/custom-commerce/quotes/:ref/issuance/source", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!ref.success || !key.success) return fail(c, "invalid_request");
  const r = await recordOwnerQuoteSourceReview(c.env.SHOP_DB, c.get("principal"), ref.data, key.data, await jsonBody(c));
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ source_review: r.source_review }, 200);
  return fail(c, r.outcome);
});

ownerCommerce.post("/custom-commerce/quotes/:ref/issuance", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!ref.success || !key.success) return fail(c, "invalid_request");
  const body = await jsonBody(c);
  if (!(await panelApproval(c, "order.issue_reviewed_quote", ref.data, body))) return fail(c, "step_up_required");
  const r = await issueOwnerReviewedQuote(c.env.SHOP_DB, c.get("principal"), ref.data, key.data, body);
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({ quote_revision: r.quote_revision }, 200);
  return fail(c, r.outcome);
});

ownerCommerce.get("/custom-commerce/purchases", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  const requested = c.req.queries("record");
  const exact = requested?.length === 1 ? ownerQueueRecordRefSchema.safeParse(requested[0]) : undefined;
  if (requested !== undefined && !exact?.success) return fail(c, "invalid_request");
  // Surface the current canonical evidence, not any new purchase authority.
  // Live/undetermined outcomes take precedence over historical failed attempts.
  const statement = c.env.SHOP_DB.prepare(
    `SELECT t.order_ref, t.status AS task_status, t.contract_kind,
            s.supplier_platform, s.exact_variant_spec, s.quantity,
            -- S09.02. The exact link only while buying is the next step: after an
            -- unknown result a second order must not be one tap away.
            -- Nor when the buyer asked to cancel or the money goes back.
            CASE WHEN t.status = 'ready_to_purchase' AND COALESCE(a.status, 'none') IN ('none', 'failed_not_purchased', 'cancelled_before_purchase')
              AND NOT ${CANCEL_ASKED} THEN s.source_url END AS source_url,
            o.revision AS order_revision, b.supplier_original_minor AS agreed_minor, b.supplier_currency AS agreed_currency,
            CASE WHEN t.status = 'ready_to_purchase' AND o.order_status = 'awaiting_payment' AND NOT ${REFUND_APPROVED} THEN 1 ELSE 0 END AS can_record,
            ${CANCEL_ASKED} AS cancel_asked, a.price_discrepancy_minor, a.unused_principal_owed_minor,
            a.status AS attempt_status, a.approved_ceiling_minor, a.approved_currency,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.actual_cost_minor END AS actual_cost_minor,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.actual_currency END AS actual_currency,
            CASE WHEN a.status = 'confirmed_purchased' AND a.evidence_ref IS NOT NULL AND a.purchased_at IS NOT NULL
              THEN a.purchased_at END AS purchased_at
     FROM procurement_preparation_tasks t
     LEFT JOIN orders o ON o.order_ref = t.order_ref
     LEFT JOIN custom_quote_checkout_bindings b ON b.order_id = o.id AND b.quote_revision = o.active_quote_revision
     LEFT JOIN procurement_purchase_attempts a ON a.id = (
       SELECT id FROM procurement_purchase_attempts WHERE task_id = t.id
       ORDER BY CASE WHEN status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased') THEN 0 ELSE 1 END,
         updated_at DESC, id DESC LIMIT 1
     )
     LEFT JOIN procurement_sources s ON s.id = COALESCE(a.source_id, (
       SELECT id FROM procurement_sources WHERE task_id = t.id AND status = 'verified_exact'
       ORDER BY is_primary DESC, created_at DESC, id DESC LIMIT 1
     )) AND s.task_id = t.id
     ${exact?.success ? "WHERE t.order_ref = ?" : ""}
     ORDER BY t.created_at DESC, t.id DESC LIMIT 50`,
  );
  const rows = await (exact?.success ? statement.bind(exact.data) : statement).all();
  return c.json({ items: rows.results }, 200);
});

// Panel plan 3.4. The contract terms, reviewed or not, and an end to them.
ownerCommerce.get("/checkout-terms", async (c) =>
  c.json({ terms: await readCheckoutTerms(c.env.SHOP_DB, c.get("principal")) }, 200, { "Cache-Control": "private, no-store" }));
for (const [path, act] of [["/checkout-terms", recordCheckoutTerms], ["/checkout-terms/end", endCheckoutTerms]] as const) {
  ownerCommerce.post(path, async (c) => {
    const r = await act(c.env.SHOP_DB, c.get("principal"), c.req.header(OPERATION_KEY_HEADER) ?? "", await jsonBody(c, 65_536), c.req.header("X-Step-Up-Receipt"));
    return r.outcome === "saved" ? c.json({ version: r.version }, 200, { "Cache-Control": "private, no-store" }) : fail(c, r.outcome);
  });
}

// Panel plan 4.1. What the owner bought, for how much and with which proof.
ownerCommerce.post("/custom-commerce/purchases/:ref", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!ref.success || !key.success) return fail(c, "invalid_request");
  const r = await recordPurchaseResult(c.env.SHOP_DB, c.get("principal"), ref.data, key.data, await jsonBody(c), c.req.header("X-Step-Up-Receipt"));
  return r.outcome === "saved" ? c.json(r.payload, 200, { "Cache-Control": "private, no-store" }) : fail(c, r.outcome);
});

ownerCommerce.get("/custom-commerce/payments", async (c) => {
  const requested = c.req.queries("record");
  const exact = requested?.length === 1 ? ownerQueueRecordRefSchema.safeParse(requested[0]) : undefined;
  if (requested !== undefined && !exact?.success) return fail(c, "invalid_request");
  // Only authoritative matched bank transactions contribute, never receipt
  // screenshots. Snapshot account/card, bank references and evidence are private.
  const statement = c.env.SHOP_DB.prepare(
    `SELECT p.order_ref, p.currency, p.exact_amount_tjs_minor AS due_minor, p.payment_state, p.expires_at,
            (SELECT SUM(t.amount_minor) FROM bank_reconciliation_transactions t
             WHERE t.instruction_id = p.id AND t.currency = p.currency) AS verified_minor,
            (SELECT MAX(t.received_at) FROM bank_reconciliation_transactions t
             WHERE t.instruction_id = p.id AND t.currency = p.currency) AS received_at
     FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref
     WHERE o.order_kind = 'custom_inquiry' AND p.screen_code = 'C07'
       ${exact?.success ? "AND p.order_ref = ?" : ""}
     ORDER BY p.issued_at DESC, p.id DESC LIMIT 50`,
  );
  const rows = await (exact?.success ? statement.bind(exact.data) : statement).all();
  return c.json({ items: rows.results }, 200);
});

// Panel plan 3.4: one payment with its receipts and bank entries in one read.
ownerCommerce.get("/custom-commerce/payments/:ref", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const found = ref.success ? await readOwnerPayment(c.env.SHOP_DB, ref.data) : null;
  return found === null ? fail(c, "not_found") : c.json(found, 200, { "Cache-Control": "private, no-store" });
});

// All money that goes back to buyers. Without the key that binds a buyer's own
// account no cancelled order can be paid back, so the panel says it plainly.
ownerCommerce.get("/custom-commerce/money-back", async (c) => {
  const [owed, cancelled] = await Promise.all([listOwedToBuyers(c.env.SHOP_DB), listCancelledToRefund(c.env.SHOP_DB)]);
  return c.json({ owed, cancelled, accounts_ready: refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY) !== null }, 200, { "Cache-Control": "private, no-store" });
});
ownerCommerce.post("/custom-commerce/money-back/:id", async (c) => {
  const id = owedId.safeParse(c.req.param("id"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!id.success || !key.success) return fail(c, "invalid_request");
  const r = await recordPayback(c.env.SHOP_DB, c.get("principal"), id.data, key.data, await jsonBody(c), c.req.header("X-Step-Up-Receipt"));
  return r.outcome === "saved" ? c.json(r.result, 200, { "Cache-Control": "private, no-store" }) : fail(c, r.outcome);
});

// A06.2: exact Custom instruction receipts; a customer attachment is not bank evidence.
ownerCommerce.get("/custom-commerce/payments/:ref/receipts", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  if (!ref.success) return fail(c, "invalid_request");
  const rows = await c.env.SHOP_DB.prepare(`SELECT r.id, r.revision, r.status, r.submitted_at, valid.id AS evidence_id,
      (SELECT reason_code FROM receipt_rejections j WHERE j.receipt_submission_id = r.id
       ORDER BY j.rejected_at DESC, j.id DESC LIMIT 1) AS reason_code
    FROM payment_instruction_receipts r JOIN payment_instructions p ON p.id = r.instruction_id
    JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = r.submitted_by
    LEFT JOIN evidence_objects valid ON valid.id = r.evidence_ref AND valid.kind = 'payment_receipt'
      AND valid.owner_kind = 'customer' AND valid.owner_ref = o.customer_id
      AND NOT ${quarantinedSql("evidence", "valid.id")}
    WHERE o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND p.screen_code = 'C07'
    ORDER BY r.submitted_at DESC, r.id DESC LIMIT 21`).bind(ref.data).all();
  c.header("Cache-Control", "private, no-store");
  return c.json({ receipts: rows.results.slice(0, 20), more: rows.results.length > 20 }, 200);
});

const rejectEvidenceBody = z.object({
  expected_revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  reason_code: z.enum(REJECTION_REASON_CODES),
}).strict();

ownerCommerce.post("/custom-commerce/payments/:ref/receipts/:id/reject", async (c) => {
  const principal = c.get("principal");
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const id = z.string().regex(/^prs_[a-zA-Z0-9_-]{10,60}$/).safeParse(c.req.param("id"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = rejectEvidenceBody.safeParse(await jsonBody(c));
  if (!ref.success || !id.success || !key.success || !body.success) return fail(c, "invalid_request");
  if (!(await panelApproval(c, "payment.reject_receipt", id.data, body.data))) return fail(c, "step_up_required");
  const sameCustomer = await c.env.SHOP_DB.prepare(`SELECT 1 FROM payment_instruction_receipts r
    JOIN payment_instructions p ON p.id = r.instruction_id
    JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = r.submitted_by
    WHERE r.id = ? AND o.order_ref = ? AND o.order_kind = 'custom_inquiry' AND p.screen_code = 'C07'`)
    .bind(id.data, ref.data).first();
  if (!sameCustomer) return fail(c, "not_found");
  const r = await rejectReceiptSubmission(c.env.SHOP_DB, principal, {
    receiptSubmissionId: id.data, expectedRevision: body.data.expected_revision,
    reasonCode: body.data.reason_code, operationKey: key.data,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") return c.json({
    receipt_id: r.receiptSubmissionId, proof_of_no_funds: r.proofOfNoFunds, cancelled: r.cancelled,
  }, 200);
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

const bankReconcileBody = z.object({
  expected_revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
  statement_evidence: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
  bank_reference: z.string().trim().min(4).max(120).regex(/^[A-Za-z0-9._ /:-]+$/),
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  received_at: z.string().datetime(),
  receiving_version: z.number().int().positive(), account_suffix: z.string().trim().min(4).max(4),
  actual_bank_entry_verified: z.literal(true),
  // The buyer's picture this entry answers, so that it stops waiting.
  receipt_id: z.string().regex(/^prs_[a-zA-Z0-9_-]{10,60}$/).optional(),
}).strict();

ownerCommerce.get("/custom-commerce/payments/:ref/bank-review", async (c) => {
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  if (!ref.success) return fail(c, "not_found");
  const instruction = await c.env.SHOP_DB.prepare(`SELECT p.id AS instruction_id, p.revision, p.receiving_method_version AS receiving_version,
      p.currency, p.issued_at, p.exact_amount_tjs_minor AS expected_minor, substr(p.snap_account_or_card,-4) AS account_suffix
    FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref
    WHERE p.order_ref = ? AND p.screen_code = 'C07' AND o.order_kind = 'custom_inquiry'`)
    .bind(ref.data).first();
  return c.json({ instruction }, 200, { "Cache-Control": "private, no-store" });
});

ownerCommerce.post("/custom-commerce/payments/:ref/bank-review", async (c) => {
  const p = c.get("principal");
  const ref = ownerQueueRecordRefSchema.safeParse(c.req.param("ref"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = bankReconcileBody.safeParse(await jsonBody(c));
  if (!ref.success || !key.success || !body.success) return fail(c, "invalid_request");
  const proof = c.req.header("X-Step-Up-Receipt");
  if (!proof) return fail(c, "step_up_required");
  const check = authorize(p,{action:"payment.reconcile_bank",resource:{type:"payment"},operationKey:key.data,expectedRevision:body.data.expected_revision});
  if (!check.allow) return fail(c,check.code);
  const match = await c.env.SHOP_DB.prepare(`SELECT p.id,p.receiving_method_id,p.receiving_method_version
    FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref
    WHERE p.order_ref = ? AND p.screen_code = 'C07' AND o.order_kind = 'custom_inquiry' AND p.receiving_method_version = ?
      AND substr(p.snap_account_or_card,-4) = ?`).bind(ref.data,body.data.receiving_version,body.data.account_suffix)
    .first<{id:string;receiving_method_id:string;receiving_method_version:number}>();
  if (!match) return fail(c, "state_conflict");
  const result = await reconcileActualBankReceipt(c.env.SHOP_DB,p,{
    instructionId:match.id,bankReference:body.data.bank_reference,amountMinor:body.data.amount_minor,currency:"TJS",
    receivedAt:body.data.received_at,operationKey:key.data,...(body.data.receipt_id ? {receiptSubmissionId:body.data.receipt_id} : {}),
    customBankProof:{evidenceRef:body.data.statement_evidence,orderRef:ref.data,receivingMethodId:match.receiving_method_id,receivingMethodVersion:match.receiving_method_version},
    ownerApproval:{receipt:proof,expectedRevision:body.data.expected_revision,body:body.data},
  });
  if (result.outcome === "applied" || result.outcome === "replayed") {
    // The bank fact and protected receipt postings have already committed
    // in one guarded operation; there is no second write or premature success.
    return c.json({ status:result.reconciliationStatus,
      total_received_minor:result.confirmedTotalMinor, due_minor:result.expectedDueMinor, shortfall_minor:result.shortfallMinor,
      excess_minor:result.excessMinor, paid_amount_verified:result.intentSettled, ledger_recorded:true,
      purchase_or_transfer_authorized:false }, 200, { "Cache-Control": "private, no-store" });
  }
  switch(result.outcome){
    case "invalid":return fail(c,"invalid_request");
    case "revoked":return fail(c,"unauthorized");
    case "key_reused":return fail(c,"operation_key_reused");
    case "conflict":return fail(c,"revision_conflict");
    case "currency_mismatch":case "held_ambiguous":case "duplicate_bank_reference":return fail(c,"state_conflict");
    default:return fail(c,result.outcome);
  }
});

ownerCommerce.get("/return-cases", async (c) => {
  const decision = authorize(c.get("principal"), { action: "order.read", resource: { type: "order" } });
  if (!decision.allow) return fail(c, decision.code);
  const view = c.req.query("view") ?? "active";
  if (view !== "active" && view !== "history") return fail(c, "invalid_request");
  const rawOffset = c.req.query("offset") ?? "0";
  if (!/^\d{1,3}$/.test(rawOffset)) return fail(c, "invalid_request");
  const offset = Number(rawOffset);
  if (offset % 20 !== 0 || offset > 980) return fail(c, "invalid_request");
  const result = await c.env.SHOP_DB.prepare(
    `SELECT k.id AS case_ref, k.order_ref, k.quantity, k.reason_code, k.custody_state,
            k.route, k.evidence_status, k.support_assisted, k.contract_kind,
            i.title_tj_snapshot AS title_tj, i.title_ru_snapshot AS title_ru, i.line_no,
            CASE WHEN k.status = 'refunded' AND (k.refund_transfer_evidence_ref IS NULL OR k.refunded_at IS NULL)
              THEN 'unknown_reconciling' ELSE k.status END AS status,
            CASE WHEN k.status = 'refunded' AND k.refund_transfer_evidence_ref IS NOT NULL
              AND k.refunded_at IS NOT NULL AND k.currency = 'TJS' THEN k.refunded_minor END AS verified_refunded_minor,
            CASE WHEN EXISTS (
              SELECT 1 FROM refund_intents r
               WHERE r.case_id = k.id AND r.customer_id = k.authorized_customer_ref AND r.contract_kind = 'custom_agency'
                AND r.entitlement_source = 'agency_12_3' AND k.contract_kind = 'custom_agency'
                AND o.order_kind = 'custom_inquiry'
            ) THEN 1 ELSE 0 END AS finance_link
     FROM return_cases k
     LEFT JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = k.authorized_customer_ref
     LEFT JOIN order_items i ON i.id = k.item_ref AND i.order_id = o.id AND i.customer_id = o.customer_id
     WHERE CASE WHEN ? = 'active' THEN k.status = 'active'
         OR (k.status = 'refunded' AND (k.refund_transfer_evidence_ref IS NULL OR k.refunded_at IS NULL))
       ELSE k.status = 'closed' OR (k.status = 'refunded' AND k.refund_transfer_evidence_ref IS NOT NULL AND k.refunded_at IS NOT NULL) END
     ORDER BY k.updated_at DESC, k.id DESC LIMIT 21 OFFSET ?`,
  ).bind(view, offset).all();
  return c.json({ items: result.results.slice(0, 20), next_offset: result.results.length > 20 && offset < 980 ? offset + 20 : null }, 200);
});

ownerCommerce.get("/custom-commerce/refunds", async (c) => {
  const refs = c.req.queries("record");
  const parsed = refs === undefined ? undefined : ownerQueueRecordRefSchema.safeParse(refs[0]);
  if (refs !== undefined && (refs.length !== 1 || !parsed?.success)) return fail(c, "invalid_request");
  const ref = parsed?.success ? parsed.data : null;
  // Refund approval alone is not a bank payout. An inconsistent terminal
  // record is presented as unknown until authoritative evidence is reconciled.
  const statement = c.env.SHOP_DB.prepare(
    `SELECT o.order_ref, r.currency, r.amount_minor,
            CASE WHEN r.status = 'verified_refund' AND r.transfer_evidence_ref IS NOT NULL
              THEN r.verified_at END AS verified_at,
            CASE WHEN r.status = 'verified_refund' AND (r.transfer_evidence_ref IS NULL OR r.verified_at IS NULL)
              THEN 'unknown_reconciling' ELSE r.status END AS status
     FROM refund_intents r JOIN return_cases k ON k.id = r.case_id AND k.authorized_customer_ref = r.customer_id
     JOIN orders o ON o.order_ref = k.order_ref AND o.customer_id = r.customer_id
     WHERE r.contract_kind = 'custom_agency' AND r.entitlement_source = 'agency_12_3'
       AND k.contract_kind = 'custom_agency' AND o.order_kind = 'custom_inquiry'
       ${ref === null ? "" : "AND r.id = ?"}
     ORDER BY r.created_at DESC, r.id DESC LIMIT 50`,
  );
  const rows = await (ref === null ? statement : statement.bind(ref)).all();
  return c.json({ items: rows.results }, 200);
});


ownerCommerce.get("/return-cases/:case/review",async(c)=>{
  const p=c.get("principal");if(!isOwner(p))return fail(c,"forbidden");
  const ref=returnCaseRef.safeParse(c.req.param("case"));if(!ref.success)return fail(c,"not_found");
  const caseReview=await readOwnerReturnReview(c.env.SHOP_DB,ref.data);
  if(!caseReview)return fail(c,"not_found");
  const payout=await readReviewedReturnRefund(c.env.SHOP_DB,ref.data,refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY));
  return c.json({case_review:{revision:caseReview.revision,status:caseReview.status,decision:caseReview.decision},...payout},200,{"Cache-Control":"private, no-store"});
});
ownerCommerce.post("/return-cases/:case/review",async(c)=>{
  const p=c.get("principal");
  const ref=returnCaseRef.safeParse(c.req.param("case")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!ref.success||!key.success)return fail(c,"invalid_request");
  const r=await saveOwnerReturnReview(c.env.SHOP_DB,p,ref.data,key.data,await jsonBody(c));
  if(r.outcome!=="saved")return fail(c,r.outcome);
  return c.json({revision:r.revision,decision:r.decision},200,{"Cache-Control":"private, no-store"});
});
ownerCommerce.post("/return-cases/:case/refund-approval",async(c)=>{
  const ref=returnCaseRef.safeParse(c.req.param("case")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!ref.success||!key.success)return fail(c,"invalid_request");
  const r=await approveReviewedReturnRefund(c.env.SHOP_DB,c.get("principal"),ref.data,key.data,await jsonBody(c),c.req.header("X-Step-Up-Receipt"),refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY));
  if(r.outcome!=="saved")return fail(c,r.outcome);
  return c.json(r.result,200,{"Cache-Control":"private, no-store"});
});
ownerCommerce.post("/return-cases/:case/refunds/:intent/transfer",async(c)=>{
  const ref=returnCaseRef.safeParse(c.req.param("case")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const intent=z.string().regex(/^rfnd_[A-Za-z0-9_-]{12,64}$/).safeParse(c.req.param("intent"));
  if(!ref.success||!key.success||!intent.success)return fail(c,"invalid_request");
  const r=await recordReviewedRefundTransfer(c.env.SHOP_DB,c.get("principal"),ref.data,intent.data,key.data,await jsonBody(c),c.req.header("X-Step-Up-Receipt"),refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY));
  if(r.outcome!=="saved")return fail(c,r.outcome);
  return c.json(r.result,200,{"Cache-Control":"private, no-store"});
});

ownerCommerce.post("/return-cases/:case/refund-destination-review",async(c)=>{
  const ref=returnCaseRef.safeParse(c.req.param("case")),key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if(!ref.success||!key.success)return fail(c,"invalid_request");
  const body=await jsonBody(c);
  if(!(await panelApproval(c,"refunds.destination_review",ref.data,body)))return fail(c,"step_up_required");
  const r=await certifyOwnerRefundDestination(c.env.SHOP_DB,c.get("principal"),ref.data,key.data,body,refundProofKey(c.env.SHOP_REFUND_DESTINATION_HMAC_KEY));
  if(r.outcome!=="saved")return fail(c,r.outcome);
  return c.json({revision:r.revision},200,{"Cache-Control":"private, no-store"});
});
