// Step 10.2. Owner-only versioned finance settings (budget, protected reserve,
// margin thresholds) and atomic discretionary capacity calculation & reservation
// (PLAN S08.05a, A06.5; migration 0041_finance_capacity.sql).
//
// Core formula (S08.05a):
//   B = verified usable discretionary liquidity in TJS minor units
//       (cash - customer_advances - agency_principal - refund_liabilities),
//       strictly excluding protected funds, pending LakLak receivables and inventory.
//   R = owner-configured nonnegative fixed protected reserve (TJS minor units).
//   C = active same-pool owner discretionary reservations counted once.
//   A = max(0, B - R - C) (also bounded by budget_tjs_minor - C when budget is set).
//
// Invariants:
// - Initial budget and reserve are unset (null); missing funding holds new
//   owner-funded exposure rather than inventing a spendable balance.
// - Margin defaults: minimum 20% (2000 bps), target 30% (3000 bps), with
//   0 <= minimum <= target < 100% (10000 bps).
// - Raising reserve above available liquidity blocks new owner-funded exposure
//   and sets shortageAlert=true, while leaving existing obligations, owed
//   refunds and fully funded eligible Custom agency expenses untouched.
// - Atomic reservation uses finance_capacity_pools.revision via runUpdate so
//   two competing proposals cannot double-allocate the same discretionary funds.

import { digestToken } from "../auth/credentials";
import { actorLabel, type Principal } from "../auth/policy";
import { payloadHash as approvalHash } from "../auth/operator";
import { createStepUpBody, type StepUpCreateResult } from "../db";
import { runCreate, runStepUpCreate, runUpdate, storedResult } from "../operations";
import { summarizeLedger } from "./ledger";

export const DEFAULT_MIN_MARGIN_BPS = 2000;
export const DEFAULT_TARGET_MARGIN_BPS = 3000;

export type CapacityPurpose =
  | "china_catalog_exposure"
  | "owner_procurement"
  | "buyout_exposure"
  | "agency_funded_expense";

export type FundingSource = "owner_discretionary" | "customer_agency_principal";

export interface FinanceSettings {
  id: string | null;
  version: number;
  budget_tjs_minor: number | null;
  protected_reserve_tjs_minor: number | null;
  min_margin_bps: number;
  target_margin_bps: number;
  note: string | null;
  actor_ref: string | null;
  effective_at: string | null;
}

export interface UpdateFinanceSettingsInput {
  key: string;
  expectedVersion: number;
  budgetTjsMinor: number | null;
  protectedReserveTjsMinor: number | null;
  minMarginBps: number;
  targetMarginBps: number;
  note?: string;
  effectiveAt: string;
  /** The owner's one-use passkey approval of this exact request body. */
  ownerApproval?: { receipt: string; body: Readonly<Record<string, unknown>> };
}

const SETTINGS_ACTION = "finance.settings_update";
export const FINANCE_SETTINGS_TARGET = "shop-finance-settings";

export type UpdateFinanceSettingsResult =
  | { outcome: "applied"; settings: FinanceSettings }
  | { outcome: "replayed"; settings: FinanceSettings }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "step_up_required" }
  | { outcome: "key_reused" };

export interface CapacitySnapshot {
  pool_id: "owner_tjs";
  pool_revision: number;
  settings: FinanceSettings;
  verified_discretionary_liquidity_minor: number; // B
  protected_reserve_minor: number | null; // R
  outstanding_commitments_minor: number; // C
  budget_tjs_minor: number | null;
  available_tjs_minor: number; // A
  funding_ready: boolean;
  hold_reason: "missing_funding_or_reserve" | null;
  shortage_alert: boolean;
  has_recorded_tjs_cash: boolean;
  has_unusable_tjs_capacity_evidence: boolean;
  owed_refunds_minor: number;
  protected_customer_funds_minor: number;
  excluded_receivables_minor: number;
  excluded_inventory_minor: number;
}

export interface ExposureCheckRequest {
  fundingSource: FundingSource;
  amountTjsMinor: number;
  /** Verified customer-supplied agency funds available for this order. */
  verifiedAgencyFundsMinor?: number;
}

export type ExposureCheckResult =
  | { allowed: true; usesOwnerPool: boolean; remainingAfterMinor?: number }
  | { allowed: false; reason: "invalid_amount" | "missing_funding_config" | "insufficient_capacity" | "insufficient_agency_funds" };

export interface ReserveCapacityInput {
  key: string;
  expectedPoolRevision: number;
  purpose: CapacityPurpose;
  fundingSource: FundingSource;
  referenceId: string;
  amountTjsMinor: number;
  verifiedAgencyFundsMinor?: number;
}

export type ReserveCapacityResult =
  | { outcome: "applied"; reservationId: string; poolRevision: number; remainingAvailableMinor: number }
  | { outcome: "replayed"; reservationId: string; poolRevision: number; remainingAvailableMinor: number }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "missing_funding_config" }
  | { outcome: "insufficient_capacity"; availableTjsMinor: number }
  | { outcome: "insufficient_agency_funds" }
  | { outcome: "already_reserved" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface ReleaseCapacityInput {
  key: string;
  reservationId: string;
  expectedRevision: number;
  toState: "released" | "consumed";
  resolvedAt: string;
}

export type ReleaseCapacityResult =
  | { outcome: "applied"; revision: number; state: "released" | "consumed" }
  | { outcome: "replayed"; revision: number; state: "released" | "consumed" }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export interface LiquidityStressInput {
  verifiedLiquidityMinor: number; // B
  protectedReserveMinor: number; // R
  outstandingCommitmentsMinor: number; // C
  dueRefundsMinor: number;
  fxShockMinor: number;
  supplierAndFreightShockMinor: number;
  expectedLossMinor: number;
}

export interface LiquidityStressResult {
  baseline_available_minor: number;
  stressed_liquidity_minor: number;
  stressed_available_minor: number;
  refunds_fully_covered: boolean;
  reserve_breached: boolean;
  shortfall_minor: number;
}

function isIsoInstant(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(s) && !Number.isNaN(Date.parse(s));
}

export function validateMarginThresholds(minMarginBps: number, targetMarginBps: number): string | null {
  if (!Number.isSafeInteger(minMarginBps) || !Number.isSafeInteger(targetMarginBps)) {
    return "margin_must_be_integer_bps";
  }
  if (minMarginBps < 0 || minMarginBps >= 10000) return "min_margin_out_of_range";
  if (targetMarginBps < minMarginBps || targetMarginBps >= 10000) return "target_margin_out_of_range";
  return null;
}

/** Pure formula for S08.05a: A = max(0, B - R - C), bounded by budget when set. */
export function calculateAvailableDiscretionary(params: {
  verifiedLiquidityMinor: number;
  protectedReserveMinor: number | null;
  outstandingCommitmentsMinor: number;
  budgetTjsMinor: number | null;
}): { availableMinor: number; fundingReady: boolean; shortageAlert: boolean } {
  const B = Math.max(0, params.verifiedLiquidityMinor);
  const C = Math.max(0, params.outstandingCommitmentsMinor);
  if (params.budgetTjsMinor === null || params.protectedReserveMinor === null) {
    return { availableMinor: 0, fundingReady: false, shortageAlert: false };
  }
  const R = Math.max(0, params.protectedReserveMinor);
  const rawAfterReserve = B - R - C;
  const reserveHeadroom = Math.max(0, rawAfterReserve);
  const budgetHeadroom = Math.max(0, params.budgetTjsMinor - C);
  return {
    availableMinor: Math.min(reserveHeadroom, budgetHeadroom),
    fundingReady: true,
    shortageAlert: rawAfterReserve < 0,
  };
}

export async function getCurrentFinanceSettings(db: D1Database): Promise<FinanceSettings> {
  const row = await db
    .prepare(
      "SELECT id, version, budget_tjs_minor, protected_reserve_tjs_minor, min_margin_bps, target_margin_bps, note, actor_ref, effective_at FROM finance_settings_versions ORDER BY version DESC LIMIT 1",
    )
    .first<{
      id: string;
      version: number;
      budget_tjs_minor: number | null;
      protected_reserve_tjs_minor: number | null;
      min_margin_bps: number;
      target_margin_bps: number;
      note: string | null;
      actor_ref: string;
      effective_at: string;
    }>();

  if (row === null) {
    return {
      id: null,
      version: 0,
      budget_tjs_minor: null,
      protected_reserve_tjs_minor: null,
      min_margin_bps: DEFAULT_MIN_MARGIN_BPS,
      target_margin_bps: DEFAULT_TARGET_MARGIN_BPS,
      note: null,
      actor_ref: null,
      effective_at: null,
    };
  }
  return row;
}

function parseSettingsResult(v: unknown): FinanceSettings {
  return v as FinanceSettings;
}

export async function updateFinanceSettings(
  db: D1Database,
  principal: Principal,
  input: UpdateFinanceSettingsInput,
): Promise<UpdateFinanceSettingsResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
    return { outcome: "invalid", reason: "invalid_expected_version" };
  }
  if (input.budgetTjsMinor !== null && (!Number.isSafeInteger(input.budgetTjsMinor) || input.budgetTjsMinor < 0)) {
    return { outcome: "invalid", reason: "budget_must_be_nonnegative_integer" };
  }
  if (
    input.protectedReserveTjsMinor !== null &&
    (!Number.isSafeInteger(input.protectedReserveTjsMinor) || input.protectedReserveTjsMinor < 0)
  ) {
    return { outcome: "invalid", reason: "reserve_must_be_nonnegative_integer" };
  }
  const marginErr = validateMarginThresholds(input.minMarginBps, input.targetMarginBps);
  if (marginErr !== null) return { outcome: "invalid", reason: marginErr };
  if (!isIsoInstant(input.effectiveAt)) return { outcome: "invalid", reason: "invalid_effective_at" };

  const note = input.note === undefined || input.note.trim() === "" ? null : input.note.trim();
  if (note !== null && note.length > 240) return { outcome: "invalid", reason: "note_too_long" };

  const nextVersion = input.expectedVersion + 1;
  const approval = input.ownerApproval;
  const actor = approval ? actorLabel(principal) : principal.ref;
  const payloadHash = approval
    ? await approvalHash(SETTINGS_ACTION, FINANCE_SETTINGS_TARGET, createStepUpBody(input.key, approval.body))
    : await digestToken(
      JSON.stringify([
        SETTINGS_ACTION,
        input.expectedVersion,
        input.budgetTjsMinor,
        input.protectedReserveTjsMinor,
        input.minMarginBps,
        input.targetMarginBps,
        note,
        input.effectiveAt,
      ]),
    );

  // Check replay before version conflict check.
  const existing = await db
    .prepare("SELECT payload_hash, actor, action, resource_type, expected_revision, result FROM operation_journal WHERE operation_key = ?")
    .bind(input.key)
    .first<{
      payload_hash: string;
      actor: string;
      action: string;
      resource_type: string;
      expected_revision: number;
      result: string | null;
    }>();
  if (existing !== null) {
    const same =
      existing.payload_hash === payloadHash &&
      existing.actor === actor &&
      existing.action === SETTINGS_ACTION &&
      existing.resource_type === "finance_settings_versions" &&
      existing.expected_revision === 0;
    if (!same) return { outcome: "key_reused" };
    if (existing.result !== null) {
      return { outcome: "replayed", settings: parseSettingsResult(JSON.parse(existing.result) as unknown) };
    }
  }

  const current = await getCurrentFinanceSettings(db);
  if (current.version !== input.expectedVersion) return { outcome: "conflict" };

  const id = `fsv_${(await digestToken(`fsv:${nextVersion}:${input.key}`)).slice(0, 24)}`;
  const settings: FinanceSettings = {
    id,
    version: nextVersion,
    budget_tjs_minor: input.budgetTjsMinor,
    protected_reserve_tjs_minor: input.protectedReserveTjsMinor,
    min_margin_bps: input.minMarginBps,
    target_margin_bps: input.targetMarginBps,
    note,
    actor_ref: principal.ref,
    effective_at: input.effectiveAt,
  };

  const command = {
    table: "finance_settings_versions",
    id,
    resourceType: "payment",
    values: {
      version: nextVersion,
      budget_tjs_minor: input.budgetTjsMinor,
      protected_reserve_tjs_minor: input.protectedReserveTjsMinor,
      min_margin_bps: input.minMarginBps,
      target_margin_bps: input.targetMarginBps,
      note,
      actor_ref: principal.ref,
      effective_at: input.effectiveAt,
    },
    audit: {
      version: nextVersion,
      min_margin_bps: input.minMarginBps,
      target_margin_bps: input.targetMarginBps,
    },
    result: settings,
  };
  let res: StepUpCreateResult;
  try {
    res = approval
      ? await runStepUpCreate(db, {
        ...command, credentialId: principal.credentialId, stepUpReceiptId: approval.receipt,
        operation: { key: input.key, actor, action: SETTINGS_ACTION },
        approval: { target: FINANCE_SETTINGS_TARGET, body: approval.body },
      })
      : await runCreate(db, {
        ...command, credentialId: principal.credentialId,
        operation: { key: input.key, actor, action: SETTINGS_ACTION, payloadHash },
      });
  } catch (error) {
    // `version` is unique, so of two saves over the same version one loses.
    if ((await getCurrentFinanceSettings(db)).version !== input.expectedVersion) return { outcome: "conflict" };
    throw error;
  }

  if (res.outcome === "applied") return { outcome: "applied", settings };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseSettingsResult);
    return { outcome: "replayed", settings: prev ?? settings };
  }
  return { outcome: res.outcome };
}

export async function computeAvailableCapacity(db: D1Database, capacityEvidenceAsOf?: string): Promise<CapacitySnapshot> {
  const [settings, ledger, poolRow, activeCommitRow] = await Promise.all([
    getCurrentFinanceSettings(db),
    summarizeLedger(db, { currency: "TJS", ...(capacityEvidenceAsOf === undefined ? {} : { capacityEvidenceAsOf }) }),
    db.prepare("SELECT revision FROM finance_capacity_pools WHERE id = 'owner_tjs'").first<{ revision: number }>(),
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_tjs_minor), 0) AS total FROM capacity_reservations WHERE pool_id = 'owner_tjs' AND funding_source = 'owner_discretionary' AND state = 'active'",
      )
      .first<{ total: number }>(),
  ]);

  const protectedCustomerFunds =
    Math.max(0, ledger.customer_advances_liability_minor) +
    Math.max(0, ledger.agency_principal_liability_minor);
  const owedRefunds = Math.max(0, ledger.refund_liability_minor);

  // B: verified usable discretionary liquidity only. Excludes customer advances,
  // agency principal funds, owed refunds, pending receivables and inventory.
  const B = Math.max(0, ledger.cash_minor - protectedCustomerFunds - owedRefunds);
  const C = activeCommitRow?.total ?? 0;

  const calc = calculateAvailableDiscretionary({
    verifiedLiquidityMinor: B,
    protectedReserveMinor: settings.protected_reserve_tjs_minor,
    outstandingCommitmentsMinor: C,
    budgetTjsMinor: settings.budget_tjs_minor,
  });

  return {
    pool_id: "owner_tjs",
    pool_revision: poolRow?.revision ?? 1,
    settings,
    verified_discretionary_liquidity_minor: B,
    protected_reserve_minor: settings.protected_reserve_tjs_minor,
    outstanding_commitments_minor: C,
    budget_tjs_minor: settings.budget_tjs_minor,
    available_tjs_minor: calc.availableMinor,
    funding_ready: calc.fundingReady,
    hold_reason: calc.fundingReady ? null : "missing_funding_or_reserve",
    shortage_alert: calc.shortageAlert,
    has_recorded_tjs_cash: ledger.has_recorded_cash_movement,
    has_unusable_tjs_capacity_evidence: ledger.has_unusable_capacity_evidence,
    owed_refunds_minor: owedRefunds,
    protected_customer_funds_minor: protectedCustomerFunds,
    excluded_receivables_minor: Math.max(0, ledger.receivables_minor),
    excluded_inventory_minor: Math.max(0, ledger.inventory_minor),
  };
}

export function evaluateExposureCapacity(
  snapshot: CapacitySnapshot,
  req: ExposureCheckRequest,
): ExposureCheckResult {
  if (!Number.isSafeInteger(req.amountTjsMinor) || req.amountTjsMinor <= 0) {
    return { allowed: false, reason: "invalid_amount" };
  }
  // A fully funded eligible Custom agency expense is NOT blocked solely by
  // owner liquidity or reserve (S08.05a).
  if (req.fundingSource === "customer_agency_principal") {
    const funded = req.verifiedAgencyFundsMinor ?? 0;
    if (!Number.isSafeInteger(funded) || funded < req.amountTjsMinor) {
      return { allowed: false, reason: "insufficient_agency_funds" };
    }
    return { allowed: true, usesOwnerPool: false };
  }

  if (!snapshot.funding_ready) {
    return { allowed: false, reason: "missing_funding_config" };
  }
  if (req.amountTjsMinor > snapshot.available_tjs_minor) {
    return { allowed: false, reason: "insufficient_capacity" };
  }
  return {
    allowed: true,
    usesOwnerPool: true,
    remainingAfterMinor: snapshot.available_tjs_minor - req.amountTjsMinor,
  };
}

function parseReserveResult(v: unknown): { reservationId: string; poolRevision: number; remainingAvailableMinor: number } {
  return v as { reservationId: string; poolRevision: number; remainingAvailableMinor: number };
}

export async function reserveCapacityAtomically(
  db: D1Database,
  principal: Principal,
  input: ReserveCapacityInput,
): Promise<ReserveCapacityResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!Number.isSafeInteger(input.amountTjsMinor) || input.amountTjsMinor <= 0) {
    return { outcome: "invalid", reason: "amount_must_be_positive_integer" };
  }
  if (input.referenceId.trim().length === 0 || input.referenceId.length > 80) {
    return { outcome: "invalid", reason: "invalid_reference_id" };
  }

  const payloadHash = await digestToken(
    JSON.stringify([
      "capacity.reserve",
      input.expectedPoolRevision,
      input.purpose,
      input.fundingSource,
      input.referenceId,
      input.amountTjsMinor,
      input.verifiedAgencyFundsMinor ?? null,
    ]),
  );

  // Check replay before capacity check.
  const existing = await db
    .prepare("SELECT payload_hash, actor, action, resource_type, expected_revision, result FROM operation_journal WHERE operation_key = ?")
    .bind(input.key)
    .first<{
      payload_hash: string;
      actor: string;
      action: string;
      resource_type: string;
      expected_revision: number;
      result: string | null;
    }>();
  if (existing !== null) {
    const same =
      existing.payload_hash === payloadHash &&
      existing.actor === principal.ref &&
      existing.action === "capacity.reserve" &&
      existing.resource_type === "finance_capacity_pools" &&
      existing.expected_revision === input.expectedPoolRevision;
    if (!same) return { outcome: "key_reused" };
    if (existing.result !== null) {
      return { outcome: "replayed", ...parseReserveResult(JSON.parse(existing.result) as unknown) };
    }
  }

  const duplicate = await db
    .prepare("SELECT 1 AS ok FROM capacity_reservations WHERE purpose = ? AND reference_id = ? AND state = 'active'")
    .bind(input.purpose, input.referenceId)
    .first<{ ok: number }>();
  if (duplicate !== null) return { outcome: "already_reserved" };

  const snapshot = await computeAvailableCapacity(db);
  if (snapshot.pool_revision !== input.expectedPoolRevision) return { outcome: "conflict" };

  const check = evaluateExposureCapacity(snapshot, {
    fundingSource: input.fundingSource,
    amountTjsMinor: input.amountTjsMinor,
    ...(input.verifiedAgencyFundsMinor !== undefined ? { verifiedAgencyFundsMinor: input.verifiedAgencyFundsMinor } : {}),
  });
  if (!check.allowed) {
    if (check.reason === "missing_funding_config") return { outcome: "missing_funding_config" };
    if (check.reason === "insufficient_capacity") {
      return { outcome: "insufficient_capacity", availableTjsMinor: snapshot.available_tjs_minor };
    }
    if (check.reason === "insufficient_agency_funds") return { outcome: "insufficient_agency_funds" };
    return { outcome: "invalid", reason: check.reason };
  }

  const reservationId = `cap_${(await digestToken(`cap:${input.key}:${input.referenceId}`)).slice(0, 24)}`;
  const nextPoolRev = input.expectedPoolRevision + 1;
  const remainingAvailableMinor = check.usesOwnerPool
    ? (check.remainingAfterMinor ?? snapshot.available_tjs_minor - input.amountTjsMinor)
    : snapshot.available_tjs_minor;

  const storedPayload = { reservationId, poolRevision: nextPoolRev, remainingAvailableMinor };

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
      action: "capacity.reserve",
      payloadHash,
    },
    rows: [
      {
        table: "capacity_reservations",
        values: {
          id: reservationId,
          pool_id: "owner_tjs",
          purpose: input.purpose,
          funding_source: input.fundingSource,
          reference_id: input.referenceId,
          amount_tjs_minor: input.amountTjsMinor,
          settings_version: snapshot.settings.version,
          state: "active",
          actor_ref: principal.ref,
          revision: 1,
          last_operation_key: input.key,
        },
      },
    ],
    audit: {
      purpose: input.purpose,
      funding_source: input.fundingSource,
      amount_minor: input.amountTjsMinor,
    },
    result: storedPayload,
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", reservationId, poolRevision: res.revision, remainingAvailableMinor };
  }
  if (res.outcome === "replayed") {
    const prev = storedResult(res, parseReserveResult);
    return {
      outcome: "replayed",
      reservationId: prev?.reservationId ?? reservationId,
      poolRevision: prev?.poolRevision ?? res.revision,
      remainingAvailableMinor: prev?.remainingAvailableMinor ?? remainingAvailableMinor,
    };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function releaseCapacityReservation(
  db: D1Database,
  principal: Principal,
  input: ReleaseCapacityInput,
): Promise<ReleaseCapacityResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const row = await db
    .prepare("SELECT id, state FROM capacity_reservations WHERE id = ?")
    .bind(input.reservationId)
    .first<{ id: string; state: string }>();
  if (row === null) return { outcome: "not_found" };

  const payloadHash = await digestToken(
    JSON.stringify(["capacity.release", input.reservationId, input.expectedRevision, input.toState, input.resolvedAt]),
  );

  // Release/consume is an obligation/settlement cleanup, never blocked by new_orders pause.
  const res = await runUpdate(db, {
    table: "capacity_reservations",
    id: input.reservationId,
    expectedRevision: input.expectedRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    conditions: [{ column: "state", op: "=", value: "active" }],
    set: { state: input.toState, resolved_at: input.resolvedAt },
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "capacity.release",
      payloadHash,
    },
    audit: { to_state: input.toState },
    result: { state: input.toState },
  });

  if (res.outcome === "applied") return { outcome: "applied", revision: res.revision, state: input.toState };
  if (res.outcome === "replayed") return { outcome: "replayed", revision: res.revision, state: input.toState };
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

/**
 * S08.05a liquidity stress test: evaluates combined FX, supplier/freight,
 * loss and due-refund shocks against verified liquidity before activation.
 */
export function runLiquidityStressTest(input: LiquidityStressInput): LiquidityStressResult {
  const baselineAvailable = Math.max(0, input.verifiedLiquidityMinor - input.protectedReserveMinor - input.outstandingCommitmentsMinor);
  const totalShocks =
    Math.max(0, input.fxShockMinor) +
    Math.max(0, input.supplierAndFreightShockMinor) +
    Math.max(0, input.expectedLossMinor) +
    Math.max(0, input.dueRefundsMinor);
  const stressedLiquidity = input.verifiedLiquidityMinor - totalShocks;
  const rawStressedAvailable = stressedLiquidity - input.protectedReserveMinor - input.outstandingCommitmentsMinor;
  return {
    baseline_available_minor: baselineAvailable,
    stressed_liquidity_minor: stressedLiquidity,
    stressed_available_minor: Math.max(0, rawStressedAvailable),
    refunds_fully_covered: input.verifiedLiquidityMinor >= Math.max(0, input.dueRefundsMinor),
    reserve_breached: rawStressedAvailable < 0,
    shortfall_minor: rawStressedAvailable < 0 ? -rawStressedAvailable : 0,
  };
}
