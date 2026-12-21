// Canonical append-only rows for an actual bank receipt. The caller must
// commit them with its bank transaction, audit and protected receipt anchor.
import type { DependentInsert } from "../db";

interface ReceiptFact {
  id: string;
  amount_minor: number;
  applied_to_intent_minor: number;
  excess_minor: number;
  is_late: number;
  currency: string;
}
export function matchedReceiptPostings(
  tx: ReceiptFact, orderRef: string, kind: "salam" | "custom_agency",
  evidence: string, actor: string, at: string, key: string,
) {
  const id = () => `led_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const cashEntryId = id();
  const liabilityAmount = tx.is_late === 1 ? tx.amount_minor : tx.applied_to_intent_minor;
  const excessEntryId = tx.excess_minor > 0 ? id() : null;
  // If the entire later deposit is excess, the existing non-null "liability"
  // link points at that one genuine refund liability. No zero/double posting.
  const liabilityEntryId = liabilityAmount > 0 ? id() : excessEntryId;
  if (!liabilityEntryId || liabilityAmount + tx.excess_minor !== tx.amount_minor) {
    throw new Error("matched receipt must be fully allocated to protected liabilities");
  }
  const book = (entryId: string, suffix: string, source: string, category: string, minor: number, cash = 0): DependentInsert => ({
    table: "ledger_entries", values: {
      id: entryId, posting_key: `commit_${suffix}_${tx.id}`, journal_group: `jgrp_${tx.id}`,
      direction: kind === "salam" ? "china_catalog" : "custom_agency", source_kind: source,
      source_ref: tx.id, category, accounting_effect: "increase", signed_amount_minor: minor, currency: tx.currency,
      entry_kind: "original", is_cash_movement: cash, order_id: orderRef, evidence_ref: evidence,
      actor_ref: actor, effective_at: at, revision: 1, last_operation_key: key,
    },
  });
  const rows = [book(cashEntryId, "cash", "bank_receipt", "cash", tx.amount_minor, 1)];
  if (liabilityAmount > 0) rows.push(book(liabilityEntryId, "liab", kind === "salam" ? "customer_advance" : "agency_principal",
    kind === "salam" ? "customer_advance_liability" : "agency_principal_liability", liabilityAmount));
  if (excessEntryId) rows.push(book(excessEntryId, "excess", "bank_receipt", "refund_liability", tx.excess_minor));
  return { cashEntryId, liabilityEntryId, excessEntryId, rows };
}
