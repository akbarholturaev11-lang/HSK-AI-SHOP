// Step 10.8. Atomic matched-receipt commit to append-only ledger + outbox,
// and single-task procurement preparation guard (PLAN S08.02a, S01.03).
//
// Invariants enforced:
// - Only the owner commits matched bank receipts.
// - Concurrent confirmations for one bank transaction record AT MOST ONE commit
//   fact, ONE ledger posting set, ONE outbox funds notification, and AT MOST
//   ONE procurement preparation task.
// - Verified funds lacking valid Salam formation, effective Custom agency
//   authority, or item/halal eligibility remain protected in the ledger and
//   outbox and produce NO procurement preparation task.
// - Ready-to-purchase status requires verified source + spend check +
//   cancellation check; otherwise status stays 'prepared_pending_checks'.
// - NO automated spend (automatedSpendExecuted = false, automated_spend_allowed = 0).

import { customerNoticeSource } from "../notifications/sources";
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import type { DependentInsert } from "../db";
import { getCurrentFinanceSettings } from "../finance/capacity";
import { runCreate, runUpdate, storedResult, type OutboxEvent } from "../operations";
import type { BankTxRow } from "./reconcile";

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export type CommitContractKind = "salam" | "custom_agency";

export type ProcurementBlockReason =
  | "insufficient_funds_shortfall"
  | "late_funds_not_reformed"
  | "item_halal_or_eligibility_blocked"
  | "ineligible_salam_specific_item"
  | "missing_salam_formation"
  | "missing_custom_agency_authority"
  | "custom_allocation_held"
  | "task_already_exists_for_instruction";

export interface SalamFormationGateInput {
  /** Eligible sufficiently specified fungible goods. */
  fungibleSpecifiedGoods: boolean;
  /** Specific identified supplier item is NOT an eligible Salam subject (must be true). */
  notSpecificIdentifiedSupplierItem: boolean;
  /** Fixed delivered total + definite agreed place and delivery deadline. */
  fixedTotalAndDefinitePlaceDeadline: boolean;
  /** Qualified-reviewed formation sequence completed on full actual capital receipt. */
  qualifiedReviewedSequenceComplete: boolean;
}

export interface CustomAgencyAuthorityInput {
  /** Disclosed purchasing agency with principal-owned goods. */
  disclosedPurchasingAgency: boolean;
  principalOwnedGoods: boolean;
  /** Agreed agency fee and authorized expense scope. */
  agreedFeeAndAuthorizedScope: boolean;
  /** No hidden spread, unauthorized substitution, or undisclosed supplier benefit. */
  noHiddenSpreadOrSubstitution: boolean;
}

export interface ItemEligibilityGateInput {
  /** Halal and permitted category (no prohibited or doubtful goods). */
  halalAndPermitted: boolean;
  /** No riba, deception, or paid-chance rewards pending qualified review. */
  noRibaDeceptionOrPaidChance: boolean;
  /** Must be false; unverified installment or customer-owned listing blocks activation. */
  unverifiedInstallmentOrCustomerOwned?: boolean;
}

export interface ProcurementReadinessChecks {
  sourceVerified: boolean;
  spendCheckPassed: boolean;
  cancellationCheckPassed: boolean;
}

export interface CommitMatchedReceiptInput {
  bankTxId: string;
  contractKind: CommitContractKind;
  evidenceRef: string;
  effectiveAt: string;
  itemEligibility: ItemEligibilityGateInput;
  salamFormation?: SalamFormationGateInput;
  customAuthority?: CustomAgencyAuthorityInput;
  readinessChecks?: ProcurementReadinessChecks;
  operationKey: string;
}

export type CommitMatchedReceiptResult =
  | {
      outcome: "applied" | "replayed";
      commitId: string;
      bankTxId: string;
      instructionId: string;
      ledgerCashEntryId: string;
      ledgerLiabilityEntryId: string;
      ledgerExcessEntryId: string | null;
      fundsProtected: true;
      outboxFundsNotified: true;
      procurementTaskCreated: boolean;
      procurementTaskId: string | null;
      procurementTaskStatus: "prepared_pending_checks" | "ready_to_purchase" | null;
      blockReason: ProcurementBlockReason | null;
      automatedSpendExecuted: false;
    }
  | {
      outcome: "already_committed";
      commitId: string;
      bankTxId: string;
      procurementTaskId: string | null;
      automatedSpendExecuted: false;
    }
  | { outcome: "not_found" }
  | { outcome: "evidence_missing" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

export interface ReceiptCommitRow {
  id: string;
  bank_tx_id: string;
  instruction_id: string;
  contract_kind: CommitContractKind;
  ledger_cash_entry_id: string;
  ledger_liability_entry_id: string;
  ledger_excess_entry_id: string | null;
  funds_protected: number;
  formation_or_authority_valid: number;
  item_eligibility_valid: number;
  procurement_task_id: string | null;
  block_reason: ProcurementBlockReason | null;
  automated_spend_executed: number;
  actor_ref: string;
  committed_at: string;
  last_operation_key: string;
}

export interface ProcurementTaskRow {
  id: string;
  commit_id: string;
  instruction_id: string;
  order_ref: string;
  bank_tx_id: string;
  contract_kind: CommitContractKind;
  status: "prepared_pending_checks" | "ready_to_purchase";
  verified_funds_minor: number;
  currency: string;
  source_verified: number;
  spend_check_passed: number;
  cancellation_check_passed: number;
  automated_spend_allowed: number;
  created_by: string;
  created_at: string;
}

interface InstructionRow {
  id: string;
  order_ref: string;
  screen_code: "C06" | "C07";
  intention_id: string;
  custom_quote_id: string | null;
  exact_amount_tjs_minor: number;
  currency: string;
  payment_state: string;
}

function isValidIso(s: string): boolean {
  return typeof s === "string" && s.length >= 10 && !Number.isNaN(Date.parse(s));
}

function evaluateGates(
  tx: BankTxRow,
  inst: InstructionRow,
  input: CommitMatchedReceiptInput,
  existingTaskId: string | null,
): {
  formationOrAuthorityValid: boolean;
  itemEligibilityValid: boolean;
  canCreateTask: boolean;
  blockReason: ProcurementBlockReason | null;
} {
  const itemEligibilityValid =
    input.itemEligibility.halalAndPermitted === true &&
    input.itemEligibility.noRibaDeceptionOrPaidChance === true &&
    input.itemEligibility.unverifiedInstallmentOrCustomerOwned !== true;

  let formationOrAuthorityValid = false;
  let formationBlock: ProcurementBlockReason | null = null;

  if (input.contractKind === "salam") {
    const sf = input.salamFormation;
    if (!sf || sf.notSpecificIdentifiedSupplierItem !== true) {
      formationBlock = "ineligible_salam_specific_item";
    } else if (
      sf.fungibleSpecifiedGoods &&
      sf.fixedTotalAndDefinitePlaceDeadline &&
      sf.qualifiedReviewedSequenceComplete
    ) {
      formationOrAuthorityValid = true;
    } else {
      formationBlock = "missing_salam_formation";
    }
  } else {
    const ca = input.customAuthority;
    if (
      ca &&
      ca.disclosedPurchasingAgency &&
      ca.principalOwnedGoods &&
      ca.agreedFeeAndAuthorizedScope &&
      ca.noHiddenSpreadOrSubstitution
    ) {
      formationOrAuthorityValid = true;
    } else {
      formationBlock = "missing_custom_agency_authority";
    }
  }

  if (tx.is_late === 1) {
    return {
      formationOrAuthorityValid,
      itemEligibilityValid,
      canCreateTask: false,
      blockReason: "late_funds_not_reformed",
    };
  }

  if (inst.payment_state !== "verified_paid" || tx.shortfall_minor > 0) {
    return {
      formationOrAuthorityValid,
      itemEligibilityValid,
      canCreateTask: false,
      blockReason: "insufficient_funds_shortfall",
    };
  }

  if (!itemEligibilityValid) {
    return {
      formationOrAuthorityValid,
      itemEligibilityValid,
      canCreateTask: false,
      blockReason: "item_halal_or_eligibility_blocked",
    };
  }

  if (!formationOrAuthorityValid) {
    return {
      formationOrAuthorityValid,
      itemEligibilityValid,
      canCreateTask: false,
      blockReason: formationBlock,
    };
  }

  if (existingTaskId) {
    return {
      formationOrAuthorityValid,
      itemEligibilityValid,
      canCreateTask: false,
      blockReason: "task_already_exists_for_instruction",
    };
  }

  return {
    formationOrAuthorityValid: true,
    itemEligibilityValid: true,
    canCreateTask: true,
    blockReason: null,
  };
}

/**
 * Atomically connects a verified bank receipt to the append-only financial
 * ledger and outbox, and prepares at most ONE durable procurement preparation
 * task when all funds, formation/authority, and item eligibility gates pass.
 */
export async function commitMatchedReceipt(
  db: D1Database,
  principal: Principal,
  input: CommitMatchedReceiptInput,
): Promise<CommitMatchedReceiptResult> {
  return commitMatchedReceiptInternal(db, principal, input);
}

async function commitMatchedReceiptInternal(
  db: D1Database, principal: Principal, input: CommitMatchedReceiptInput, allocationHeld = false,
): Promise<CommitMatchedReceiptResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  if (!isValidIso(input.effectiveAt)) {
    return { outcome: "invalid", reason: "invalid_effective_at" };
  }
  if (input.contractKind !== "salam" && input.contractKind !== "custom_agency") {
    return { outcome: "invalid", reason: "invalid_contract_kind" };
  }

  const ev = await db
    .prepare("SELECT id, kind, owner_kind, owner_ref FROM evidence_objects WHERE id = ?")
    .bind(input.evidenceRef)
    .first<{ id: string; kind: string; owner_kind: string; owner_ref: string }>();
  if (!ev) return { outcome: "evidence_missing" };

  const tx = await db
    .prepare("SELECT * FROM bank_reconciliation_transactions WHERE id = ?")
    .bind(input.bankTxId).first<BankTxRow>();
  if (!tx) return { outcome: "not_found" };
  const inst = await db
    .prepare(`SELECT id, order_ref, exact_amount_tjs_minor, currency, payment_state,
                     screen_code, intention_id, custom_quote_id
              FROM payment_instructions WHERE id = ?`)
    .bind(tx.instruction_id).first<InstructionRow>();
  if (!inst) return { outcome: "not_found" };
  const custom = inst.screen_code === "C07";
  if (custom && principal.credentialId === null) return { outcome: "forbidden" };
  if (custom && input.contractKind !== "custom_agency") {
    return { outcome: "invalid", reason: "payment_contract_mismatch" };
  }
  if (custom && (tx.bank_evidence_ref !== ev.id || ev.kind !== "payment_receipt" ||
      ev.owner_kind !== "owner" || ev.owner_ref !== tx.verified_by ||
      Date.parse(input.effectiveAt) !== Date.parse(tx.received_at))) {
    return { outcome: "invalid", reason: "matched_bank_evidence_required" };
  }
  // Key binds original arguments, not a mutable state projection: a lost reply
  // never re-evaluates new authority or silently accepts changed arguments.
  const customPayloadHash = custom ? await digestToken(JSON.stringify([
    input.bankTxId, input.contractKind, input.evidenceRef, input.effectiveAt,
    input.itemEligibility.halalAndPermitted, input.itemEligibility.noRibaDeceptionOrPaidChance,
    input.itemEligibility.unverifiedInstallmentOrCustomerOwned ?? false,
    input.customAuthority?.disclosedPurchasingAgency, input.customAuthority?.principalOwnedGoods,
    input.customAuthority?.agreedFeeAndAuthorizedScope, input.customAuthority?.noHiddenSpreadOrSubstitution,
    input.readinessChecks?.sourceVerified ?? false, input.readinessChecks?.spendCheckPassed ?? false,
    input.readinessChecks?.cancellationCheckPassed ?? false,
  ])) : undefined;


  // Check if this bank_tx_id was already committed (guards concurrent double-click).
  const existingCommit = await db
    .prepare("SELECT * FROM payment_receipt_commits WHERE bank_tx_id = ?")
    .bind(input.bankTxId)
    .first<ReceiptCommitRow>();

  if (existingCommit) {
    if (existingCommit.last_operation_key === input.operationKey) {
      if (custom) {
        const op = await db.prepare("SELECT payload_hash, actor FROM operation_journal WHERE operation_key = ?")
          .bind(input.operationKey).first<{ payload_hash: string; actor: string }>();
        if (op?.payload_hash !== customPayloadHash || op?.actor !== principal.ref) return { outcome: "key_reused" };
      }
      let taskStatus: "prepared_pending_checks" | "ready_to_purchase" | null = null;
      if (existingCommit.procurement_task_id) {
        const t = await db
          .prepare("SELECT status FROM procurement_preparation_tasks WHERE id = ?")
          .bind(existingCommit.procurement_task_id)
          .first<{ status: "prepared_pending_checks" | "ready_to_purchase" }>();
        taskStatus = t?.status ?? null;
      }
      return {
        outcome: "replayed",
        commitId: existingCommit.id,
        bankTxId: existingCommit.bank_tx_id,
        instructionId: existingCommit.instruction_id,
        ledgerCashEntryId: existingCommit.ledger_cash_entry_id,
        ledgerLiabilityEntryId: existingCommit.ledger_liability_entry_id,
        ledgerExcessEntryId: existingCommit.ledger_excess_entry_id,
        fundsProtected: true,
        outboxFundsNotified: true,
        procurementTaskCreated: existingCommit.procurement_task_id !== null,
        procurementTaskId: existingCommit.procurement_task_id,
        procurementTaskStatus: taskStatus,
        blockReason: existingCommit.block_reason,
        automatedSpendExecuted: false,
      };
    }
    return {
      outcome: "already_committed",
      commitId: existingCommit.id,
      bankTxId: existingCommit.bank_tx_id,
      procurementTaskId: existingCommit.procurement_task_id,
      automatedSpendExecuted: false,
    };
  }

  const existingTask = await db
    .prepare("SELECT id FROM procurement_preparation_tasks WHERE instruction_id = ?")
    .bind(inst.id)
    .first<{ id: string }>();

  const gate = evaluateGates(tx, inst, input, existingTask?.id ?? null);
  // Reviewed transaction only: no mismatched, partial, combined, excess or
  // late funds become spendable in this path. Existing reconciliation
  // separately protects those real receipts and their potential refund.
  const ready = input.readinessChecks?.sourceVerified === true &&
    input.readinessChecks.spendCheckPassed === true && input.readinessChecks.cancellationCheckPassed === true;
  const allocation = custom && inst.custom_quote_id && !allocationHeld && gate.canCreateTask && ready &&
    tx.reconciliation_status === "exact" && tx.amount_minor === inst.exact_amount_tjs_minor &&
    tx.applied_to_intent_minor === inst.exact_amount_tjs_minor
    ? await db.prepare(`
      SELECT p.revision, p.total_exposure_tjs_minor AS expense_minor
      FROM payable_intentions p
      JOIN orders o ON o.order_ref = p.reference_id AND o.order_status = 'awaiting_payment'
      JOIN quote_versions q ON q.id = ? AND q.order_id = o.id
        AND q.quote_revision = o.active_quote_revision AND q.status = 'accepted'
      WHERE p.id = ? AND p.funds_certainty = 'actual_received' AND p.state IN ('active','held_uncertain_funds')
        AND p.order_capital_applied_minor = 0 AND p.reservation_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM order_capital_applications WHERE order_ref = o.order_ref)
        AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE id = 'new_orders' AND active = 1)
    `).bind(inst.custom_quote_id, inst.intention_id).first<{ revision: number; expense_minor: number }>() : null;
  const finance = allocation ? await getCurrentFinanceSettings(db) : null;
  const allocate = allocation !== null && finance?.budget_tjs_minor != null &&
    finance.protected_reserve_tjs_minor != null;
  if (custom && gate.canCreateTask && !allocate) {
    gate.canCreateTask = false;
    gate.blockReason = "custom_allocation_held";
  }

  const commitId = newId("prc");
  const cashEntryId = newId("led");
  const liabilityEntryId = newId("led");
  const excessEntryId = tx.excess_minor > 0 ? newId("led") : null;
  const journalGroup = `jgrp_${tx.id}`;

  const direction = input.contractKind === "salam" ? "china_catalog" : "custom_agency";
  const liabilitySourceKind =
    input.contractKind === "salam" ? "customer_advance" : "agency_principal";
  const liabilityCategory =
    input.contractKind === "salam" ? "customer_advance_liability" : "agency_principal_liability";

  // Protected liability amount equals applied amount (or full late receipt amount when late).
  const liabilityAmountMinor = tx.is_late === 1 ? tx.amount_minor : tx.applied_to_intent_minor;

  const rows: DependentInsert[] = [
    // 1. Cash increase (actual bank funds received).
    {
      table: "ledger_entries",
      values: {
        id: cashEntryId,
        posting_key: `commit_cash_${tx.id}`,
        journal_group: journalGroup,
        direction,
        source_kind: "bank_receipt",
        source_ref: tx.id,
        category: "cash",
        accounting_effect: "increase",
        signed_amount_minor: tx.amount_minor,
        currency: tx.currency,
        entry_kind: "original",
        is_cash_movement: 1,
        order_id: inst.order_ref,
        evidence_ref: input.evidenceRef,
        actor_ref: principal.ref,
        effective_at: input.effectiveAt,
        revision: 1,
        last_operation_key: input.operationKey,
      },
    },
    // 2. Customer advance or agency principal liability (NEVER recognized revenue!).
    {
      table: "ledger_entries",
      values: {
        id: liabilityEntryId,
        posting_key: `commit_liab_${tx.id}`,
        journal_group: journalGroup,
        direction,
        source_kind: liabilitySourceKind,
        source_ref: tx.id,
        category: liabilityCategory,
        accounting_effect: "increase",
        signed_amount_minor: liabilityAmountMinor,
        currency: tx.currency,
        entry_kind: "original",
        is_cash_movement: 0,
        order_id: inst.order_ref,
        evidence_ref: input.evidenceRef,
        actor_ref: principal.ref,
        effective_at: input.effectiveAt,
        revision: 1,
        last_operation_key: input.operationKey,
      },
    },
  ];

  // 3. Separate excess refund liability in ledger when overpaid (NEVER revenue or wallet).
  if (excessEntryId && tx.excess_minor > 0) {
    rows.push({
      table: "ledger_entries",
      values: {
        id: excessEntryId,
        posting_key: `commit_excess_${tx.id}`,
        journal_group: journalGroup,
        direction,
        source_kind: "bank_receipt",
        source_ref: tx.id,
        category: "refund_liability",
        accounting_effect: "increase",
        signed_amount_minor: tx.excess_minor,
        currency: tx.currency,
        entry_kind: "original",
        is_cash_movement: 0,
        order_id: inst.order_ref,
        evidence_ref: input.evidenceRef,
        actor_ref: principal.ref,
        effective_at: input.effectiveAt,
        revision: 1,
        last_operation_key: input.operationKey,
      },
    });
  }

  // 4. Optional single durable procurement preparation task.
  let taskId: string | null = null;
  let taskStatus: "prepared_pending_checks" | "ready_to_purchase" | null = null;

  const sourceVerified = input.readinessChecks?.sourceVerified === true;
  const spendCheckPassed = input.readinessChecks?.spendCheckPassed === true;
  const cancellationCheckPassed = input.readinessChecks?.cancellationCheckPassed === true;
  const isReady = sourceVerified && spendCheckPassed && cancellationCheckPassed;

  if (gate.canCreateTask) {
    taskId = newId("ppt");
    // No new C07 purchase authority is activated by this first-payment fix.
    taskStatus = isReady && !custom ? "ready_to_purchase" : "prepared_pending_checks";
    rows.push({
      table: "procurement_preparation_tasks",
      values: {
        id: taskId,
        commit_id: commitId,
        instruction_id: inst.id,
        order_ref: inst.order_ref,
        bank_tx_id: tx.id,
        contract_kind: input.contractKind,
        status: taskStatus,
        verified_funds_minor: custom ? allocation?.expense_minor ?? 0 : inst.exact_amount_tjs_minor,
        currency: inst.currency,
        source_verified: sourceVerified ? 1 : 0,
        spend_check_passed: spendCheckPassed ? 1 : 0,
        cancellation_check_passed: cancellationCheckPassed ? 1 : 0,
        automated_spend_allowed: 0,
        created_by: principal.ref,
        revision: 1,
        last_operation_key: input.operationKey,
      },
    });
  }

  // 5. Outbox events committed in the exact same atomic batch.
  const events: OutboxEvent[] = [
    {
      type: "payment.funds_confirmed",
      payload: {
        status: tx.reconciliation_status,
        amount_minor: tx.amount_minor,
        excess_minor: tx.excess_minor,
        is_late: tx.is_late,
      },
    },
  ];
  // A receipt upload, partial/late/held receipt or refund is not payment confirmed.
  if (inst.payment_state === "verified_paid" && tx.reconciliation_status === "exact" && tx.is_late === 0) {
    events.push(customerNoticeSource("funds_confirmed"));
  }
  if (taskId && taskStatus === "ready_to_purchase") {
    events.push({
      type: "procurement.preparation_ready",
      payload: {
        contract_kind: input.contractKind,
        amount_minor: inst.exact_amount_tjs_minor,
      },
    });
  }

  const payloadHash = customPayloadHash ?? await digestToken(
    JSON.stringify([
      input.bankTxId,
      input.contractKind,
      input.evidenceRef,
      input.effectiveAt,
      gate.formationOrAuthorityValid,
      gate.itemEligibilityValid,
      gate.canCreateTask,
      isReady,
    ]),
  );

  let res;
  try {
    const command = {
      resourceType: "payment",
      credentialId: principal.credentialId,
      operation: {
        key: input.operationKey,
        actor: principal.ref,
        action: "payment.commit_receipt",
        payloadHash,
      },
      values: {
        bank_tx_id: tx.id,
        instruction_id: inst.id,
        contract_kind: input.contractKind,
        ledger_cash_entry_id: cashEntryId,
        ledger_liability_entry_id: liabilityEntryId,
        ledger_excess_entry_id: excessEntryId,
        funds_protected: 1,
        formation_or_authority_valid: gate.formationOrAuthorityValid ? 1 : 0,
        item_eligibility_valid: gate.itemEligibilityValid ? 1 : 0,
        procurement_task_id: taskId,
        block_reason: gate.blockReason,
        automated_spend_executed: 0,
        actor_ref: principal.ref,
      },
      events,
      audit: {
        status: tx.reconciliation_status,
        amount_minor: tx.amount_minor,
        task_created: taskId ? 1 : 0,
        ready: taskStatus === "ready_to_purchase" ? 1 : 0,
      },
      result: {
        commitId,
        bankTxId: tx.id,
        instructionId: inst.id,
        ledgerCashEntryId: cashEntryId,
        ledgerLiabilityEntryId: liabilityEntryId,
        ledgerExcessEntryId: excessEntryId,
        procurementTaskCreated: taskId !== null,
        procurementTaskId: taskId,
        procurementTaskStatus: taskStatus,
        blockReason: gate.blockReason,
      },
    };
    if (allocate && allocation && finance) {
      const { values, ...effect } = command;
      const reserveId = newId("cap");
      res = await runUpdate(db, {
        ...effect, table: "payable_intentions", id: inst.intention_id, expectedRevision: allocation.revision,
        conditions: [{ column: "funds_certainty", op: "=", value: "actual_received" },
          { column: "order_capital_applied_minor", op: "=", value: 0 },
          { column: "reservation_id", op: "is_null" }],
        rows: [{
          table: "payment_receipt_commits",
          values: { id: commitId, ...values, last_operation_key: input.operationKey },
        }, ...rows, {
          table: "capacity_reservations",
          values: { id: reserveId, pool_id: "owner_tjs", purpose: "agency_funded_expense",
            funding_source: "customer_agency_principal", reference_id: inst.order_ref,
            amount_tjs_minor: allocation.expense_minor, settings_version: finance.version,
            state: "active", actor_ref: principal.ref, last_operation_key: input.operationKey },
        }, {
          table: "order_capital_applications",
          values: { id: newId("oca"), order_ref: inst.order_ref, source_order_ref: inst.order_ref,
            capital_source: "custom_agency_principal", applied_amount_tjs_minor: allocation.expense_minor,
            intention_id: inst.intention_id, actor_ref: principal.ref, last_operation_key: input.operationKey },
        }],
        updates: [{
          table: "payable_intentions",
          set: { reservation_id: reserveId, order_capital_applied_minor: allocation.expense_minor },
          where: [{ column: "id", op: "=", value: inst.intention_id }],
        }],
      });
      if (res.outcome === "conflict") return commitMatchedReceiptInternal(db, principal, input, true);
    } else {
      res = await runCreate(db, { ...command, table: "payment_receipt_commits", id: commitId, rows });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (allocate && msg.includes("custom_payment_allocation_guard")) {
      return commitMatchedReceiptInternal(db, principal, input, true);
    }
    if (custom && msg.includes("UNIQUE") && (msg.includes("bank_tx_id") || msg.includes("order_ref"))) {
      return commitMatchedReceiptInternal(db, principal, input, true);
    }
    if (msg.includes("UNIQUE") && (msg.includes("bank_tx_id") || msg.includes("instruction_id"))) {
      const winner = await db
        .prepare("SELECT id, bank_tx_id, procurement_task_id FROM payment_receipt_commits WHERE bank_tx_id = ?")
        .bind(tx.id)
        .first<{ id: string; bank_tx_id: string; procurement_task_id: string | null }>();
      return {
        outcome: "already_committed",
        commitId: winner?.id ?? "unknown",
        bankTxId: tx.id,
        procurementTaskId: winner?.procurement_task_id ?? null,
        automatedSpendExecuted: false,
      };
    }
    throw err;
  }

  if (custom && res.outcome === "key_reused" && !allocationHeld &&
      await db.prepare("SELECT 1 AS ok FROM payment_receipt_commits WHERE bank_tx_id = ?").bind(tx.id).first()) {
    return commitMatchedReceiptInternal(db, principal, input, true);
  }

  if (res.outcome === "applied") {
    // Only mark salam_formed = 1 on payment_instructions when valid Salam formation passed!
    if (gate.canCreateTask && input.contractKind === "salam") {
      await db
        .prepare("UPDATE payment_instructions SET salam_formed = 1 WHERE id = ?")
        .bind(inst.id)
        .run();
    }
    return {
      outcome: "applied",
      commitId,
      bankTxId: tx.id,
      instructionId: inst.id,
      ledgerCashEntryId: cashEntryId,
      ledgerLiabilityEntryId: liabilityEntryId,
      ledgerExcessEntryId: excessEntryId,
      fundsProtected: true,
      outboxFundsNotified: true,
      procurementTaskCreated: taskId !== null,
      procurementTaskId: taskId,
      procurementTaskStatus: taskStatus,
      blockReason: gate.blockReason,
      automatedSpendExecuted: false,
    };
  }

  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as {
      commitId: string;
      bankTxId: string;
      instructionId: string;
      ledgerCashEntryId: string;
      ledgerLiabilityEntryId: string;
      ledgerExcessEntryId: string | null;
      procurementTaskCreated: boolean;
      procurementTaskId: string | null;
      procurementTaskStatus: "prepared_pending_checks" | "ready_to_purchase" | null;
      blockReason: ProcurementBlockReason | null;
    });
    return {
      outcome: "replayed",
      commitId: prev?.commitId ?? commitId,
      bankTxId: prev?.bankTxId ?? tx.id,
      instructionId: prev?.instructionId ?? inst.id,
      ledgerCashEntryId: prev?.ledgerCashEntryId ?? cashEntryId,
      ledgerLiabilityEntryId: prev?.ledgerLiabilityEntryId ?? liabilityEntryId,
      ledgerExcessEntryId: prev?.ledgerExcessEntryId ?? excessEntryId,
      fundsProtected: true,
      outboxFundsNotified: true,
      procurementTaskCreated: prev?.procurementTaskCreated ?? taskId !== null,
      procurementTaskId: prev?.procurementTaskId ?? taskId,
      procurementTaskStatus: prev?.procurementTaskStatus ?? taskStatus,
      blockReason: prev?.blockReason ?? gate.blockReason,
      automatedSpendExecuted: false,
    };
  }

  return { outcome: res.outcome === "step_up_required" ? "forbidden" : res.outcome };
}

export async function getReceiptCommitByTxId(
  db: D1Database,
  bankTxId: string,
): Promise<ReceiptCommitRow | null> {
  return db
    .prepare("SELECT * FROM payment_receipt_commits WHERE bank_tx_id = ?")
    .bind(bankTxId)
    .first<ReceiptCommitRow>();
}

export async function getProcurementTaskByInstruction(
  db: D1Database,
  instructionId: string,
): Promise<ProcurementTaskRow | null> {
  return db
    .prepare("SELECT * FROM procurement_preparation_tasks WHERE instruction_id = ?")
    .bind(instructionId)
    .first<ProcurementTaskRow>();
}
