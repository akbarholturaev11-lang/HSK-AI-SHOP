// Panel plan, task 3.4. One payment as the owner checks it: what was asked, what
// the bank has already confirmed, what is still missing and the buyer's pictures.
// One read, so the screen opens at once.
import { quarantinedSql } from "../recovery/gates";

export interface OwnerPayment {
  order_ref: string; title: string | null; instruction_id: string; revision: number; receiving_version: number; account_suffix: string;
  bank_name: string; due_minor: number; payment_state: string; issued_at: string; expires_at: string;
  // Protected for the order; above the sum; still missing; a refund is approved.
  received_minor: number; extra_minor: number; remaining_minor: number; refund_approved: boolean;
}

export async function readOwnerPayment(db: D1Database, ref: string) {
  const payment = await db.prepare(`SELECT p.order_ref, COALESCE(i.title_tj_snapshot, i.title_ru_snapshot, i.inquiry_description) AS title,
      p.id AS instruction_id, p.revision, p.receiving_method_version AS receiving_version, substr(p.snap_account_or_card, -4) AS account_suffix,
      p.snap_bank_name AS bank_name, p.exact_amount_tjs_minor AS due_minor, p.payment_state, p.issued_at, p.expires_at,
      COALESCE(SUM(CASE WHEN t.is_late = 1 THEN t.amount_minor ELSE t.applied_to_intent_minor END), 0) AS received_minor,
      COALESCE(SUM(t.excess_minor), 0) AS extra_minor,
      max(0, p.exact_amount_tjs_minor - COALESCE(SUM(t.applied_to_intent_minor), 0)) AS remaining_minor,
      EXISTS (SELECT 1 FROM owner_reviewed_refund_bindings b WHERE b.order_id = o.id) AS refund_approved
    FROM payment_instructions p JOIN orders o ON o.order_ref = p.order_ref AND o.order_kind = 'custom_inquiry'
    LEFT JOIN order_items i ON i.order_id = o.id AND i.line_no = 1
    LEFT JOIN bank_reconciliation_transactions t ON t.instruction_id = p.id
    WHERE p.order_ref = ? AND p.screen_code = 'C07' GROUP BY p.id`).bind(ref).first<Omit<OwnerPayment, "refund_approved"> & { refund_approved: number }>();
  if (payment === null) return null;
  const [receipts, entries] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT r.id, r.revision, r.status, r.submitted_at, valid.id AS evidence_id, valid.content_type,
        (SELECT reason_code FROM receipt_rejections j WHERE j.receipt_submission_id = r.id ORDER BY j.rejected_at DESC, j.id DESC LIMIT 1) AS reason_code
      FROM payment_instruction_receipts r JOIN payment_instructions p ON p.id = r.instruction_id
      JOIN orders o ON o.order_ref = p.order_ref AND o.customer_id = r.submitted_by
      LEFT JOIN evidence_objects valid ON valid.id = r.evidence_ref AND valid.kind = 'payment_receipt' AND valid.owner_kind = 'customer'
        AND valid.owner_ref = o.customer_id AND NOT ${quarantinedSql("evidence", "valid.id")}
      WHERE r.instruction_id = ? ORDER BY r.submitted_at DESC, r.id DESC LIMIT 20`).bind(payment.instruction_id),
    db.prepare(`SELECT amount_minor, received_at, reconciliation_status AS status FROM bank_reconciliation_transactions
      WHERE instruction_id = ? ORDER BY received_at DESC, id DESC LIMIT 20`).bind(payment.instruction_id),
  ]);
  return { payment: { ...payment, refund_approved: payment.refund_approved === 1 }, receipts: receipts?.results ?? [], entries: entries?.results ?? [] };
}
