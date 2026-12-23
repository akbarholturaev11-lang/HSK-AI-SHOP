// Step 11.4. C09.2 Single handover intent for warehouse pickup or optional same-carrier
// local delivery: race protection, explicit direct-to-carrier TJS fee consent (never Shop
// revenue), unknown-dispatch guard, and carrier withdrawal resolution (S07.01e-g).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";
import type { HandoverMode, WarehouseReleaseRow } from "./release";

export type HandoverIntentState =
  | "pickup_active"
  | "delivery_quote_pending_consent"
  | "delivery_consented"
  | "delivery_dispatched"
  | "dispatch_outcome_unknown"
  | "carrier_withdrawn_needs_resolution"
  | "completed"
  | "cancelled_verified";

export interface HandoverIntentRow {
  reviewed_delivery_parcel_id?: string | null;
  id: string;
  release_id: string;
  carrier_id: string;
  mode: HandoverMode;
  state: HandoverIntentState;
  carrier_covers_destination: number;
  quoted_fee_tjs_minor: number | null;
  consented_fee_tjs_minor: number | null;
  fee_consented_at: string | null;
  direct_to_carrier_only: number;
  dispatch_evidence_ref: string | null;
  cancellation_verified_at: string | null;
  customer_notified_at: string | null;
  actor_ref: string;
  revision: number;
}

function isOpsActor(principal: Principal): boolean {
  return principal.kind === "owner" || principal.kind === "agent";
}

function isValidIso(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0 && !Number.isNaN(Date.parse(value));
}

export interface OpenHandoverIntentInput {
  key: string;
  releaseId: string;
  carrierId: string;
  mode: HandoverMode;
  carrierCoversDestination: boolean;
  /** Verified optional TJS fee paid directly to carrier driver/taxi on receipt (never Shop revenue). */
  quotedFeeTjsMinor?: number | null;
  explicitConsent?: boolean;
  occurredAt: string;
}

export type OpenHandoverIntentResult =
  | {
      outcome: "applied" | "replayed";
      intentId: string;
      mode: HandoverMode;
      state: HandoverIntentState;
      revision: number;
      isShopRevenue: false;
      paidDirectlyToCarrierOnReceipt: true;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Creates the SINGLE effective handover intent for a ready warehouse release.
 * Racing pickup vs carrier_delivery on the same releaseId guarantees only ONE wins
 * (the second receives `conflict` via UNIQUE(release_id)).
 */
export async function openHandoverIntent(
  db: D1Database,
  principal: Principal,
  input: OpenHandoverIntentInput,
): Promise<OpenHandoverIntentResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt) || input.carrierId.trim().length < 2) {
    return { outcome: "invalid", reason: "invalid_intent_fields" };
  }

  const release = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (release === null) return { outcome: "not_found" };
  if (release.status === "pending_readiness" || release.status === "held_missing_carrier_id") {
    return { outcome: "blocked", reason: "warehouse_not_ready" };
  }

  let initialState: HandoverIntentState;
  let quotedFee: number | null = null;
  let consentedFee: number | null = null;
  let consentedAt: string | null = null;

  if (input.mode === "carrier_delivery") {
    if (!input.carrierCoversDestination) {
      return { outcome: "blocked", reason: "carrier_local_delivery_unavailable_use_pickup" };
    }
    if (
      input.quotedFeeTjsMinor === undefined ||
      input.quotedFeeTjsMinor === null ||
      !Number.isSafeInteger(input.quotedFeeTjsMinor) ||
      input.quotedFeeTjsMinor < 0
    ) {
      return { outcome: "blocked", reason: "unknown_fee_blocks_delivery" };
    }
    quotedFee = input.quotedFeeTjsMinor;
    if (input.explicitConsent === true) {
      initialState = "delivery_consented";
      consentedFee = quotedFee;
      consentedAt = input.occurredAt;
    } else {
      initialState = "delivery_quote_pending_consent";
    }
  } else {
    initialState = "pickup_active";
  }

  // Deterministic per-release ID so concurrent pickup vs delivery race hits the same primary/unique key
  const intentId = `hi_${(await digestToken(`hi:${input.releaseId}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["logistics.intent_open", input]));

  let res;
  try {
    res = await runCreate(db, {
      table: "handover_intents",
      id: intentId,
      resourceType: "logistics",
      credentialId: principal.credentialId,
      operation: {
        key: input.key,
        actor: principal.ref,
        action: "logistics.intent_open",
        payloadHash,
      },
      values: {
        release_id: input.releaseId,
        carrier_id: input.carrierId.trim(),
        mode: input.mode,
        state: initialState,
        carrier_covers_destination: input.carrierCoversDestination ? 1 : 0,
        quoted_fee_tjs_minor: quotedFee,
        consented_fee_tjs_minor: consentedFee,
        fee_consented_at: consentedAt,
        direct_to_carrier_only: 1,
        dispatch_evidence_ref: null,
        cancellation_verified_at: null,
        customer_notified_at: null,
        actor_ref: principal.ref,
      },
      audit: { mode: input.mode, state: initialState, fee_minor: quotedFee ?? 0 },
      result: { intentId, mode: input.mode, state: initialState, revision: 1 },
    });
  } catch (err) {
    const existing = await db
      .prepare("SELECT id FROM handover_intents WHERE release_id = ?")
      .bind(input.releaseId)
      .first<{ id: string }>();
    if (existing !== null) return { outcome: "conflict" };
    throw err;
  }

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { intentId: string; mode: HandoverMode; state: HandoverIntentState; revision: number },
    );
    return {
      outcome: res.outcome,
      intentId: prev?.intentId ?? intentId,
      mode: prev?.mode ?? input.mode,
      state: prev?.state ?? initialState,
      revision: prev?.revision ?? 1,
      isShopRevenue: false,
      paidDirectlyToCarrierOnReceipt: true,
    };
  }
  return { outcome: res.outcome };
}

export type HandoverIntentUpdateResult =
  | {
      outcome: "applied" | "replayed";
      state: HandoverIntentState;
      mode: HandoverMode;
      revision: number;
      isShopRevenue: false;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Updates carrier-quoted delivery fee or records renewed explicit customer consent (S07.01f).
 * Any fee change invalidates prior consent and requires renewed explicit acceptance before dispatch.
 */
export async function updateDeliveryFeeOrConsent(
  db: D1Database,
  principal: Principal,
  input: {
    key: string;
    intentId: string;
    expectedRevision: number;
    quotedFeeTjsMinor: number;
    explicitConsent: boolean;
    occurredAt: string;
  },
): Promise<HandoverIntentUpdateResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (
    !Number.isSafeInteger(input.quotedFeeTjsMinor) ||
    input.quotedFeeTjsMinor < 0 ||
    !isValidIso(input.occurredAt)
  ) {
    return { outcome: "invalid", reason: "invalid_fee_or_timestamp" };
  }

  const intent = await db
    .prepare("SELECT * FROM handover_intents WHERE id = ?")
    .bind(input.intentId)
    .first<HandoverIntentRow>();
  if (intent === null) return { outcome: "not_found" };
  if (intent.reviewed_delivery_parcel_id != null) return { outcome: "blocked", reason: "reviewed_delivery_requires_exact_command" };
  if (intent.mode !== "carrier_delivery") {
    return { outcome: "blocked", reason: "not_carrier_delivery_intent" };
  }
  if (intent.state === "delivery_dispatched" || intent.state === "dispatch_outcome_unknown" || intent.state === "completed") {
    return { outcome: "blocked", reason: "cannot_change_fee_after_dispatch" };
  }
  // Ordinary fee updates must not reopen a withdrawn or otherwise closed delivery.
  if (intent.state !== "delivery_quote_pending_consent" && intent.state !== "delivery_consented") {
    return { outcome: "blocked", reason: "delivery_requires_resolution_before_fee_update" };
  }

  const feeChanged = intent.quoted_fee_tjs_minor !== input.quotedFeeTjsMinor;
  const accepted = input.explicitConsent && (!feeChanged || input.explicitConsent);
  const nextState: HandoverIntentState = accepted
    ? "delivery_consented"
    : "delivery_quote_pending_consent";

  const payloadHash = await digestToken(JSON.stringify(["logistics.intent_consent", input]));
  const res = await runUpdate(db, {
    table: "handover_intents",
    id: intent.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.intent_consent",
      payloadHash,
    },
    set: {
      quoted_fee_tjs_minor: input.quotedFeeTjsMinor,
      consented_fee_tjs_minor: accepted ? input.quotedFeeTjsMinor : null,
      fee_consented_at: accepted ? input.occurredAt : null,
      state: nextState,
      actor_ref: principal.ref,
      updated_at: input.occurredAt,
    },
    audit: { state: nextState, fee_minor: input.quotedFeeTjsMinor },
    result: { state: nextState, mode: intent.mode, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { state: HandoverIntentState; mode: HandoverMode; revision: number },
    );
    return {
      outcome: res.outcome,
      state: prev?.state ?? nextState,
      mode: prev?.mode ?? intent.mode,
      revision: prev?.revision ?? input.expectedRevision + 1,
      isShopRevenue: false,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Dispatches carrier local delivery (or records `dispatch_outcome_unknown` on carrier timeout).
 * - Requires explicit consent to the current fee (`delivery_consented`).
 * - Blocks duplicate dispatch when already dispatched or in `dispatch_outcome_unknown`.
 */
export async function dispatchCarrierDelivery(
  db: D1Database,
  principal: Principal,
  input: {
    key: string;
    intentId: string;
    expectedRevision: number;
    outcomeUnknown?: boolean;
    dispatchEvidenceRef?: string;
    occurredAt: string;
  },
): Promise<HandoverIntentUpdateResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt)) return { outcome: "invalid", reason: "invalid_occurred_at" };

  const intent = await db
    .prepare("SELECT * FROM handover_intents WHERE id = ?")
    .bind(input.intentId)
    .first<HandoverIntentRow>();
  if (intent === null) return { outcome: "not_found" };
  if (intent.reviewed_delivery_parcel_id != null) return { outcome: "blocked", reason: "reviewed_delivery_requires_exact_command" };

  if (intent.state === "dispatch_outcome_unknown" || intent.state === "delivery_dispatched") {
    return { outcome: "blocked", reason: "duplicate_dispatch_blocked" };
  }
  if (intent.state !== "delivery_consented") {
    return { outcome: "blocked", reason: "delivery_requires_explicit_fee_consent" };
  }
  if (!input.outcomeUnknown && (!input.dispatchEvidenceRef || input.dispatchEvidenceRef.trim().length < 4)) {
    return { outcome: "invalid", reason: "confirmed_dispatch_requires_evidence" };
  }

  const nextState: HandoverIntentState = input.outcomeUnknown
    ? "dispatch_outcome_unknown"
    : "delivery_dispatched";

  const payloadHash = await digestToken(JSON.stringify(["logistics.intent_dispatch", input]));
  const res = await runUpdate(db, {
    table: "handover_intents",
    id: intent.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.intent_dispatch",
      payloadHash,
    },
    set: {
      state: nextState,
      dispatch_evidence_ref: input.outcomeUnknown ? null : (input.dispatchEvidenceRef?.trim() ?? null),
      actor_ref: principal.ref,
      updated_at: input.occurredAt,
    },
    audit: { state: nextState },
    result: { state: nextState, mode: intent.mode, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { state: HandoverIntentState; mode: HandoverMode; revision: number },
    );
    return {
      outcome: res.outcome,
      state: prev?.state ?? nextState,
      mode: prev?.mode ?? intent.mode,
      revision: prev?.revision ?? input.expectedRevision + 1,
      isShopRevenue: false,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Records carrier withdrawal of an accepted local delivery (S07.01e).
 * Records the operator-supplied notice time; this does not send a notice.
 * Enters explicit resolution state without downgrading or completing delivery.
 */
export async function recordCarrierDeliveryWithdrawal(
  db: D1Database,
  principal: Principal,
  input: { key: string; intentId: string; expectedRevision: number; notifiedAt: string },
): Promise<HandoverIntentUpdateResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.notifiedAt)) return { outcome: "invalid", reason: "invalid_notified_at" };

  const intent = await db
    .prepare("SELECT * FROM handover_intents WHERE id = ?")
    .bind(input.intentId)
    .first<HandoverIntentRow>();
  if (intent === null) return { outcome: "not_found" };
  if (intent.state === "completed") return { outcome: "blocked", reason: "already_completed" };

  const payloadHash = await digestToken(JSON.stringify(["logistics.intent_withdraw", input]));
  const res = await runUpdate(db, {
    table: "handover_intents",
    id: intent.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.intent_withdraw",
      payloadHash,
    },
    set: {
      state: "carrier_withdrawn_needs_resolution",
      customer_notified_at: input.notifiedAt,
      actor_ref: principal.ref,
      updated_at: input.notifiedAt,
    },
    audit: { state: "carrier_withdrawn_needs_resolution" },
    result: {
      state: "carrier_withdrawn_needs_resolution",
      mode: intent.mode,
      revision: input.expectedRevision + 1,
    },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { state: HandoverIntentState; mode: HandoverMode; revision: number },
    );
    return {
      outcome: res.outcome,
      state: prev?.state ?? "carrier_withdrawn_needs_resolution",
      mode: prev?.mode ?? intent.mode,
      revision: prev?.revision ?? input.expectedRevision + 1,
      isShopRevenue: false,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Switches an existing delivery intent to warehouse self-pickup (S07.01g cross-stage boundary).
 * If dispatch may have been sent or the carrier withdraws accepted service,
 * require verified carrier cancellation before switching modes.
 */
export async function switchIntentToPickup(
  db: D1Database,
  principal: Principal,
  input: {
    key: string;
    intentId: string;
    expectedRevision: number;
    verifiedCarrierCancellation: boolean;
    occurredAt: string;
  },
): Promise<HandoverIntentUpdateResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt)) return { outcome: "invalid", reason: "invalid_occurred_at" };

  const intent = await db
    .prepare("SELECT * FROM handover_intents WHERE id = ?")
    .bind(input.intentId)
    .first<HandoverIntentRow>();
  if (intent === null) return { outcome: "not_found" };
  if (intent.reviewed_delivery_parcel_id != null) return { outcome: "blocked", reason: "reviewed_delivery_requires_exact_command" };
  if (intent.state === "completed") return { outcome: "blocked", reason: "already_completed" };

  if (
    (intent.state === "dispatch_outcome_unknown" || intent.state === "delivery_dispatched" ||
      intent.state === "carrier_withdrawn_needs_resolution") &&
    !input.verifiedCarrierCancellation
  ) {
    return { outcome: "blocked", reason: "must_verify_no_competing_delivery_before_pickup" };
  }

  const payloadHash = await digestToken(JSON.stringify(["logistics.intent_switch", input]));
  const res = await runUpdate(db, {
    table: "handover_intents",
    id: intent.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.intent_switch",
      payloadHash,
    },
    set: {
      mode: "self_pickup",
      state: "pickup_active",
      cancellation_verified_at: input.verifiedCarrierCancellation ? input.occurredAt : intent.cancellation_verified_at,
      actor_ref: principal.ref,
      updated_at: input.occurredAt,
    },
    audit: { mode: "self_pickup", state: "pickup_active" },
    result: { state: "pickup_active", mode: "self_pickup", revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) => v as { state: HandoverIntentState; mode: HandoverMode; revision: number },
    );
    return {
      outcome: res.outcome,
      state: prev?.state ?? "pickup_active",
      mode: prev?.mode ?? "self_pickup",
      revision: prev?.revision ?? input.expectedRevision + 1,
      isShopRevenue: false,
    };
  }
  return { outcome: res.outcome };
}
