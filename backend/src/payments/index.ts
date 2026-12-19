// Unified Payments module exports: Step 9.7 (evidence & P4 gate) + P4 (10.6 instructions, 10.7 reconcile, 10.8 commit).
export {
  listCustomerPaymentReceipts,
  resolvePaymentInstructions,
  submitPaymentReceipt,
  type PaymentInstructionResolution,
  type PaymentReceiptRecord,
  type PaymentReceiptStatus,
  type SubmitPaymentReceiptInput,
  type SubmitPaymentReceiptResult,
  type VerifiedPaymentInstruction,
} from "./evidence";

export {
  createReceivingMethod,
  getPaymentInstruction,
  getReceivingMethodHistory,
  issuePaymentInstruction,
  readCustomerCustomPaymentInstruction,
  listActiveVerifiedReceivingMethods,
  submitCustomerReceipt,
  updateReceivingMethod,
  type CreateReceivingMethodInput,
  type IssueBlockReason,
  type IssuePaymentInstructionInput,
  type IssuePaymentInstructionResult,
  type PaymentInstructionRow,
  type PaymentInstructionState,
  type PaymentScreenCode,
  type ReceivingMethodRow,
  type ReceivingMethodVersionRow,
  type ReceivingOpResult,
  type SubmitCustomerReceiptInput,
  type SubmitCustomerReceiptResult,
  type UpdateReceivingMethodInput,
} from "./instructions";

export {
  DEFAULT_RESUBMISSION_GUIDANCE,
  REJECTION_REASON_CODES,
  flagAmbiguousReceipt,
  getInstructionReconciliationSummary,
  reconcileActualBankReceipt,
  rejectReceiptSubmission,
  settleExcessRefund,
  type AmbiguityRow,
  type BankTxRow,
  type ExcessLiabilityRow,
  type FlagAmbiguousInput,
  type FlagAmbiguousResult,
  type InstructionReconciliationSummary,
  type ReceiptRejectionRow,
  type ReconcileBankReceiptInput,
  type ReconcileBankReceiptResult,
  type ReconciliationStatus,
  type RejectReceiptInput,
  type RejectReceiptResult,
  type RejectionReasonCode,
  type SettleExcessRefundInput,
  type SettleExcessRefundResult,
  type SupportedCurrency,
} from "./reconcile";

export {
  commitMatchedReceipt,
  getProcurementTaskByInstruction,
  getReceiptCommitByTxId,
  type CommitContractKind,
  type CommitMatchedReceiptInput,
  type CommitMatchedReceiptResult,
  type CustomAgencyAuthorityInput,
  type ItemEligibilityGateInput,
  type ProcurementBlockReason,
  type ProcurementReadinessChecks,
  type ProcurementTaskRow,
  type ReceiptCommitRow,
  type SalamFormationGateInput,
} from "./commit";

import { resolvePaymentInstructions, type PaymentInstructionResolution } from "./evidence";
import { getPaymentInstruction } from "./instructions";

/**
 * Bridges a stored P4 verified payment instruction into the Step 9.7 customer
 * payment instruction gate (fail-closed when missing or expired).
 */
export async function resolveVerifiedP4Instruction(
  db: D1Database,
  instructionId: string,
): Promise<PaymentInstructionResolution> {
  const row = await getPaymentInstruction(db, instructionId);
  if (row === null || row.payment_state === "expired_unpaid") {
    return resolvePaymentInstructions({ gateAvailable: false, verifiedInstruction: null });
  }
  return resolvePaymentInstructions({
    gateAvailable: true,
    verifiedInstruction: {
      receivingMethodId: row.receiving_method_id,
      receivingRevision: row.receiving_method_version,
      methodLabel: row.snap_bank_name,
      recipientName: row.snap_recipient_name,
      accountMasked: row.snap_account_or_card,
      referenceCode: row.id,
      amountDueTjsMinor: row.exact_amount_tjs_minor,
      currency: row.currency,
      expiresAt: row.expires_at,
    },
  });
}
