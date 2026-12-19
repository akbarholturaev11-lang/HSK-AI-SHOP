// Step 10.5. Single-transaction conditional reserve, applicable single-use
// order capital, payable intention lifecycle, stock-funded work guard, and
// safe expiry protection for uncertain funds (PLAN S08.05a;
// migration 0044_atomic_reserve_intentions.sql).
//
// Invariants:
// - Conditional reserve, applicable single-use order capital, and payable
//   intention commit in ONE atomic transaction guarded by
//   finance_capacity_pools.revision.
// - Two simultaneous 400 exposures racing against 500 free capacity: only ONE
//   can win; the second gets conflict or insufficient_capacity.
// - Retrying the same operation key replays idempotently without holding twice.
// - Order-specific capital can only be applied ONCE to its own order
//   (source_order_ref === reference_id); no unrelated principal funding and no
//   customer capital for stock-funded work.
// - Stock-funded work uses the exact same shared capacity guard.
// - Release happens ONLY after actual disposition (committed or cancelled with
//   no funds) OR safe expiry with funds_certainty === 'none'.
// - Expiry when funds_certainty is 'uncertain' or 'actual_received' CANNOT
//   release capacity; it transitions the intention to 'held_uncertain_funds'
//   while keeping the capacity reservation active.

import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runUpdate, storedResult } from "../operations";
import {
  computeAvailableCapacity,
  evaluateExposureCapacity,
  releaseCapacityReservation,
  type CapacityPurpose,
  type FundingSource,
} from "./capacity";

export type IntentionKind =
  | "salam_order_instruction"
  | "custom_agency_instruction"
  | "stock_funded_work"
  | "buyout_instruction";

export type OrderCapitalSource = "salam_order_deposit" | "custom_agency_principal";
export type FundsCertainty = "none" | "uncertain" | "actual_received";
export type IntentionState =
  | "active"
  | "committed"
  | "released"
  | "expired_released"
  | "held_uncertain_funds";

export interface OrderCapitalInput {
  sourceOrderRef: string;
  capitalSource: OrderCapitalSource;
  amountTjsMinor: number;
}

export interface CreateAtomicReserveInput {
  key: string;
  expectedPoolRevision: number;
  intentionKind: IntentionKind;
  referenceId: string;
  totalExposureTjsMinor: number;
  orderCapital?: OrderCapitalInput;
  expiresAt: string;
}

export interface PayableIntentionRow {
  id: string;
  intention_kind: IntentionKind;
  reference_id: string;
  total_exposure_tjs_minor: number;
  order_capital_applied_minor: number;
  residual_owner_reserve_minor: number;
  reservation_id: string | null;
  funds_certainty: FundsCertainty;
  state: IntentionState;
  expires_at: string;
  disposition_ref: string | null;
  actor_ref: string;
  created_at: string;
  resolved_at: string | null;
  revision: number;
  last_operation_key: string;
}

interface StoredCreatePayload {
  intentionId: string;
  reservationId: string | null;
  orderCapitalApplicationId: string | null;
  poolRevision: number;
  residualOwnerReserveMinor: number;
  orderCapitalAppliedMinor: number;
  remainingAvailableMinor: number;
}

export type CreateAtomicReserveResult =
  | ({ outcome: "applied" } & StoredCreatePayload)
  | ({ outcome: "replayed" } & StoredCreatePayload)
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "missing_funding_config" }
  | { outcome: "insufficient_capacity"; availableTjsMinor: number }
  | { outcome: "insufficient_agency_funds" }
  | { outcome: "already_reserved" }
  | { outcome: "order_capital_already_applied" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface MarkIntentionFundsInput {
  key: string;
  intentionId: string;
  expectedRevision: number;
  fundsCertainty: "uncertain" | "actual_received";
}

export type MarkIntentionFundsResult =
  | { outcome: "applied"; revision: number; fundsCertainty: "uncertain" | "actual_received" }
  | { outcome: "replayed"; revision: number; fundsCertainty: "uncertain" | "actual_received" }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface DisposeIntentionInput {
  key: string;
  intentionId: string;
  expectedRevision: number;
  disposition: "committed" | "cancelled_no_funds";
  dispositionRef: string;
  resolvedAt: string;
}

export type DisposeIntentionResult =
  | { outcome: "applied"; state: "committed" | "released"; reservationState: "consumed" | "released" | null }
  | { outcome: "replayed"; state: "committed" | "released"; reservationState: "consumed" | "released" | null }
  | { outcome: "cannot_release_uncertain_or_actual_funds"; fundsCertainty: FundsCertainty }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface ExpireIntentionInput {
  key: string;
  intentionId: string;
  expectedRevision: number;
  now: Date;
}

export type ExpireIntentionResult =
  | { outcome: "expired_released"; reservationReleased: boolean }
  | { outcome: "held_uncertain_funds"; fundsCertainty: FundsCertainty; reservationStillActive: true }
  | { outcome: "not_expired"; expiresAt: string }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

function mapCapacityPurpose(kind: IntentionKind): CapacityPurpose {
  switch (kind) {
    case "salam_order_instruction":
      return "china_catalog_exposure";
    case "custom_agency_instruction":
      return "agency_funded_expense";
    case "stock_funded_work":
      return "owner_procurement";
    case "buyout_instruction":
      return "buyout_exposure";
  }
}

function parseStoredCreate(raw: unknown): StoredCreatePayload {
  const o = raw as Record<string, unknown>;
  return {
    intentionId: String(o.intentionId),
    reservationId: o.reservationId === null ? null : String(o.reservationId),
    orderCapitalApplicationId: o.orderCapitalApplicationId === null ? null : String(o.orderCapitalApplicationId),
    poolRevision: Number(o.poolRevision),
    residualOwnerReserveMinor: Number(o.residualOwnerReserveMinor),
    orderCapitalAppliedMinor: Number(o.orderCapitalAppliedMinor),
    remainingAvailableMinor: Number(o.remainingAvailableMinor),
  };
}

/**
 * Atomically reserves residual owner capacity (if any), applies single-use
 * order-specific capital (if any), and records the payable intention in ONE
 * D1 transaction guarded by finance_capacity_pools.revision.
 */
export async function createAtomicReserveIntention(
  db: D1Database,
  principal: Principal,
  input: CreateAtomicReserveInput,
): Promise<CreateAtomicReserveResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (!Number.isSafeInteger(input.totalExposureTjsMinor) || input.totalExposureTjsMinor <= 0) {
    return { outcome: "invalid", reason: "total_exposure_must_be_positive" };
  }
  if (input.referenceId.trim().length === 0 || input.referenceId.length > 80) {
    return { outcome: "invalid", reason: "invalid_reference_id" };
  }
  if (Number.isNaN(Date.parse(input.expiresAt))) {
    return { outcome: "invalid", reason: "invalid_expires_at" };
  }

  // Validate order-specific capital rules before any DB writes
  if (input.orderCapital !== undefined) {
    if (!Number.isSafeInteger(input.orderCapital.amountTjsMinor) || input.orderCapital.amountTjsMinor <= 0) {
      return { outcome: "invalid", reason: "order_capital_must_be_positive" };
    }
    if (input.intentionKind === "stock_funded_work") {
      return { outcome: "invalid", reason: "customer_capital_forbidden_for_stock" };
    }
    if (input.orderCapital.sourceOrderRef !== input.referenceId) {
      return { outcome: "invalid", reason: "unrelated_principal_forbidden" };
    }
    if (
      input.intentionKind === "custom_agency_instruction" &&
      input.orderCapital.capitalSource !== "custom_agency_principal"
    ) {
      return { outcome: "invalid", reason: "custom_requires_agency_principal" };
    }
    if (
      (input.intentionKind === "salam_order_instruction" || input.intentionKind === "buyout_instruction") &&
      input.orderCapital.capitalSource !== "salam_order_deposit"
    ) {
      return { outcome: "invalid", reason: "salam_cannot_use_agency_principal" };
    }
  }

  const payloadHash = await digestToken(
    JSON.stringify([
      "reserve.intention_create",
      input.expectedPoolRevision,
      input.intentionKind,
      input.referenceId,
      input.totalExposureTjsMinor,
      input.orderCapital ?? null,
      input.expiresAt,
    ]),
  );

  // Idempotent retry check BEFORE capacity/duplicate checks so retry never holds twice
  const existingOp = await db
    .prepare(
      "SELECT payload_hash, actor, action, resource_type, expected_revision, result FROM operation_journal WHERE operation_key = ?",
    )
    .bind(input.key)
    .first<{
      payload_hash: string;
      actor: string;
      action: string;
      resource_type: string;
      expected_revision: number;
      result: string | null;
    }>();
  if (existingOp !== null) {
    const same =
      existingOp.payload_hash === payloadHash &&
      existingOp.actor === principal.ref &&
      existingOp.action === "reserve.intention_create" &&
      existingOp.resource_type === "finance_capacity_pools" &&
      existingOp.expected_revision === input.expectedPoolRevision;
    if (!same) return { outcome: "key_reused" };
    if (existingOp.result !== null) {
      return { outcome: "replayed", ...parseStoredCreate(JSON.parse(existingOp.result) as unknown) };
    }
  }

  // Prevent duplicate active intention for same kind + referenceId
  const dupIntention = await db
    .prepare(
      "SELECT 1 AS ok FROM payable_intentions WHERE intention_kind = ? AND reference_id = ? AND state IN ('active', 'held_uncertain_funds')",
    )
    .bind(input.intentionKind, input.referenceId)
    .first<{ ok: number }>();
  if (dupIntention !== null) return { outcome: "already_reserved" };

  // Enforce single-use order capital (cannot apply twice to same order)
  if (input.orderCapital !== undefined) {
    const usedCap = await db
      .prepare("SELECT 1 AS ok FROM order_capital_applications WHERE order_ref = ?")
      .bind(input.referenceId)
      .first<{ ok: number }>();
    if (usedCap !== null) return { outcome: "order_capital_already_applied" };
  }

  const snapshot = await computeAvailableCapacity(db);
  if (snapshot.pool_revision !== input.expectedPoolRevision) return { outcome: "conflict" };

  let fundingSource: FundingSource;
  let orderCapitalAppliedMinor: number;
  let residualOwnerReserveMinor: number;
  let reservationAmountMinor: number;

  if (input.intentionKind === "custom_agency_instruction") {
    fundingSource = "customer_agency_principal";
    const agencyFunds = input.orderCapital?.amountTjsMinor ?? 0;
    const check = evaluateExposureCapacity(snapshot, {
      fundingSource: "customer_agency_principal",
      amountTjsMinor: input.totalExposureTjsMinor,
      verifiedAgencyFundsMinor: agencyFunds,
    });
    if (!check.allowed) return { outcome: "insufficient_agency_funds" };
    orderCapitalAppliedMinor = input.totalExposureTjsMinor;
    residualOwnerReserveMinor = 0;
    reservationAmountMinor = input.totalExposureTjsMinor;
  } else {
    fundingSource = "owner_discretionary";
    orderCapitalAppliedMinor = Math.min(input.totalExposureTjsMinor, input.orderCapital?.amountTjsMinor ?? 0);
    residualOwnerReserveMinor = input.totalExposureTjsMinor - orderCapitalAppliedMinor;
    reservationAmountMinor = residualOwnerReserveMinor;

    if (residualOwnerReserveMinor > 0) {
      const check = evaluateExposureCapacity(snapshot, {
        fundingSource: "owner_discretionary",
        amountTjsMinor: residualOwnerReserveMinor,
      });
      if (!check.allowed) {
        if (check.reason === "missing_funding_config") return { outcome: "missing_funding_config" };
        if (check.reason === "insufficient_capacity") {
          return { outcome: "insufficient_capacity", availableTjsMinor: snapshot.available_tjs_minor };
        }
        return { outcome: "invalid", reason: check.reason };
      }
    }
  }

  const intentionId = `int_${(await digestToken(`int:${input.key}:${input.referenceId}`)).slice(0, 24)}`;
  const reservationId =
    reservationAmountMinor > 0
      ? `cap_${(await digestToken(`cap:${input.key}:${input.referenceId}`)).slice(0, 24)}`
      : null;
  const orderCapitalApplicationId =
    orderCapitalAppliedMinor > 0
      ? `oca_${(await digestToken(`oca:${input.key}:${input.referenceId}`)).slice(0, 24)}`
      : null;

  const nextPoolRevision = input.expectedPoolRevision + 1;
  const remainingAvailableMinor =
    fundingSource === "owner_discretionary"
      ? snapshot.available_tjs_minor - residualOwnerReserveMinor
      : snapshot.available_tjs_minor;

  const rows: { table: string; values: Record<string, string | number | null> }[] = [];

  if (reservationId !== null) {
    rows.push({
      table: "capacity_reservations",
      values: {
        id: reservationId,
        pool_id: "owner_tjs",
        purpose: mapCapacityPurpose(input.intentionKind),
        funding_source: fundingSource,
        reference_id: input.referenceId,
        amount_tjs_minor: reservationAmountMinor,
        settings_version: snapshot.settings.version,
        state: "active",
        actor_ref: principal.ref,
        revision: 1,
        last_operation_key: input.key,
      },
    });
  }

  rows.push({
    table: "payable_intentions",
    values: {
      id: intentionId,
      intention_kind: input.intentionKind,
      reference_id: input.referenceId,
      total_exposure_tjs_minor: input.totalExposureTjsMinor,
      order_capital_applied_minor: orderCapitalAppliedMinor,
      residual_owner_reserve_minor: residualOwnerReserveMinor,
      reservation_id: reservationId,
      funds_certainty: "none",
      state: "active",
      expires_at: input.expiresAt,
      disposition_ref: null,
      actor_ref: principal.ref,
      revision: 1,
      last_operation_key: input.key,
    },
  });

  if (orderCapitalApplicationId !== null && input.orderCapital !== undefined) {
    rows.push({
      table: "order_capital_applications",
      values: {
        id: orderCapitalApplicationId,
        order_ref: input.referenceId,
        source_order_ref: input.orderCapital.sourceOrderRef,
        capital_source: input.orderCapital.capitalSource,
        applied_amount_tjs_minor: orderCapitalAppliedMinor,
        intention_id: intentionId,
        actor_ref: principal.ref,
        revision: 1,
        last_operation_key: input.key,
      },
    });
  }

  const storedPayload: StoredCreatePayload = {
    intentionId,
    reservationId,
    orderCapitalApplicationId,
    poolRevision: nextPoolRevision,
    residualOwnerReserveMinor,
    orderCapitalAppliedMinor,
    remainingAvailableMinor,
  };

  const res = await runUpdate(db, {
    table: "finance_capacity_pools",
    id: "owner_tjs",
    expectedRevision: input.expectedPoolRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    pauseScopes: ["new_orders"],
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "reserve.intention_create",
      payloadHash,
    },
    rows,
    audit: {
      kind: input.intentionKind,
      total_minor: input.totalExposureTjsMinor,
      residual_minor: residualOwnerReserveMinor,
    },
    result: storedPayload,
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", ...storedPayload, poolRevision: res.revision };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseStoredCreate);
    return { outcome: "replayed", ...(prev ?? storedPayload) };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

/**
 * Marks funds certainty on an active intention ('uncertain' or 'actual_received').
 * Once marked, expiry CANNOT release the reservation until actual disposition.
 */
export async function markIntentionFundsState(
  db: D1Database,
  principal: Principal,
  input: MarkIntentionFundsInput,
): Promise<MarkIntentionFundsResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const row = await db
    .prepare("SELECT id, state FROM payable_intentions WHERE id = ?")
    .bind(input.intentionId)
    .first<{ id: string; state: string }>();
  if (row === null) return { outcome: "not_found" };

  const payloadHash = await digestToken(
    JSON.stringify(["reserve.funds_mark", input.intentionId, input.expectedRevision, input.fundsCertainty]),
  );

  const res = await runUpdate(db, {
    table: "payable_intentions",
    id: input.intentionId,
    expectedRevision: input.expectedRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    conditions: [{ column: "state", op: "=", value: "active" }],
    set: { funds_certainty: input.fundsCertainty },
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "reserve.funds_mark",
      payloadHash,
    },
    audit: { certainty: input.fundsCertainty },
    result: { fundsCertainty: input.fundsCertainty },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", revision: res.revision, fundsCertainty: input.fundsCertainty };
  }
  if (res.outcome === "replayed") {
    return { outcome: "replayed", revision: res.revision, fundsCertainty: input.fundsCertainty };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

/**
 * Releases or commits a payable intention ONLY after actual disposition.
 * Refuses to release when funds_certainty is 'uncertain' or 'actual_received'.
 */
export async function disposeIntention(
  db: D1Database,
  principal: Principal,
  input: DisposeIntentionInput,
): Promise<DisposeIntentionResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (input.dispositionRef.trim().length === 0) {
    return { outcome: "invalid", reason: "disposition_ref_required" };
  }

  const row = await db
    .prepare("SELECT * FROM payable_intentions WHERE id = ?")
    .bind(input.intentionId)
    .first<PayableIntentionRow>();
  if (row === null) return { outcome: "not_found" };

  if (input.disposition === "cancelled_no_funds" && row.funds_certainty !== "none") {
    return { outcome: "cannot_release_uncertain_or_actual_funds", fundsCertainty: row.funds_certainty };
  }

  const targetState = input.disposition === "committed" ? "committed" : "released";
  const targetResState = input.disposition === "committed" ? "consumed" : "released";

  const payloadHash = await digestToken(
    JSON.stringify([
      "reserve.dispose",
      input.intentionId,
      input.expectedRevision,
      input.disposition,
      input.dispositionRef,
      input.resolvedAt,
    ]),
  );

  const res = await runUpdate(db, {
    table: "payable_intentions",
    id: input.intentionId,
    expectedRevision: input.expectedRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    set: {
      state: targetState,
      disposition_ref: input.dispositionRef.trim(),
      resolved_at: input.resolvedAt,
    },
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "reserve.dispose",
      payloadHash,
    },
    audit: { to_state: targetState },
    result: { state: targetState },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    if (row.reservation_id !== null) {
      const cap = await db
        .prepare("SELECT revision, state FROM capacity_reservations WHERE id = ?")
        .bind(row.reservation_id)
        .first<{ revision: number; state: string }>();
      if (cap !== null && cap.state === "active") {
        await releaseCapacityReservation(db, principal, {
          key: `${input.key}_cap`,
          reservationId: row.reservation_id,
          expectedRevision: cap.revision,
          toState: targetResState,
          resolvedAt: input.resolvedAt,
        });
      }
    }
    return {
      outcome: res.outcome,
      state: targetState,
      reservationState: row.reservation_id !== null ? targetResState : null,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

/**
 * Handles intention expiry safely:
 * - If funds_certainty is 'uncertain' or 'actual_received', CANNOT release
 *   capacity; marks intention 'held_uncertain_funds' and keeps reservation active.
 * - Only when funds_certainty === 'none' does expiry release capacity.
 */
export async function expireIntention(
  db: D1Database,
  principal: Principal,
  input: ExpireIntentionInput,
): Promise<ExpireIntentionResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const row = await db
    .prepare("SELECT * FROM payable_intentions WHERE id = ?")
    .bind(input.intentionId)
    .first<PayableIntentionRow>();
  if (row === null) return { outcome: "not_found" };

  const nowIso = input.now.toISOString();
  if (Date.parse(nowIso) < Date.parse(row.expires_at)) {
    return { outcome: "not_expired", expiresAt: row.expires_at };
  }

  // Uncertain or actual funds -> NEVER release reservation; hold for disposition
  if (row.funds_certainty !== "none") {
    const payloadHash = await digestToken(
      JSON.stringify(["reserve.expire.hold", input.intentionId, input.expectedRevision]),
    );
    const holdRes = await runUpdate(db, {
      table: "payable_intentions",
      id: input.intentionId,
      expectedRevision: input.expectedRevision,
      resourceType: "payment",
      credentialId: principal.credentialId,
      conditions: [{ column: "state", op: "=", value: "active" }],
      set: { state: "held_uncertain_funds" },
      operation: {
        key: input.key,
        actor: principal.ref,
        action: "reserve.expire",
        payloadHash,
      },
      audit: { to_state: "held_uncertain_funds" },
      result: { state: "held_uncertain_funds" },
    });
    if (holdRes.outcome === "applied" || holdRes.outcome === "replayed") {
      return {
        outcome: "held_uncertain_funds",
        fundsCertainty: row.funds_certainty,
        reservationStillActive: true,
      };
    }
    if (holdRes.outcome === "step_up_required") return { outcome: "forbidden" };
    return { outcome: holdRes.outcome };
  }

  // No actual/uncertain funds -> safe to expire and release capacity
  const payloadHash = await digestToken(
    JSON.stringify(["reserve.expire.release", input.intentionId, input.expectedRevision]),
  );
  const expRes = await runUpdate(db, {
    table: "payable_intentions",
    id: input.intentionId,
    expectedRevision: input.expectedRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    conditions: [{ column: "state", op: "=", value: "active" }],
    set: { state: "expired_released", resolved_at: nowIso },
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "reserve.expire",
      payloadHash,
    },
    audit: { to_state: "expired_released" },
    result: { state: "expired_released" },
  });

  if (expRes.outcome === "applied" || expRes.outcome === "replayed") {
    let released = false;
    if (row.reservation_id !== null) {
      const cap = await db
        .prepare("SELECT revision, state FROM capacity_reservations WHERE id = ?")
        .bind(row.reservation_id)
        .first<{ revision: number; state: string }>();
      if (cap !== null && cap.state === "active") {
        const rel = await releaseCapacityReservation(db, principal, {
          key: `${input.key}_cap`,
          reservationId: row.reservation_id,
          expectedRevision: cap.revision,
          toState: "released",
          resolvedAt: nowIso,
        });
        released = rel.outcome === "applied" || rel.outcome === "replayed";
      }
    }
    return { outcome: "expired_released", reservationReleased: released };
  }
  if (expRes.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: expRes.outcome };
}

export async function getPayableIntention(
  db: D1Database,
  intentionId: string,
): Promise<PayableIntentionRow | null> {
  return db.prepare("SELECT * FROM payable_intentions WHERE id = ?").bind(intentionId).first<PayableIntentionRow>();
}
