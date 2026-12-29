// Panel plan, task 3.4 (PLAN S08.02b, S08.03a). Money the Shop holds and owes to
// a buyer beside a cancelled order: a payment above the sum, or what was left
// after the purchase. The owner sends it in the bank and records it here once,
// with the bank's proof. Nothing here moves money.
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { isOwner } from "../auth/owner-guard";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import type { DependentInsert } from "../db";
import { prefixedHexId } from "../lib/ids";
import { customerNoticeSource } from "../notifications/sources";
import { runStepUpCreate, storedResult } from "../operations";

export const RECORD_PAYBACK = "refund.record_payback";

// One debt is one row; it leaves the list when its payback is recorded.
export const OWED_TO_BUYERS = `
  SELECT e.id, 'extra_payment' AS kind, p.order_ref, e.excess_minor AS amount_minor, e.created_at AS since
  FROM excess_refund_liabilities e JOIN payment_instructions p ON p.id = e.instruction_id AND p.screen_code = 'C07'
  JOIN orders o ON o.order_ref = p.order_ref AND o.order_kind = 'custom_inquiry'
  WHERE e.status = 'pending_manual_refund' AND e.currency = 'TJS'
  UNION ALL
  SELECT a.id, 'unused_principal', t.order_ref, a.unused_principal_owed_minor, a.purchased_at
  FROM procurement_purchase_attempts a JOIN procurement_preparation_tasks t ON t.id = a.task_id AND t.contract_kind = 'custom_agency'
  JOIN orders o ON o.order_ref = t.order_ref AND o.order_kind = 'custom_inquiry'
  WHERE a.status = 'confirmed_purchased' AND a.unused_principal_owed_minor > 0
    AND NOT EXISTS (SELECT 1 FROM buyer_paybacks b WHERE b.source_ref = a.id)`;

export interface OwedToBuyer { id: string; kind: "extra_payment" | "unused_principal"; order_ref: string; amount_minor: number; since: string }

export async function listOwedToBuyers(db: D1Database): Promise<OwedToBuyer[]> {
  return (await db.prepare(`SELECT * FROM (${OWED_TO_BUYERS}) ORDER BY since ASC, id ASC LIMIT 50`).all<OwedToBuyer>()).results;
}

// Buyers who cancelled before the purchase and are owed their money, with the one
// step that is next: the buyer names an account, the owner checks it, approves
// the exact sum, sends it in the bank and records it.
export async function listCancelledToRefund(db: D1Database) {
  return (await db.prepare(`SELECT k.id AS case_ref, k.order_ref, k.created_at AS since,
      COALESCE(r.amount_minor, x.amount_minor, (SELECT SUM(CASE WHEN t.is_late = 1 THEN t.amount_minor ELSE t.applied_to_intent_minor END)
        FROM payment_instructions p JOIN bank_reconciliation_transactions t ON t.instruction_id = p.id WHERE p.order_ref = k.order_ref)) AS amount_minor,
      CASE WHEN r.id IS NOT NULL THEN 'transfer' WHEN x.destination_status = 'approved' THEN 'approve'
        WHEN x.destination_status = 'pending_review' THEN 'check' ELSE 'account' END AS step
    FROM return_cases k LEFT JOIN owner_reviewed_refund_bindings b ON b.case_id = k.id LEFT JOIN refund_intents r ON r.id = b.intent_id
    LEFT JOIN owner_pre_purchase_return_refund_basis x ON x.case_id = k.id
    WHERE k.status = 'active' AND k.route = 'pre_purchase_cancellation' AND k.contract_kind = 'custom_agency'
      AND EXISTS (SELECT 1 FROM payment_instructions p JOIN bank_reconciliation_transactions t ON t.instruction_id = p.id WHERE p.order_ref = k.order_ref)
    ORDER BY k.created_at ASC, k.id ASC LIMIT 50`).all()).results;
}

export const owedId = z.string().regex(/^(erl|ppa)_[A-Za-z0-9_-]{6,60}$/);
const paybackBody = z.object({
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  account_suffix: z.string().regex(/^[A-Za-z0-9]{4}$/),
  bank_reference: z.string().trim().min(4).max(120).regex(/^[A-Za-z0-9._ /:-]+$/),
  paid_at: z.string().datetime(), evidence_ref: z.string().regex(/^ev_[A-Za-z0-9_-]{22}$/),
  confirmed_actual_outgoing_bank_transfer: z.literal(true),
}).strict();

export interface PaybackResult { id: string; order_ref: string; amount_minor: number }
type Outcome = { outcome: "saved"; result: PaybackResult } | {
  outcome: "invalid_request" | "forbidden" | "not_found" | "state_conflict" | "revision_conflict" | "step_up_required" | "unauthorized" | "operation_key_reused" | "paused";
};

export async function recordPayback(db: D1Database, p: Principal, id: string, key: string, raw: unknown, receipt: string | undefined): Promise<Outcome> {
  const parsed = paybackBody.safeParse(raw);
  if (!parsed.success || !operationKeySchema.safeParse(key).success) return { outcome: "invalid_request" };
  if (!isOwner(p)) return { outcome: "forbidden" };
  if (!receipt || p.credentialId === null) return { outcome: "step_up_required" };
  const auth = authorize(p, { action: RECORD_PAYBACK, resource: { type: "refund" }, operationKey: key });
  if (!auth.allow) return { outcome: auth.code === "not_found" ? "not_found" : "forbidden" };
  const v = parsed.data;
  // A repeated request finds its first result even though the debt is closed.
  const debt = await db.prepare(`SELECT * FROM (${OWED_TO_BUYERS} UNION ALL
      SELECT source_ref, kind, order_ref, amount_minor, created_at FROM buyer_paybacks WHERE last_operation_key = ?) WHERE id = ?`)
    .bind(key, id).first<OwedToBuyer>();
  if (debt === null) return { outcome: "not_found" };
  if (debt.amount_minor !== v.amount_minor) return { outcome: "state_conflict" };

  const paybackId = prefixedHexId("bpb");
  const result: PaybackResult = { id: paybackId, order_ref: debt.order_ref, amount_minor: debt.amount_minor };
  const book = (category: "cash" | "refund_liability" | "agency_principal_liability"): DependentInsert => ({
    table: "ledger_entries", values: {
      id: prefixedHexId("led"), posting_key: `payback_${category}_${paybackId}`, journal_group: `payback_${paybackId}`, direction: "custom_agency",
      source_kind: "refund_transfer", source_ref: paybackId, category, accounting_effect: "decrease", signed_amount_minor: -debt.amount_minor,
      currency: "TJS", entry_kind: "original", is_cash_movement: category === "cash" ? 1 : 0, order_id: debt.order_ref, evidence_ref: v.evidence_ref,
      actor_ref: p.ref, effective_at: v.paid_at, revision: 1, last_operation_key: key,
    },
  });
  try {
    const saved = await runStepUpCreate(db, {
      table: "buyer_paybacks", id: paybackId, resourceType: "refunds", credentialId: p.credentialId, stepUpReceiptId: receipt,
      operation: { key, actor: actorLabel(p), action: RECORD_PAYBACK }, approval: { target: id, body: v },
      values: { kind: debt.kind, source_ref: id, order_ref: debt.order_ref, amount_minor: debt.amount_minor, account_suffix: v.account_suffix,
        bank_reference: v.bank_reference, evidence_ref: v.evidence_ref, paid_at: v.paid_at, recorded_by: p.ref },
      rows: [book("cash"), book(debt.kind === "extra_payment" ? "refund_liability" : "agency_principal_liability")],
      events: [customerNoticeSource("refund_completed")], audit: { amount_minor: debt.amount_minor, status: debt.kind }, result,
    });
    if (saved.outcome === "applied" || saved.outcome === "replayed") return { outcome: "saved", result: storedResult(saved, (x) => x as PaybackResult) ?? result };
    if (saved.outcome === "revoked") return { outcome: "unauthorized" };
    if (saved.outcome === "key_reused") return { outcome: "operation_key_reused" };
    return { outcome: saved.outcome === "conflict" ? "revision_conflict" : saved.outcome };
  } catch (err) {
    if (err instanceof Error && /buyer_payback_exact|UNIQUE constraint failed: buyer_paybacks/.test(err.message)) return { outcome: "state_conflict" };
    throw err;
  }
}
