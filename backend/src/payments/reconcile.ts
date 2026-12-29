// Step 10.7. Owner-only A06.2 actual bank evidence reconciliation
// (PLAN S08.02a, S08.02b; Actual funds verification).
//
// Invariants enforced:
// - Only the owner verifies actual bank funds, rejects evidence, flags
//   ambiguous claims, or settles excess refund liabilities.
// - A screenshot alone NEVER confirms payment, forms Salam, or authorizes
//   procurement.
// - Unique bank_reference guarantees ONE actual bank transaction NEVER settles
//   two intents and duplicate evidence NEVER increases the confirmed total.
// - Shortfall (e.g. 70 verified vs 100 due) preserves 70 with a 30 difference
//   and NEVER forms a Salam debt on the unpaid 30; supplemental funds settle
//   only under explicit supplementalApproved (qualified-reviewed Salam
//   completion/reformation or effective Custom authorization).
// - Excess (e.g. 110 verified vs 100 due) records excess 10 separately as a
//   manual refund liability (NEVER revenue, NEVER wallet balance).
// - Late verified funds are preserved as protected liability (never discarded
//   or auto-forfeited, never auto-forming Salam).
// - Rejecting a screenshot records reason + actor/time + TJ/RU resubmission
//   guidance, is NOT proof of no funds, NOT automatic cancellation, and NOT
//   authority to purchase; a later bank confirmation still reconciles cleanly.
// - Ambiguous multi-intent claims stay held in reconciliation with
//   repeat_payment_demanded = 0.

import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { payloadHash as stepUpPayloadHash } from "../auth/operator";
import { quarantinedSql } from "../recovery/gates";
import type { Principal } from "../auth/policy";
import { journalEntry, type DependentInsert } from "../db";
import { runCreate, runUpdate, storedResult, type OutboxEvent } from "../operations";
import { customerNoticeSource } from "../notifications/sources";
import { matchedReceiptPostings } from "./receipt-postings";
import { preparePurchase } from "../procurement/paid-order";

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export const REJECTION_REASON_CODES = [
  "unreadable_image",
  "amount_mismatch",
  "wrong_account",
  "missing_reference",
  "duplicate_screenshot",
  "not_found_in_bank_yet",
] as const;

export type RejectionReasonCode = (typeof REJECTION_REASON_CODES)[number];

export type ReconciliationStatus =
  | "exact"
  | "partial_shortfall"
  | "excess_overpaid"
  | "late_preserved";

export type SupportedCurrency = "TJS" | "CNY" | "USD";

// Strictly TJ and RU localized resubmission guidance (zero Uzbek characters).
export const DEFAULT_RESUBMISSION_GUIDANCE: Record<
  RejectionReasonCode,
  { tj: string; ru: string }
> = {
  unreadable_image: {
    tj: "Акси расид хонда намешавад. Лутфан акси равшантар бо рақами транзаксия фиристед. Ин бекоркунии фармоиш нест.",
    ru: "Фото чека нечитаемо. Отправьте более чёткий снимок с номером транзакции. Это не отмена заказа.",
  },
  amount_mismatch: {
    tj: "Маблағ дар расид бо маблағи интизоршаванда мувофиқ нест. Лутфан расиди дурустро фиристед ё санҷиши соҳибро интизор шавед.",
    ru: "Сумма в чеке не совпадает с ожидаемой. Отправьте корректный чек или дождитесь банковской сверки владельца.",
  },
  wrong_account: {
    tj: "Реквизитҳои гиранда дар расид мувофиқ нестанд. Лутфан расиди интиқол ба реквизитҳои фармоишро фиристед.",
    ru: "Реквизиты получателя в чеке не совпадают. Отправьте чек перевода на реквизиты из инструкции.",
  },
  missing_reference: {
    tj: "Дар расид рақами ягонаи амалиёти бонкӣ дида намешавад. Лутфан расиди пурраро бо рақами интиқол фиристед.",
    ru: "В чеке отсутствует уникальный номер банковской операции. Отправьте полный чек с номером перевода.",
  },
  duplicate_screenshot: {
    tj: "Ин акси расид аллакай истифода шудааст. Пардохти такрорӣ талаб карда намешавад — санҷиши бонкӣ идома дорад.",
    ru: "Этот снимок чека уже использовался. Повторная оплата не требуется — идёт банковская сверка.",
  },
  not_found_in_bank_yet: {
    tj: "Интиқол ҳанӯз дар баёнияи бонкӣ наомадааст. Ин исботи набудани маблағ ё бекоркунии фармоиш нест; метавонед расиди дақиқтар фиристед.",
    ru: "Перевод ещё не отобразился в банковской выписке. Это не доказательство отсутствия средств и не отмена заказа; можно отправить уточнённый чек.",
  },
};

export interface ReconcileBankReceiptInput {
  instructionId: string;
  bankReference: string;
  currency: SupportedCurrency;
  amountMinor: number;
  receivedAt: string;
  receiptSubmissionId?: string | null;
  supplementalApproved?: boolean;
  /** Owner matches the verified bank entry against the immutable C07 destination. */
  customBankProof?: { evidenceRef: string; orderRef: string; receivingMethodId: string; receivingMethodVersion: number };
  /** Native passkey approval of the exact operator browser request. */
  ownerApproval?: { receipt: string; body: Readonly<Record<string, unknown>>; expectedRevision: number };
  operationKey: string;
}

export type ReconcileBankReceiptResult =
  | {
      outcome: "applied" | "replayed";
      txId: string;
      instructionId: string;
      reconciliationStatus: ReconciliationStatus;
      expectedDueMinor: number;
      confirmedTotalMinor: number;
      appliedToIntentMinor: number;
      shortfallMinor: number;
      excessMinor: number;
      excessLiabilityId: string | null;
      isLate: boolean;
      intentSettled: boolean;
      salamFormed: false;
      procurementAuthorized: false;
    }
  | { outcome: "duplicate_bank_reference"; existingInstructionId: string; existingTxId: string }
  | { outcome: "held_ambiguous"; ambiguityId: string }
  | { outcome: "currency_mismatch"; expectedCurrency: string }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" | "step_up_required" };

export interface RejectReceiptInput {
  receiptSubmissionId: string;
  expectedRevision?: number;
  reasonCode: RejectionReasonCode;
  resubmissionGuidanceTj?: string;
  resubmissionGuidanceRu?: string;
  operationKey: string;
}

export type RejectReceiptResult =
  | {
      outcome: "applied" | "replayed";
      rejectionId: string;
      receiptSubmissionId: string;
      instructionId: string;
      reasonCode: RejectionReasonCode;
      resubmissionGuidanceTj: string;
      resubmissionGuidanceRu: string;
      cancelled: false;
      proofOfNoFunds: false;
      procurementAuthorized: false;
    }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

export interface FlagAmbiguousInput {
  bankReference: string;
  currency: SupportedCurrency;
  amountMinor: number;
  claimingInstructionIds: string[];
  operationKey: string;
}

export type FlagAmbiguousResult =
  | {
      outcome: "applied" | "replayed";
      ambiguityId: string;
      bankReference: string;
      claimingInstructionIds: string[];
      repeatPaymentDemanded: false;
    }
  | { outcome: "already_reconciled"; existingInstructionId: string }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "key_reused" };

export interface SettleExcessRefundInput {
  liabilityId: string;
  refundEvidenceRef: string;
  expectedRevision: number;
  operationKey: string;
}

export type SettleExcessRefundResult =
  | { outcome: "applied" | "replayed"; liabilityId: string; revision: number }
  | { outcome: "not_found" }
  | { outcome: "already_settled" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

export interface BankTxRow {
  id: string;
  bank_reference: string;
  bank_evidence_ref: string | null;
  instruction_id: string;
  receipt_submission_id: string | null;
  currency: string;
  amount_minor: number;
  applied_to_intent_minor: number;
  shortfall_minor: number;
  excess_minor: number;
  is_late: number;
  supplemental_approved: number;
  reconciliation_status: ReconciliationStatus;
  received_at: string;
  verified_by: string;
  verified_at: string;
}

export interface ExcessLiabilityRow {
  id: string;
  bank_tx_id: string;
  instruction_id: string;
  currency: string;
  excess_minor: number;
  status: "pending_manual_refund" | "refunded_manually";
  refund_evidence_ref: string | null;
  settled_by: string | null;
  settled_at: string | null;
  revision: number;
}

export interface ReceiptRejectionRow {
  id: string;
  receipt_submission_id: string;
  instruction_id: string;
  reason_code: RejectionReasonCode;
  resubmission_guidance_tj: string;
  resubmission_guidance_ru: string;
  rejected_by: string;
  rejected_at: string;
}

export interface AmbiguityRow {
  id: string;
  bank_reference: string;
  currency: string;
  amount_minor: number;
  claiming_instruction_ids_json: string;
  status: "held_ambiguous" | "resolved_to_single_intent" | "refunded_unmatched";
  repeat_payment_demanded: number;
  flagged_by: string;
  flagged_at: string;
}

export interface InstructionReconciliationSummary {
  instructionId: string;
  orderRef: string;
  intentionId: string;
  currency: string;
  expectedDueMinor: number;
  paymentState: string;
  salamFormed: boolean;
  procurementAuthorized: boolean;
  confirmedTotalMinor: number;
  appliedTotalMinor: number;
  shortfallMinor: number;
  excessTotalMinor: number;
  pendingExcessRefundMinor: number;
  hasLateVerifiedFunds: boolean;
  receivingSnapshot: {
    methodId: string;
    version: number;
    bankName: string;
    recipientName: string;
    accountOrCard: string;
  };
  transactions: BankTxRow[];
  excessLiabilities: ExcessLiabilityRow[];
  rejections: ReceiptRejectionRow[];
  ambiguities: AmbiguityRow[];
}

interface InstructionRow {
  id: string;
  screen_code: "C06" | "C07";
  revision: number;
  issued_at: string;
  order_ref: string;
  intention_id: string;
  receiving_method_id: string;
  receiving_method_version: number;
  snap_bank_name: string;
  snap_recipient_name: string;
  snap_account_or_card: string;
  exact_amount_tjs_minor: number;
  currency: string;
  expires_at: string;
  payment_state: string;
  salam_formed: number;
  procurement_authorized: number;
  custom_quote_id: string | null;
}

function isValidIso(s: string): boolean {
  return typeof s === "string" && s.length >= 10 && !Number.isNaN(Date.parse(s));
}

function isPositiveSafeInt(n: number): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

/**
 * Owner-only matching of a unique actual bank transfer to a payment instruction.
 * Enforces unique bank_reference, currency match, partial shortfall preservation,
 * separate excess refund liability, and late receipt preservation.
 */
export async function reconcileActualBankReceipt(
  db: D1Database,
  principal: Principal,
  input: ReconcileBankReceiptInput,
): Promise<ReconcileBankReceiptResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  const bankRef = input.bankReference.trim();
  if (bankRef.length < 4 || bankRef.length > 120) {
    return { outcome: "invalid", reason: "invalid_bank_reference" };
  }
  if (!isPositiveSafeInt(input.amountMinor)) {
    return { outcome: "invalid", reason: "invalid_amount_minor" };
  }
  if (!isValidIso(input.receivedAt)) {
    return { outcome: "invalid", reason: "invalid_received_at" };
  }

  const inst = await db
    .prepare("SELECT * FROM payment_instructions WHERE id = ?")
    .bind(input.instructionId)
    .first<InstructionRow>();
  if (!inst) return { outcome: "not_found" };

  if (input.currency !== inst.currency) {
    return { outcome: "currency_mismatch", expectedCurrency: inst.currency };
  }

  const custom = inst.screen_code === "C07";
  const proof = input.customBankProof;
  const approval = input.ownerApproval;
  if (approval && !custom) return {outcome:"forbidden"};
  const exactApprovalHash = approval ? await stepUpPayloadHash("payment.reconcile_bank",inst.id,approval.body) : null;
  if (custom) {
    if (principal.credentialId === null) return { outcome: "forbidden" };
    if (!proof || proof.orderRef !== inst.order_ref || proof.receivingMethodId !== inst.receiving_method_id ||
        proof.receivingMethodVersion !== inst.receiving_method_version) {
      return { outcome: "invalid", reason: "bank_proof_destination_or_order_mismatch" };
    }
    if (Date.parse(input.receivedAt) > Date.now()) {
      return { outcome: "invalid", reason: "bank_transfer_not_yet_received" };
    }
    if (Date.parse(input.receivedAt) < Date.parse(inst.issued_at)) {
      return { outcome: "invalid", reason: "transfer_predates_instruction_review_required" };
    }
    const evidence = await db.prepare(`
      SELECT 1 AS ok FROM evidence_objects
      WHERE id = ? AND owner_kind = 'owner' AND owner_ref = ? AND kind = 'payment_receipt'
        AND NOT ${quarantinedSql("evidence","evidence_objects.id")}
    `).bind(proof.evidenceRef, principal.ref).first();
    if (!evidence) return { outcome: "invalid", reason: "owner_bank_proof_required" };
  }

  const heldAmbiguity = await db
    .prepare(
      "SELECT id FROM reconciliation_ambiguities WHERE bank_reference = ? AND status = 'held_ambiguous'",
    )
    .bind(bankRef)
    .first<{ id: string }>();
  if (heldAmbiguity) {
    return { outcome: "held_ambiguous", ambiguityId: heldAmbiguity.id };
  }

  const existingTx = await db
    .prepare("SELECT * FROM bank_reconciliation_transactions WHERE bank_reference = ?")
    .bind(bankRef)
    .first<BankTxRow & { last_operation_key: string }>();

  if (existingTx) {
    if (
      existingTx.last_operation_key === input.operationKey &&
      existingTx.instruction_id === input.instructionId
    ) {
      if (custom) {
        if (existingTx.amount_minor !== input.amountMinor || existingTx.currency !== input.currency ||
            existingTx.received_at !== input.receivedAt || existingTx.bank_evidence_ref !== proof?.evidenceRef ||
            existingTx.receipt_submission_id !== (input.receiptSubmissionId ?? null) ||
            existingTx.supplemental_approved !== Number(Boolean(input.supplementalApproved)) ||
            existingTx.verified_by !== principal.ref) return { outcome: "key_reused" };
        const journal = await db.prepare("SELECT result, payload_hash FROM operation_journal WHERE operation_key = ?")
          .bind(input.operationKey).first<{ result: string; payload_hash: string }>();
        if (!journal) return { outcome: "conflict" };
        if (approval && !await db.prepare(`SELECT 1 FROM payment_receipt_commits WHERE bank_tx_id = ? AND funds_protected = 1`)
          .bind(existingTx.id).first()) return { outcome: "conflict" };
        if (exactApprovalHash && exactApprovalHash !== journal.payload_hash) return { outcome: "key_reused" };
        const result = JSON.parse(journal.result) as Omit<
          Extract<ReconcileBankReceiptResult, { outcome: "applied" | "replayed" }>,
          "outcome" | "salamFormed" | "procurementAuthorized"
        >;
        return { ...result, outcome: "replayed", salamFormed: false, procurementAuthorized: false };
      }
      const priorSum = await db
        .prepare(
          "SELECT COALESCE(SUM(amount_minor), 0) AS total FROM bank_reconciliation_transactions WHERE instruction_id = ?",
        )
        .bind(input.instructionId)
        .first<{ total: number }>();
      const erl = await db
        .prepare("SELECT id FROM excess_refund_liabilities WHERE bank_tx_id = ?")
        .bind(existingTx.id)
        .first<{ id: string }>();
      return {
        outcome: "replayed",
        txId: existingTx.id,
        instructionId: existingTx.instruction_id,
        reconciliationStatus: existingTx.reconciliation_status,
        expectedDueMinor: inst.exact_amount_tjs_minor,
        confirmedTotalMinor: Number(priorSum?.total ?? existingTx.amount_minor),
        appliedToIntentMinor: existingTx.applied_to_intent_minor,
        shortfallMinor: existingTx.shortfall_minor,
        excessMinor: existingTx.excess_minor,
        excessLiabilityId: erl?.id ?? null,
        isLate: existingTx.is_late === 1,
        intentSettled: inst.payment_state === "verified_paid",
        salamFormed: false,
        procurementAuthorized: false,
      };
    }
    return {
      outcome: "duplicate_bank_reference",
      existingInstructionId: existingTx.instruction_id,
      existingTxId: existingTx.id,
    };
  }

  if (approval && approval.expectedRevision !== inst.revision) return { outcome: "conflict" };
  let submissionId: string | null = null;
  if (input.receiptSubmissionId) {
    const sub = await db
      .prepare("SELECT id, instruction_id FROM payment_instruction_receipts WHERE id = ?")
      .bind(input.receiptSubmissionId)
      .first<{ id: string; instruction_id: string }>();
    if (!sub || sub.instruction_id !== input.instructionId) {
      return { outcome: "invalid", reason: "receipt_submission_mismatch" };
    }
    submissionId = sub.id;
  }

  const agg = await db
    .prepare(
      `SELECT COALESCE(SUM(amount_minor), 0) AS confirmed_total,
              COALESCE(SUM(applied_to_intent_minor), 0) AS applied_total
         FROM bank_reconciliation_transactions
        WHERE instruction_id = ?`,
    )
    .bind(input.instructionId)
    .first<{ confirmed_total: number; applied_total: number }>();

  const priorConfirmedMinor = Number(agg?.confirmed_total ?? 0);
  const priorAppliedMinor = Number(agg?.applied_total ?? 0);
  const remainingDueBefore = Math.max(0, inst.exact_amount_tjs_minor - priorAppliedMinor);

  // S08.02b. When the order has its whole sum, or its money is already on the
  // way back to the buyer, everything that still comes is owed to the buyer.
  const closed = custom && (remainingDueBefore === 0 || await db.prepare(`SELECT 1 FROM orders o
    JOIN owner_reviewed_refund_bindings b ON b.order_id = o.id WHERE o.order_ref = ?`).bind(inst.order_ref).first() !== null);
  const isLate = !closed && (
    inst.payment_state === "expired_unpaid" ||
    (custom ? Date.parse(input.receivedAt) >= Date.parse(inst.expires_at)
      : Date.parse(input.receivedAt) > Date.parse(inst.expires_at)));

  const appliedToIntentMinor = isLate || closed
    ? 0
    : Math.min(input.amountMinor, remainingDueBefore);
  const shortfallMinor = closed ? 0 : isLate
    ? remainingDueBefore
    : Math.max(0, remainingDueBefore - appliedToIntentMinor);
  const excessMinor = isLate
    ? 0
    : Math.max(0, input.amountMinor - appliedToIntentMinor);
  const newConfirmedTotalMinor = priorConfirmedMinor + input.amountMinor;
  if (!Number.isSafeInteger(newConfirmedTotalMinor)) return { outcome: "invalid", reason: "invalid_confirmed_total" };

  let reconciliationStatus: ReconciliationStatus;
  if (isLate) reconciliationStatus = "late_preserved";
  else if (shortfallMinor > 0) reconciliationStatus = "partial_shortfall";
  else if (excessMinor > 0) reconciliationStatus = "excess_overpaid";
  else reconciliationStatus = "exact";

  const supplementalApproved = Boolean(input.supplementalApproved);
  // The buyer of a China order accepted its exact terms, so parts that reach the
  // sum in time complete it; the owner's passkey is on this very bank entry.
  const canSettleIntent =
    !isLate && !closed &&
    shortfallMinor === 0 &&
    (custom || priorConfirmedMinor === 0 || supplementalApproved);

  const txId = newId("brt");
  const excessLiabilityId = excessMinor > 0 ? newId("erl") : null;

  const dependents: DependentInsert[] = [];
  if (excessLiabilityId && excessMinor > 0) {
    dependents.push({
      table: "excess_refund_liabilities",
      values: {
        id: excessLiabilityId,
        bank_tx_id: txId,
        instruction_id: input.instructionId,
        currency: inst.currency,
        excess_minor: excessMinor,
        status: "pending_manual_refund",
        revision: 1,
        last_operation_key: input.operationKey,
      },
    });
  }

  const payloadHash = exactApprovalHash ?? await digestToken(
    JSON.stringify([
      input.instructionId,
      bankRef,
      input.currency,
      input.amountMinor,
      input.receivedAt,
      submissionId,
      supplementalApproved,
      ...(custom ? [proof?.evidenceRef] : []),
    ]),
  );

  let res;
  try {
    const cmd = {
      resourceType: "payment",
      credentialId: principal.credentialId,
      operation: {
        key: input.operationKey,
        actor: principal.ref,
        action: "payment.reconcile_bank",
        payloadHash,
      },
      values: {
        bank_reference: bankRef,
        ...(custom ? { bank_evidence_ref: proof?.evidenceRef ?? null } : {}),
        instruction_id: input.instructionId,
        receipt_submission_id: submissionId,
        currency: input.currency,
        amount_minor: input.amountMinor,
        applied_to_intent_minor: appliedToIntentMinor,
        shortfall_minor: shortfallMinor,
        excess_minor: excessMinor,
        is_late: isLate ? 1 : 0,
        supplemental_approved: supplementalApproved ? 1 : 0,
        reconciliation_status: reconciliationStatus,
        received_at: input.receivedAt,
        verified_by: principal.ref,
      },
      audit: {
        status: reconciliationStatus,
        amount_minor: input.amountMinor,
        shortfall_minor: shortfallMinor,
        excess_minor: excessMinor,
        is_late: isLate ? 1 : 0,
      },
      result: {
        txId,
        instructionId: input.instructionId,
        reconciliationStatus,
        expectedDueMinor: inst.exact_amount_tjs_minor,
        confirmedTotalMinor: newConfirmedTotalMinor,
        appliedToIntentMinor,
        shortfallMinor,
        excessMinor,
        excessLiabilityId,
        isLate,
        intentSettled: canSettleIntent,
      },
    };
    if (custom) {
      const { values, ...effect } = cmd;
      const bookings: DependentInsert[] = [];
      const bookedEvents: OutboxEvent[] = [];
      if (approval && proof) {
        const { cashEntryId, liabilityEntryId, excessEntryId, rows } = matchedReceiptPostings({
          id:txId, amount_minor:input.amountMinor, applied_to_intent_minor:appliedToIntentMinor,
          excess_minor:excessMinor, is_late:isLate ? 1 : 0, currency:inst.currency,
        }, inst.order_ref,"custom_agency",proof.evidenceRef,principal.ref,input.receivedAt,input.operationKey);
        // The whole sum in time opens the purchase in the same write (tasks 4.1, 3.4).
        const commitId = newId("prc");
        const purchase = canSettleIntent
          ? await preparePurchase(db, principal, inst.custom_quote_id,
              { id:commitId, instructionId:inst.id, orderRef:inst.order_ref, bankTxId:txId, key:input.operationKey })
          : null;
        bookings.push(...rows, {table:"payment_receipt_commits",values:{
          id:commitId, bank_tx_id:txId, instruction_id:inst.id, contract_kind:"custom_agency",
          ledger_cash_entry_id:cashEntryId, ledger_liability_entry_id:liabilityEntryId, ledger_excess_entry_id:excessEntryId,
          funds_protected:1, formation_or_authority_valid:purchase ? 1 : 0, item_eligibility_valid:purchase ? 1 : 0, procurement_task_id:purchase?.taskId ?? null,
          block_reason:purchase ? null : isLate ? "late_funds_not_reformed" : shortfallMinor > 0 ? "insufficient_funds_shortfall" : "missing_custom_agency_authority",
          automated_spend_executed:0, actor_ref:principal.ref, last_operation_key:input.operationKey,
        }}, ...(purchase?.rows ?? []));
        bookedEvents.push({type:"payment.funds_confirmed",payload:{status:reconciliationStatus,amount_minor:input.amountMinor,
          excess_minor:excessMinor,is_late:isLate ? 1 : 0}});
        if (canSettleIntent) bookedEvents.push(customerNoticeSource("funds_confirmed"));
      }
      res = await runUpdate(db, {
        ...effect, table: "payment_instructions", id: inst.id, expectedRevision: inst.revision,
        ...(approval && proof ? { stepUpReceiptId:approval.receipt,
          requireExisting:[{table:"evidence_objects",where:[{column:"id",op:"=",value:proof.evidenceRef},
            {column:"kind",op:"=",value:"payment_receipt"},{column:"owner_kind",op:"=",value:"owner"},{column:"owner_ref",op:"=",value:principal.ref}]}],
          requireAbsent:[{table:"recovery_quarantine",where:[{column:"ref_type",op:"=",value:"evidence"},
            {column:"ref_id",op:"=",value:proof.evidenceRef},{column:"state",op:"=",value:"OPEN"}]}],
        } : {}),
        ...(canSettleIntent ? { set: { payment_state: "verified_paid" } } : {}),
        rows: [{
          table: "bank_reconciliation_transactions",
          values: { ...values, id: txId, last_operation_key: input.operationKey },
        }, ...dependents, ...bookings],
        events:bookedEvents,
        updates: [{
          table: "payable_intentions",
          set: { funds_certainty: "actual_received" },
          where: [{ column: "id", op: "=", value: inst.intention_id }],
        }, ...(submissionId ? [{
          table: "payment_instruction_receipts",
          set: { status: "verified_credited" },
          where: [{ column: "id", op: "=" as const, value: submissionId }],
        }] : [])],
      });
    } else {
      res = await runCreate(db, {
        ...cmd, table: "bank_reconciliation_transactions", id: txId, rows: dependents,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if(/incoming_bank_reference_already_recorded_outgoing|money_after_refund_approval/.test(msg))return {outcome:"conflict"};
    if (msg.includes("UNIQUE") && msg.includes("bank_reference")) {
      const winner = await db
        .prepare("SELECT id, instruction_id FROM bank_reconciliation_transactions WHERE bank_reference = ?")
        .bind(bankRef)
        .first<{ id: string; instruction_id: string }>();
      return {
        outcome: "duplicate_bank_reference",
        existingInstructionId: winner?.instruction_id ?? input.instructionId,
        existingTxId: winner?.id ?? "unknown",
      };
    }
    throw err;
  }

  if (res.outcome === "applied") {
    if (!custom) {
      await db.prepare("UPDATE payable_intentions SET funds_certainty = 'actual_received' WHERE id = ?")
        .bind(inst.intention_id).run();
      if (canSettleIntent) {
        await db.prepare("UPDATE payment_instructions SET payment_state = 'verified_paid' WHERE id = ?")
          .bind(input.instructionId).run();
      }
      if (submissionId) {
        await db.prepare("UPDATE payment_instruction_receipts SET status = 'verified_credited' WHERE id = ?")
          .bind(submissionId).run();
      }
    }

    return {
      outcome: "applied",
      txId,
      instructionId: input.instructionId,
      reconciliationStatus,
      expectedDueMinor: inst.exact_amount_tjs_minor,
      confirmedTotalMinor: newConfirmedTotalMinor,
      appliedToIntentMinor,
      shortfallMinor,
      excessMinor,
      excessLiabilityId,
      isLate,
      intentSettled: canSettleIntent,
      salamFormed: false,
      procurementAuthorized: false,
    };
  }

  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as {
      txId: string;
      instructionId: string;
      reconciliationStatus: ReconciliationStatus;
      expectedDueMinor: number;
      confirmedTotalMinor: number;
      appliedToIntentMinor: number;
      shortfallMinor: number;
      excessMinor: number;
      excessLiabilityId: string | null;
      isLate: boolean;
      intentSettled: boolean;
    });
    return {
      outcome: "replayed",
      txId: prev?.txId ?? txId,
      instructionId: prev?.instructionId ?? input.instructionId,
      reconciliationStatus: prev?.reconciliationStatus ?? reconciliationStatus,
      expectedDueMinor: prev?.expectedDueMinor ?? inst.exact_amount_tjs_minor,
      confirmedTotalMinor: prev?.confirmedTotalMinor ?? newConfirmedTotalMinor,
      appliedToIntentMinor: prev?.appliedToIntentMinor ?? appliedToIntentMinor,
      shortfallMinor: prev?.shortfallMinor ?? shortfallMinor,
      excessMinor: prev?.excessMinor ?? excessMinor,
      excessLiabilityId: prev?.excessLiabilityId ?? excessLiabilityId,
      isLate: prev?.isLate ?? isLate,
      intentSettled: prev?.intentSettled ?? canSettleIntent,
      salamFormed: false,
      procurementAuthorized: false,
    };
  }

  return { outcome: res.outcome === "step_up_required" && !approval ? "forbidden" : res.outcome };
}

/**
 * Owner-only rejection of a submitted receipt screenshot/evidence.
 */
export async function rejectReceiptSubmission(
  db: D1Database,
  principal: Principal,
  input: RejectReceiptInput,
): Promise<RejectReceiptResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  if (!REJECTION_REASON_CODES.includes(input.reasonCode)) {
    return { outcome: "invalid", reason: "invalid_reason_code" };
  }

  const sub = await db
    .prepare(`SELECT r.id, r.instruction_id, r.revision, p.intention_id
      FROM payment_instruction_receipts r JOIN payment_instructions p ON p.id = r.instruction_id
      WHERE r.id = ?`)
    .bind(input.receiptSubmissionId)
    .first<{ id: string; instruction_id: string; revision: number; intention_id: string }>();
  if (!sub) return { outcome: "not_found" };

  const defaults = DEFAULT_RESUBMISSION_GUIDANCE[input.reasonCode];
  const guidanceTj = input.resubmissionGuidanceTj?.trim() || defaults.tj;
  const guidanceRu = input.resubmissionGuidanceRu?.trim() || defaults.ru;
  if (guidanceTj.length < 5 || guidanceRu.length < 5) {
    return { outcome: "invalid", reason: "invalid_resubmission_guidance" };
  }

  const prior = await journalEntry(db, input.operationKey);
  // Preserve the exact historical receipt from the old append-first writer
  // when a caller retries across deployment; it is never applied twice.
  if (prior?.resource_type === "receipt_rejections") {
    const oldHash = await digestToken(JSON.stringify([sub.id, input.reasonCode, guidanceTj, guidanceRu]));
    const old = await db.prepare(`SELECT id FROM receipt_rejections
      WHERE id = ? AND receipt_submission_id = ? AND instruction_id = ? AND reason_code = ?`)
      .bind(prior.resource_id, sub.id, sub.instruction_id, input.reasonCode).first<{ id: string }>();
    if (!old || prior.actor !== principal.ref || prior.action !== "payment.reject_receipt" ||
        prior.payload_hash !== oldHash) return { outcome: "key_reused" };
    return {
      outcome: "replayed", rejectionId: old.id, receiptSubmissionId: sub.id, instructionId: sub.instruction_id,
      reasonCode: input.reasonCode, resubmissionGuidanceTj: guidanceTj, resubmissionGuidanceRu: guidanceRu,
      cancelled: false, proofOfNoFunds: false, procurementAuthorized: false,
    };
  }
  const revision = input.expectedRevision ?? (prior?.resource_id === sub.id ? prior.expected_revision : sub.revision);
  if (!Number.isSafeInteger(revision) || revision < 1) return { outcome: "invalid", reason: "invalid_revision" };
  const rejectionId = newId("rrj");
  const payloadHash = await digestToken(JSON.stringify([sub.id, revision, input.reasonCode, guidanceTj, guidanceRu]));
  const res = await runUpdate(db, {
    table: "payment_instruction_receipts",
    id: sub.id,
    expectedRevision: revision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    conditions: [{ column: "status", op: "=", value: "pending_owner_verification" }],
    set: { status: "rejected" },
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "payment.reject_receipt",
      payloadHash,
    },
    rows: [{
      table: "receipt_rejections",
      values: {
        id: rejectionId,
        receipt_submission_id: sub.id,
        instruction_id: sub.instruction_id,
        reason_code: input.reasonCode,
        resubmission_guidance_tj: guidanceTj,
        resubmission_guidance_ru: guidanceRu,
        rejected_by: principal.ref,
        revision: 1,
        last_operation_key: input.operationKey,
      },
    }],
    updates: [{
      table: "payable_intentions",
      set: { funds_certainty: "uncertain" },
      where: [
        { column: "id", op: "=", value: sub.intention_id },
        { column: "funds_certainty", op: "<>", value: "actual_received" },
      ],
    }],
    audit: { reason: input.reasonCode },
    result: {
      rejectionId,
      receiptSubmissionId: sub.id,
      instructionId: sub.instruction_id,
      reasonCode: input.reasonCode,
      resubmissionGuidanceTj: guidanceTj,
      resubmissionGuidanceRu: guidanceRu,
    },
  });

  if (res.outcome === "applied") {
    return {
      outcome: "applied",
      rejectionId,
      receiptSubmissionId: sub.id,
      instructionId: sub.instruction_id,
      reasonCode: input.reasonCode,
      resubmissionGuidanceTj: guidanceTj,
      resubmissionGuidanceRu: guidanceRu,
      cancelled: false,
      proofOfNoFunds: false,
      procurementAuthorized: false,
    };
  }

  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as {
      rejectionId: string;
      receiptSubmissionId: string;
      instructionId: string;
      reasonCode: RejectionReasonCode;
      resubmissionGuidanceTj: string;
      resubmissionGuidanceRu: string;
    });
    return {
      outcome: "replayed",
      rejectionId: prev?.rejectionId ?? rejectionId,
      receiptSubmissionId: prev?.receiptSubmissionId ?? sub.id,
      instructionId: prev?.instructionId ?? sub.instruction_id,
      reasonCode: prev?.reasonCode ?? input.reasonCode,
      resubmissionGuidanceTj: prev?.resubmissionGuidanceTj ?? guidanceTj,
      resubmissionGuidanceRu: prev?.resubmissionGuidanceRu ?? guidanceRu,
      cancelled: false,
      proofOfNoFunds: false,
      procurementAuthorized: false,
    };
  }

  return { outcome: res.outcome === "step_up_required" ? "forbidden" : res.outcome };
}

/**
 * Owner-only hold when two or more intents claim the same actual bank transfer.
 */
export async function flagAmbiguousReceipt(
  db: D1Database,
  principal: Principal,
  input: FlagAmbiguousInput,
): Promise<FlagAmbiguousResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  const bankRef = input.bankReference.trim();
  if (bankRef.length < 4 || bankRef.length > 120) {
    return { outcome: "invalid", reason: "invalid_bank_reference" };
  }
  if (!isPositiveSafeInt(input.amountMinor)) {
    return { outcome: "invalid", reason: "invalid_amount_minor" };
  }

  const uniqueIds = Array.from(new Set(input.claimingInstructionIds));
  if (uniqueIds.length < 2) {
    return { outcome: "invalid", reason: "needs_at_least_two_claiming_instructions" };
  }

  const alreadyTx = await db
    .prepare("SELECT instruction_id FROM bank_reconciliation_transactions WHERE bank_reference = ?")
    .bind(bankRef)
    .first<{ instruction_id: string }>();
  if (alreadyTx) {
    return { outcome: "already_reconciled", existingInstructionId: alreadyTx.instruction_id };
  }

  const intentionIds: string[] = [];
  for (const id of uniqueIds) {
    const row = await db
      .prepare("SELECT intention_id FROM payment_instructions WHERE id = ?")
      .bind(id)
      .first<{ intention_id: string }>();
    if (!row) return { outcome: "not_found" };
    intentionIds.push(row.intention_id);
  }

  const ambiguityId = newId("ram");
  const payloadHash = await digestToken(
    JSON.stringify([bankRef, input.currency, input.amountMinor, uniqueIds]),
  );

  const res = await runCreate(db, {
    table: "reconciliation_ambiguities",
    id: ambiguityId,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "payment.flag_ambiguous",
      payloadHash,
    },
    values: {
      bank_reference: bankRef,
      currency: input.currency,
      amount_minor: input.amountMinor,
      claiming_instruction_ids_json: JSON.stringify(uniqueIds),
      status: "held_ambiguous",
      repeat_payment_demanded: 0,
      flagged_by: principal.ref,
    },
    audit: { count: uniqueIds.length },
    result: {
      ambiguityId,
      bankReference: bankRef,
      claimingInstructionIds: uniqueIds,
    },
  });

  if (res.outcome === "applied") {
    for (const intentionId of intentionIds) {
      await db
        .prepare(
          `UPDATE payable_intentions
              SET funds_certainty = 'uncertain'
            WHERE id = ? AND funds_certainty != 'actual_received'`,
        )
        .bind(intentionId)
        .run();
    }
    return {
      outcome: "applied",
      ambiguityId,
      bankReference: bankRef,
      claimingInstructionIds: uniqueIds,
      repeatPaymentDemanded: false,
    };
  }

  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as {
      ambiguityId: string;
      bankReference: string;
      claimingInstructionIds: string[];
    });
    return {
      outcome: "replayed",
      ambiguityId: prev?.ambiguityId ?? ambiguityId,
      bankReference: prev?.bankReference ?? bankRef,
      claimingInstructionIds: prev?.claimingInstructionIds ?? uniqueIds,
      repeatPaymentDemanded: false,
    };
  }

  return { outcome: res.outcome };
}

/**
 * Owner-only manual settlement of an excess refund liability.
 */
export async function settleExcessRefund(
  db: D1Database,
  principal: Principal,
  input: SettleExcessRefundInput,
): Promise<SettleExcessRefundResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  const evidenceRef = input.refundEvidenceRef.trim();
  if (evidenceRef.length < 3) {
    return { outcome: "invalid", reason: "invalid_refund_evidence_ref" };
  }

  const row = await db
    .prepare("SELECT * FROM excess_refund_liabilities WHERE id = ?")
    .bind(input.liabilityId)
    .first<ExcessLiabilityRow>();
  if (!row) return { outcome: "not_found" };
  if (row.status === "refunded_manually") return { outcome: "already_settled" };

  const settledAt = new Date().toISOString();
  const payloadHash = await digestToken(
    JSON.stringify([row.id, evidenceRef, input.expectedRevision]),
  );

  const res = await runUpdate(db, {
    table: "excess_refund_liabilities",
    id: row.id,
    resourceType: "payment",
    credentialId: principal.credentialId,
    expectedRevision: input.expectedRevision,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "payment.settle_excess_refund",
      payloadHash,
    },
    set: {
      status: "refunded_manually",
      refund_evidence_ref: evidenceRef,
      settled_by: principal.ref,
      settled_at: settledAt,
    },
    audit: { amount_minor: row.excess_minor },
    result: { liabilityId: row.id, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", liabilityId: row.id, revision: res.revision };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { liabilityId: string; revision: number });
    return {
      outcome: "replayed",
      liabilityId: prev?.liabilityId ?? row.id,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

/**
 * Read-only A06.2 reconciliation summary for a single payment instruction.
 */
export async function getInstructionReconciliationSummary(
  db: D1Database,
  instructionId: string,
): Promise<InstructionReconciliationSummary | null> {
  const inst = await db
    .prepare("SELECT * FROM payment_instructions WHERE id = ?")
    .bind(instructionId)
    .first<InstructionRow>();
  if (!inst) return null;

  const txRes = await db
    .prepare(
      "SELECT * FROM bank_reconciliation_transactions WHERE instruction_id = ? ORDER BY verified_at ASC",
    )
    .bind(instructionId)
    .all<BankTxRow>();
  const transactions = txRes.results ?? [];

  const erlRes = await db
    .prepare(
      "SELECT * FROM excess_refund_liabilities WHERE instruction_id = ? ORDER BY created_at ASC",
    )
    .bind(instructionId)
    .all<ExcessLiabilityRow>();
  const excessLiabilities = erlRes.results ?? [];

  const rejRes = await db
    .prepare(
      "SELECT * FROM receipt_rejections WHERE instruction_id = ? ORDER BY rejected_at ASC",
    )
    .bind(instructionId)
    .all<ReceiptRejectionRow>();
  const rejections = rejRes.results ?? [];

  const ambRes = await db
    .prepare("SELECT * FROM reconciliation_ambiguities ORDER BY flagged_at ASC")
    .all<AmbiguityRow>();
  const ambiguities = (ambRes.results ?? []).filter((a) => {
    try {
      const ids = JSON.parse(a.claiming_instruction_ids_json) as unknown;
      return Array.isArray(ids) && ids.includes(instructionId);
    } catch {
      return false;
    }
  });

  const confirmedTotalMinor = transactions.reduce((s, t) => s + t.amount_minor, 0);
  const appliedTotalMinor = transactions.reduce((s, t) => s + t.applied_to_intent_minor, 0);
  const shortfallMinor = Math.max(0, inst.exact_amount_tjs_minor - appliedTotalMinor);
  const excessTotalMinor = transactions.reduce((s, t) => s + t.excess_minor, 0);
  const pendingExcessRefundMinor = excessLiabilities
    .filter((e) => e.status === "pending_manual_refund")
    .reduce((s, e) => s + e.excess_minor, 0);
  const hasLateVerifiedFunds = transactions.some((t) => t.is_late === 1);

  return {
    instructionId: inst.id,
    orderRef: inst.order_ref,
    intentionId: inst.intention_id,
    currency: inst.currency,
    expectedDueMinor: inst.exact_amount_tjs_minor,
    paymentState: inst.payment_state,
    salamFormed: inst.salam_formed === 1,
    procurementAuthorized: inst.procurement_authorized === 1,
    confirmedTotalMinor,
    appliedTotalMinor,
    shortfallMinor,
    excessTotalMinor,
    pendingExcessRefundMinor,
    hasLateVerifiedFunds,
    receivingSnapshot: {
      methodId: inst.receiving_method_id,
      version: inst.receiving_method_version,
      bankName: inst.snap_bank_name,
      recipientName: inst.snap_recipient_name,
      accountOrCard: inst.snap_account_or_card,
    },
    transactions,
    excessLiabilities,
    rejections,
    ambiguities,
  };
}
