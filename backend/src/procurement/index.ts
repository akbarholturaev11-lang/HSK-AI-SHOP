// Step 11.1. A03.3 exact source comparison/revalidation, owner-only manual
// purchase, actual external facts, timeout-unknown guard (no second buy),
// cancellation race safety, and agency fee / unused principal reconciliation
// (PLAN S09.01a, S09.02a, S01.04, S07.03a).

import { customerNoticeSource } from "../notifications/sources";
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export type ProcurementCurrency = "CNY" | "TJS" | "USD";

export type PurchaseAttemptStatus =
  | "in_progress"
  | "outcome_unknown"
  | "confirmed_purchased"
  | "failed_not_purchased"
  | "cancelled_before_purchase";

export interface ProcurementSourceRow {
  id: string;
  task_id: string;
  supplier_platform: string;
  source_url: string;
  exact_variant_spec: string;
  quantity: number;
  unit_cost_minor: number;
  currency: ProcurementCurrency;
  is_primary: number;
  status: "verified_exact" | "unavailable_or_changed";
  evidence_ref: string;
  prepared_by: string;
  created_at: string;
  revision: number;
}

export interface PurchaseAttemptRow {
  id: string;
  task_id: string;
  source_id: string;
  status: PurchaseAttemptStatus;
  approved_ceiling_minor: number;
  approved_currency: ProcurementCurrency;
  cargo_instructions: string;
  external_order_id: string | null;
  actual_cost_minor: number | null;
  actual_currency: ProcurementCurrency | null;
  actual_quantity: number | null;
  purchased_at: string | null;
  evidence_ref: string | null;
  price_discrepancy_minor: number;
  total_customer_paid_minor: number;
  agreed_fee_minor: number;
  authorized_principal_minor: number;
  fee_earned_minor: number;
  unused_principal_owed_minor: number;
  owner_ref: string;
  created_at: string;
  updated_at: string;
  revision: number;
}

export interface PrepareSourceInput {
  taskId: string;
  supplierPlatform: string;
  sourceUrl: string;
  authorizedVariantSpec: string;
  exactVariantSpec: string;
  quantity: number;
  unitCostMinor: number;
  currency: ProcurementCurrency;
  isPrimary?: boolean;
  evidenceRef: string;
  operationKey: string;
}

export type PrepareSourceResult =
  | { outcome: "applied" | "replayed"; sourceId: string; revision: number }
  | { outcome: "substitution_blocked"; expected: string; received: string }
  | { outcome: "not_found" }
  | { outcome: "evidence_missing" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "key_reused" };

export interface StartOwnerPurchaseInput {
  taskId: string;
  sourceId: string;
  approvedCeilingMinor: number;
  approvedCurrency: ProcurementCurrency;
  cargoInstructions: string;
  totalCustomerPaidMinor?: number;
  agreedFeeMinor?: number;
  authorizedPrincipalMinor?: number;
  operationKey: string;
}

export type StartOwnerPurchaseResult =
  | { outcome: "applied" | "replayed"; attemptId: string; status: "in_progress"; revision: number }
  | { outcome: "blocked_unknown_outcome"; existingAttemptId: string }
  | { outcome: "already_active_or_purchased"; existingAttemptId: string; existingStatus: PurchaseAttemptStatus }
  | { outcome: "task_not_ready"; taskStatus: string }
  | { outcome: "source_unavailable" }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "key_reused" };

export interface MarkTimeoutUnknownInput {
  attemptId: string;
  expectedRevision: number;
  operationKey: string;
}

export type MarkTimeoutUnknownResult =
  | { outcome: "applied" | "replayed"; attemptId: string; status: "outcome_unknown"; revision: number }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

export interface ConfirmActualPurchaseInput {
  attemptId: string;
  expectedRevision: number;
  externalOrderId: string;
  actualCostMinor: number;
  actualCurrency: ProcurementCurrency;
  actualQuantity: number;
  purchasedAt: string;
  evidenceRef: string;
  operationKey: string;
}

export type ConfirmActualPurchaseResult =
  | {
      outcome: "applied" | "replayed";
      attemptId: string;
      status: "confirmed_purchased";
      externalOrderId: string;
      actualCostMinor: number;
      priceDiscrepancyMinor: number;
      feeEarnedMinor: number;
      unusedPrincipalOwedMinor: number;
      revision: number;
    }
  | { outcome: "already_cancelled" }
  | { outcome: "evidence_missing" }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

export interface CancelBeforePurchaseInput {
  attemptId: string;
  expectedRevision: number;
  operationKey: string;
}

export type CancelBeforePurchaseResult =
  | {
      outcome: "applied" | "replayed";
      attemptId: string;
      status: "cancelled_before_purchase";
      feeEarnedMinor: 0;
      refundOwedMinor: number;
      revision: number;
    }
  | { outcome: "already_purchased"; externalOrderId: string | null }
  | { outcome: "not_found" }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "paused" | "revoked" | "conflict" | "key_reused" };

function isPositiveInt(n: number): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

function isNonNegInt(n: number): boolean {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

function isValidIso(s: string): boolean {
  return typeof s === "string" && s.length >= 10 && !Number.isNaN(Date.parse(s));
}

function normalizeSpec(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

export async function prepareOrRevalidateSource(
  db: D1Database,
  principal: Principal,
  input: PrepareSourceInput,
): Promise<PrepareSourceResult> {
  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  if (input.supplierPlatform.trim().length < 2 || input.sourceUrl.trim().length < 8) {
    return { outcome: "invalid", reason: "invalid_source_fields" };
  }
  if (!isPositiveInt(input.quantity) || !isPositiveInt(input.unitCostMinor)) {
    return { outcome: "invalid", reason: "invalid_quantity_or_cost" };
  }

  if (normalizeSpec(input.exactVariantSpec) !== normalizeSpec(input.authorizedVariantSpec)) {
    return {
      outcome: "substitution_blocked",
      expected: input.authorizedVariantSpec.trim(),
      received: input.exactVariantSpec.trim(),
    };
  }

  const task = await db
    .prepare("SELECT id FROM procurement_preparation_tasks WHERE id = ?")
    .bind(input.taskId)
    .first<{ id: string }>();
  if (!task) return { outcome: "not_found" };

  const ev = await db
    .prepare("SELECT id FROM evidence_objects WHERE id = ? AND custom_reference_intent_key IS NULL")
    .bind(input.evidenceRef)
    .first<{ id: string }>();
  if (!ev) return { outcome: "evidence_missing" };

  const sourceId = newId("pcs");
  const isPrimaryInt = input.isPrimary ? 1 : 0;
  const payloadHash = await digestToken(
    JSON.stringify([
      input.taskId,
      input.supplierPlatform.trim(),
      input.sourceUrl.trim(),
      input.exactVariantSpec.trim(),
      input.quantity,
      input.unitCostMinor,
      input.currency,
      isPrimaryInt,
      input.evidenceRef,
    ]),
  );

  const res = await runCreate(db, {
    table: "procurement_sources",
    id: sourceId,
    resourceType: "procurement",
    credentialId: principal.credentialId,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "procurement.prepare_source",
      payloadHash,
    },
    values: {
      task_id: input.taskId,
      supplier_platform: input.supplierPlatform.trim(),
      source_url: input.sourceUrl.trim(),
      exact_variant_spec: input.exactVariantSpec.trim(),
      quantity: input.quantity,
      unit_cost_minor: input.unitCostMinor,
      currency: input.currency,
      is_primary: isPrimaryInt,
      status: "verified_exact",
      evidence_ref: input.evidenceRef,
      prepared_by: principal.ref,
    },
    audit: { is_primary: isPrimaryInt, unit_cost_minor: input.unitCostMinor },
    result: { sourceId, revision: 1 },
  });

  if (res.outcome === "applied") return { outcome: "applied", sourceId, revision: 1 };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { sourceId: string; revision: number });
    return { outcome: "replayed", sourceId: prev?.sourceId ?? sourceId, revision: prev?.revision ?? 1 };
  }
  return { outcome: res.outcome };
}

export async function startOwnerPurchase(
  db: D1Database,
  principal: Principal,
  input: StartOwnerPurchaseInput,
): Promise<StartOwnerPurchaseResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  if (!isPositiveInt(input.approvedCeilingMinor) || input.cargoInstructions.trim().length < 3) {
    return { outcome: "invalid", reason: "invalid_purchase_parameters" };
  }
  const totalPaid = input.totalCustomerPaidMinor ?? 0;
  const agreedFee = input.agreedFeeMinor ?? 0;
  const authorizedPrincipal = input.authorizedPrincipalMinor ?? 0;
  if (!isNonNegInt(totalPaid) || !isNonNegInt(agreedFee) || !isNonNegInt(authorizedPrincipal)) {
    return { outcome: "invalid", reason: "invalid_agency_amounts" };
  }

  const task = await db
    .prepare("SELECT id, status FROM procurement_preparation_tasks WHERE id = ?")
    .bind(input.taskId)
    .first<{ id: string; status: string }>();
  if (!task) return { outcome: "not_found" };
  if (task.status !== "ready_to_purchase") {
    return { outcome: "task_not_ready", taskStatus: task.status };
  }

  const src = await db
    .prepare("SELECT id, task_id, status FROM procurement_sources WHERE id = ?")
    .bind(input.sourceId)
    .first<{ id: string; task_id: string; status: string }>();
  if (!src || src.task_id !== input.taskId) return { outcome: "not_found" };
  if (src.status !== "verified_exact") return { outcome: "source_unavailable" };

  const live = await db
    .prepare(
      `SELECT id, status, last_operation_key FROM procurement_purchase_attempts
        WHERE task_id = ? AND status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased')`,
    )
    .bind(input.taskId)
    .first<{ id: string; status: PurchaseAttemptStatus; last_operation_key: string }>();

  if (live) {
    if (live.last_operation_key === input.operationKey) {
      return { outcome: "replayed", attemptId: live.id, status: "in_progress", revision: 1 };
    }
    if (live.status === "outcome_unknown") {
      return { outcome: "blocked_unknown_outcome", existingAttemptId: live.id };
    }
    return {
      outcome: "already_active_or_purchased",
      existingAttemptId: live.id,
      existingStatus: live.status,
    };
  }

  const attemptId = newId("ppa");
  const payloadHash = await digestToken(
    JSON.stringify([
      input.taskId,
      input.sourceId,
      input.approvedCeilingMinor,
      input.approvedCurrency,
      input.cargoInstructions.trim(),
      totalPaid,
      agreedFee,
      authorizedPrincipal,
    ]),
  );

  let res;
  try {
    res = await runCreate(db, {
      table: "procurement_purchase_attempts",
      id: attemptId,
      resourceType: "procurement",
      credentialId: principal.credentialId,
      operation: {
        key: input.operationKey,
        actor: principal.ref,
        action: "procurement.start_purchase",
        payloadHash,
      },
      values: {
        task_id: input.taskId,
        source_id: input.sourceId,
        status: "in_progress",
        approved_ceiling_minor: input.approvedCeilingMinor,
        approved_currency: input.approvedCurrency,
        cargo_instructions: input.cargoInstructions.trim(),
        price_discrepancy_minor: 0,
        total_customer_paid_minor: totalPaid,
        agreed_fee_minor: agreedFee,
        authorized_principal_minor: authorizedPrincipal,
        fee_earned_minor: 0,
        unused_principal_owed_minor: 0,
        owner_ref: principal.ref,
      },
      audit: { ceiling_minor: input.approvedCeilingMinor },
      result: { attemptId, revision: 1 },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE") && msg.includes("procurement_purchase_attempts")) {
      const winner = await db
        .prepare(
          `SELECT id, status FROM procurement_purchase_attempts
            WHERE task_id = ? AND status IN ('in_progress', 'outcome_unknown', 'confirmed_purchased')`,
        )
        .bind(input.taskId)
        .first<{ id: string; status: PurchaseAttemptStatus }>();
      if (winner?.status === "outcome_unknown") {
        return { outcome: "blocked_unknown_outcome", existingAttemptId: winner.id };
      }
      return {
        outcome: "already_active_or_purchased",
        existingAttemptId: winner?.id ?? "unknown",
        existingStatus: winner?.status ?? "in_progress",
      };
    }
    throw err;
  }

  if (res.outcome === "applied") {
    return { outcome: "applied", attemptId, status: "in_progress", revision: 1 };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { attemptId: string; revision: number });
    return {
      outcome: "replayed",
      attemptId: prev?.attemptId ?? attemptId,
      status: "in_progress",
      revision: prev?.revision ?? 1,
    };
  }
  return { outcome: res.outcome };
}

export async function recordPurchaseTimeoutUnknown(
  db: D1Database,
  principal: Principal,
  input: MarkTimeoutUnknownInput,
): Promise<MarkTimeoutUnknownResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }

  const row = await db
    .prepare("SELECT * FROM procurement_purchase_attempts WHERE id = ?")
    .bind(input.attemptId)
    .first<PurchaseAttemptRow>();
  if (!row) return { outcome: "not_found" };
  if (row.status !== "in_progress") {
    return { outcome: "invalid", reason: `cannot_mark_unknown_from_${row.status}` };
  }

  const payloadHash = await digestToken(JSON.stringify([row.id, "outcome_unknown", input.expectedRevision]));
  const res = await runUpdate(db, {
    table: "procurement_purchase_attempts",
    id: row.id,
    resourceType: "procurement",
    credentialId: principal.credentialId,
    expectedRevision: input.expectedRevision,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "procurement.mark_unknown",
      payloadHash,
    },
    set: {
      status: "outcome_unknown",
      updated_at: new Date().toISOString(),
    },
    audit: { status: "outcome_unknown" },
    result: { attemptId: row.id, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", attemptId: row.id, status: "outcome_unknown", revision: res.revision };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { attemptId: string; revision: number });
    return {
      outcome: "replayed",
      attemptId: prev?.attemptId ?? row.id,
      status: "outcome_unknown",
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function confirmActualPurchase(
  db: D1Database,
  principal: Principal,
  input: ConfirmActualPurchaseInput,
): Promise<ConfirmActualPurchaseResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }
  if (input.externalOrderId.trim().length < 2) {
    return { outcome: "invalid", reason: "invalid_external_order_id" };
  }
  if (!isPositiveInt(input.actualCostMinor) || !isPositiveInt(input.actualQuantity)) {
    return { outcome: "invalid", reason: "invalid_actual_cost_or_quantity" };
  }
  if (!isValidIso(input.purchasedAt)) {
    return { outcome: "invalid", reason: "invalid_purchased_at" };
  }

  const ev = await db
    .prepare("SELECT id FROM evidence_objects WHERE id = ? AND custom_reference_intent_key IS NULL")
    .bind(input.evidenceRef)
    .first<{ id: string }>();
  if (!ev) return { outcome: "evidence_missing" };

  const row = await db
    .prepare("SELECT * FROM procurement_purchase_attempts WHERE id = ?")
    .bind(input.attemptId)
    .first<PurchaseAttemptRow>();
  if (!row) return { outcome: "not_found" };
  if (row.status === "cancelled_before_purchase") return { outcome: "already_cancelled" };
  if (row.status !== "in_progress" && row.status !== "outcome_unknown") {
    return { outcome: "invalid", reason: `cannot_confirm_from_${row.status}` };
  }

  const priceDiscrepancyMinor =
    input.actualCurrency === row.approved_currency
      ? input.actualCostMinor - row.approved_ceiling_minor
      : 0;

  const feeEarnedMinor = row.agreed_fee_minor;
  const unusedPrincipalOwedMinor =
    row.authorized_principal_minor > 0
      ? Math.max(0, row.authorized_principal_minor - input.actualCostMinor)
      : 0;

  const payloadHash = await digestToken(
    JSON.stringify([
      row.id,
      input.expectedRevision,
      input.externalOrderId.trim(),
      input.actualCostMinor,
      input.actualCurrency,
      input.actualQuantity,
      input.purchasedAt,
      input.evidenceRef,
    ]),
  );

  const res = await runUpdate(db, {
    table: "procurement_purchase_attempts",
    id: row.id,
    resourceType: "procurement",
    credentialId: principal.credentialId,
    expectedRevision: input.expectedRevision,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "procurement.confirm_purchase",
      payloadHash,
    },
    set: {
      status: "confirmed_purchased",
      external_order_id: input.externalOrderId.trim(),
      actual_cost_minor: input.actualCostMinor,
      actual_currency: input.actualCurrency,
      actual_quantity: input.actualQuantity,
      purchased_at: input.purchasedAt,
      evidence_ref: input.evidenceRef,
      price_discrepancy_minor: priceDiscrepancyMinor,
      fee_earned_minor: feeEarnedMinor,
      unused_principal_owed_minor: unusedPrincipalOwedMinor,
      updated_at: new Date().toISOString(),
    },
    events: [customerNoticeSource("purchased")],
    audit: {
      actual_cost_minor: input.actualCostMinor,
      fee_earned_minor: feeEarnedMinor,
      unused_owed_minor: unusedPrincipalOwedMinor,
    },
    result: {
      attemptId: row.id,
      externalOrderId: input.externalOrderId.trim(),
      actualCostMinor: input.actualCostMinor,
      priceDiscrepancyMinor,
      feeEarnedMinor,
      unusedPrincipalOwedMinor,
      revision: input.expectedRevision + 1,
    },
  });

  if (res.outcome === "applied") {
    return {
      outcome: "applied",
      attemptId: row.id,
      status: "confirmed_purchased",
      externalOrderId: input.externalOrderId.trim(),
      actualCostMinor: input.actualCostMinor,
      priceDiscrepancyMinor,
      feeEarnedMinor,
      unusedPrincipalOwedMinor,
      revision: res.revision,
    };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as {
      attemptId: string;
      externalOrderId: string;
      actualCostMinor: number;
      priceDiscrepancyMinor: number;
      feeEarnedMinor: number;
      unusedPrincipalOwedMinor: number;
      revision: number;
    });
    return {
      outcome: "replayed",
      attemptId: prev?.attemptId ?? row.id,
      status: "confirmed_purchased",
      externalOrderId: prev?.externalOrderId ?? input.externalOrderId.trim(),
      actualCostMinor: prev?.actualCostMinor ?? input.actualCostMinor,
      priceDiscrepancyMinor: prev?.priceDiscrepancyMinor ?? priceDiscrepancyMinor,
      feeEarnedMinor: prev?.feeEarnedMinor ?? feeEarnedMinor,
      unusedPrincipalOwedMinor: prev?.unusedPrincipalOwedMinor ?? unusedPrincipalOwedMinor,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function cancelBeforePurchase(
  db: D1Database,
  principal: Principal,
  input: CancelBeforePurchaseInput,
): Promise<CancelBeforePurchaseResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!operationKeySchema.safeParse(input.operationKey).success) {
    return { outcome: "invalid", reason: "invalid_operation_key" };
  }

  const row = await db
    .prepare("SELECT * FROM procurement_purchase_attempts WHERE id = ?")
    .bind(input.attemptId)
    .first<PurchaseAttemptRow>();
  if (!row) return { outcome: "not_found" };
  if (row.status === "confirmed_purchased") {
    return { outcome: "already_purchased", externalOrderId: row.external_order_id };
  }
  if (row.status !== "in_progress" && row.status !== "outcome_unknown") {
    return { outcome: "invalid", reason: `cannot_cancel_from_${row.status}` };
  }

  const refundOwedMinor = row.total_customer_paid_minor;
  const payloadHash = await digestToken(
    JSON.stringify([row.id, "cancelled_before_purchase", input.expectedRevision, refundOwedMinor]),
  );

  const res = await runUpdate(db, {
    table: "procurement_purchase_attempts",
    id: row.id,
    resourceType: "procurement",
    credentialId: principal.credentialId,
    expectedRevision: input.expectedRevision,
    operation: {
      key: input.operationKey,
      actor: principal.ref,
      action: "procurement.cancel_purchase",
      payloadHash,
    },
    set: {
      status: "cancelled_before_purchase",
      fee_earned_minor: 0,
      unused_principal_owed_minor: refundOwedMinor,
      updated_at: new Date().toISOString(),
    },
    audit: { refund_owed_minor: refundOwedMinor },
    result: { attemptId: row.id, refundOwedMinor, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied") {
    return {
      outcome: "applied",
      attemptId: row.id,
      status: "cancelled_before_purchase",
      feeEarnedMinor: 0,
      refundOwedMinor,
      revision: res.revision,
    };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { attemptId: string; refundOwedMinor: number; revision: number });
    return {
      outcome: "replayed",
      attemptId: prev?.attemptId ?? row.id,
      status: "cancelled_before_purchase",
      feeEarnedMinor: 0,
      refundOwedMinor: prev?.refundOwedMinor ?? refundOwedMinor,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function getProcurementPurchaseState(
  db: D1Database,
  taskId: string,
): Promise<{ sources: ProcurementSourceRow[]; attempts: PurchaseAttemptRow[] }> {
  const srcRes = await db
    .prepare("SELECT * FROM procurement_sources WHERE task_id = ? ORDER BY is_primary DESC, created_at ASC")
    .bind(taskId)
    .all<ProcurementSourceRow>();
  const attRes = await db
    .prepare("SELECT * FROM procurement_purchase_attempts WHERE task_id = ? ORDER BY created_at ASC")
    .bind(taskId)
    .all<PurchaseAttemptRow>();
  return {
    sources: srcRes.results ?? [],
    attempts: attRes.results ?? [],
  };
}
