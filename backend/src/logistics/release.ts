// Step 11.3. C09.1 & A04.3 Warehouse release readiness, genuine carrier-required
// identification for authorized recipients only, Salam seller-paid freight,
// and single handover intent (PLAN S07.01b, S07.01c).
import { customerNoticeSource } from "../notifications/sources";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";
import { journalEntry } from "../db";
import { loadEvidence } from "../evidence/store";
import { getOrderKitStatus } from "./batches";

export type ReleaseContractKind = "salam" | "custom_agency";
export type HandoverMode = "self_pickup" | "carrier_delivery";
export type RequiredIdMode = "phone_only" | "name_and_phone" | "carrier_qr";
export type ReleaseStatus =
  | "pending_readiness"
  | "held_missing_carrier_id"
  | "ready_for_pickup"
  | "delivery_requested"
  | "delivery_outcome_unknown"
  | "handed_over";

export interface WarehouseReleaseRow {
  id: string;
  order_ref: string;
  item_ref: string;
  contract_kind: ReleaseContractKind;
  authorized_customer_ref: string;
  handover_mode: HandoverMode;
  warehouse_name: string;
  warehouse_address: string;
  warehouse_contact: string;
  required_id_mode: RequiredIdMode;
  recipient_name: string | null;
  recipient_phone: string | null;
  carrier_qr_ref: string | null;
  salam_freight_paid_by_seller: number;
  optional_last_mile_fee_minor: number;
  optional_last_mile_currency: string;
  status: ReleaseStatus;
  handover_evidence_ref: string | null;
  handed_over_at: string | null;
  last_reminder_at: string | null;
  actor_ref: string;
  revision: number;
}

function isOpsActor(principal: Principal): boolean {
  return principal.kind === "owner" || principal.kind === "agent";
}

function isValidIso(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0 && !Number.isNaN(Date.parse(value));
}

function isShopSubstituteQr(qr: string | null | undefined): boolean {
  if (!qr) return false;
  return /^(shop|hsk)[_:-]/i.test(qr.trim());
}

export function hasVerifiedRequiredId(
  mode: RequiredIdMode,
  name: string | null | undefined,
  phone: string | null | undefined,
  carrierQrRef: string | null | undefined,
): boolean {
  const hasPhone = typeof phone === "string" && phone.trim().length >= 5;
  const hasName = typeof name === "string" && name.trim().length >= 2;
  const hasGenuineQr =
    typeof carrierQrRef === "string" &&
    carrierQrRef.trim().length >= 4 &&
    !isShopSubstituteQr(carrierQrRef);

  if (mode === "phone_only") return hasPhone;
  if (mode === "name_and_phone") return hasName && hasPhone;
  return hasGenuineQr;
}

export interface PrepareWarehouseReleaseInput {
  key: string;
  orderRef: string;
  itemRef: string;
  contractKind: ReleaseContractKind;
  authorizedCustomerRef: string;
  handoverMode?: HandoverMode;
  warehouseName: string;
  warehouseAddress: string;
  warehouseContact: string;
  requiredIdMode: RequiredIdMode;
  recipientName?: string | null;
  recipientPhone?: string | null;
  carrierQrRef?: string | null;
  salamFreightPaidBySeller: boolean;
  optionalLastMileFeeMinor?: number;
  optionalLastMileCurrency?: string;
  nowIso: string;
  expectedRevision?: number;
}

export type PrepareWarehouseReleaseResult =
  | {
      outcome: "applied" | "replayed";
      releaseId: string;
      status: ReleaseStatus;
      revision: number;
      releaseInstructionsVisible: boolean;
    }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Prepares or refreshes warehouse release instructions (A04.3) from actual Step 11.2
 * warehouse readiness.
 * - If the kit is NOT yet released to warehouse, status stays `pending_readiness`.
 * - If carrier requires QR (or phone/name) and genuine carrier-issued ID is missing,
 *   status stays `held_missing_carrier_id` — NEVER substitutes a Shop code.
 * - Preserves seller responsibility for agreed Salam freight (no mandatory Salam pickup fee).
 */
export async function prepareWarehouseRelease(
  db: D1Database,
  principal: Principal,
  input: PrepareWarehouseReleaseInput,
): Promise<PrepareWarehouseReleaseResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (
    input.authorizedCustomerRef.trim().length < 2 ||
    input.warehouseName.trim().length < 2 ||
    input.warehouseAddress.trim().length < 3 ||
    !isValidIso(input.nowIso)
  ) {
    return { outcome: "invalid", reason: "missing_required_release_fields" };
  }

  const mode: HandoverMode = input.handoverMode ?? "self_pickup";
  const lastMileFee = input.optionalLastMileFeeMinor ?? 0;
  if (!Number.isSafeInteger(lastMileFee) || lastMileFee < 0) {
    return { outcome: "invalid", reason: "invalid_optional_last_mile_fee" };
  }

  // Salam freight MUST remain seller-paid; self-pickup cannot add a mandatory Salam pickup fee
  if (input.contractKind === "salam") {
    if (!input.salamFreightPaidBySeller) {
      return { outcome: "invalid", reason: "salam_freight_must_be_seller_paid" };
    }
    if (mode === "self_pickup" && lastMileFee > 0) {
      return { outcome: "invalid", reason: "no_mandatory_salam_pickup_fee" };
    }
  }

  // Reject any Shop-generated substitute QR explicitly
  if (input.requiredIdMode === "carrier_qr" && isShopSubstituteQr(input.carrierQrRef)) {
    return { outcome: "invalid", reason: "shop_substitute_qr_forbidden" };
  }

  // Verify actual warehouse readiness from Step 11.2
  const kit = await getOrderKitStatus(db, input.orderRef.trim(), input.itemRef.trim(), input.nowIso);
  const idOk = hasVerifiedRequiredId(
    input.requiredIdMode,
    input.recipientName,
    input.recipientPhone,
    input.carrierQrRef,
  );

  const computedStatus: ReleaseStatus = !kit.kitReadyAndSellable
    ? "pending_readiness"
    : !idOk
      ? "held_missing_carrier_id"
      : "ready_for_pickup";

  const releaseId = `wr_${(await digestToken(`wr:${input.orderRef.trim()}:${input.itemRef.trim()}`)).slice(0, 22)}`;
  const existing = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(releaseId)
    .first<WarehouseReleaseRow>();

  const payloadHash = await digestToken(JSON.stringify(["logistics.release_prepare", input, computedStatus]));

  if (existing === null) {
    const res = await runCreate(db, {
      table: "warehouse_releases",
      id: releaseId,
      resourceType: "logistics",
      credentialId: principal.credentialId,
      operation: {
        key: input.key,
        actor: principal.ref,
        action: "logistics.release_prepare",
        payloadHash,
      },
      values: {
        order_ref: input.orderRef.trim(),
        item_ref: input.itemRef.trim(),
        contract_kind: input.contractKind,
        authorized_customer_ref: input.authorizedCustomerRef.trim(),
        handover_mode: mode,
        warehouse_name: input.warehouseName.trim(),
        warehouse_address: input.warehouseAddress.trim(),
        warehouse_contact: input.warehouseContact.trim(),
        required_id_mode: input.requiredIdMode,
        recipient_name: input.recipientName?.trim() ?? null,
        recipient_phone: input.recipientPhone?.trim() ?? null,
        carrier_qr_ref: input.carrierQrRef?.trim() ?? null,
        salam_freight_paid_by_seller: input.salamFreightPaidBySeller ? 1 : 0,
        optional_last_mile_fee_minor: lastMileFee,
        optional_last_mile_currency: (input.optionalLastMileCurrency ?? "TJS").trim().toUpperCase(),
        status: computedStatus,
        handover_evidence_ref: null,
        handed_over_at: null,
        last_reminder_at: null,
        actor_ref: principal.ref,
      },
      ...(computedStatus === "ready_for_pickup" && mode === "self_pickup" ?
        { events: [customerNoticeSource("ready_for_pickup")] } : {}),
      audit: { status: computedStatus, id_mode: input.requiredIdMode },
      result: {
        releaseId,
        status: computedStatus,
        revision: 1,
        releaseInstructionsVisible: computedStatus === "ready_for_pickup",
      },
    });

    if (res.outcome === "applied" || res.outcome === "replayed") {
      const prev = storedResult(
        res,
        (v) =>
          v as {
            releaseId: string;
            status: ReleaseStatus;
            revision: number;
            releaseInstructionsVisible: boolean;
          },
      );
      return {
        outcome: res.outcome,
        releaseId: prev?.releaseId ?? releaseId,
        status: prev?.status ?? computedStatus,
        revision: prev?.revision ?? 1,
        releaseInstructionsVisible: prev?.releaseInstructionsVisible ?? computedStatus === "ready_for_pickup",
      };
    }
    return { outcome: res.outcome };
  }

  if (existing.status === "handed_over") {
    return { outcome: "invalid", reason: "already_handed_over" };
  }

  const expectedRev = input.expectedRevision ?? existing.revision;
  const res = await runUpdate(db, {
    table: "warehouse_releases",
    id: existing.id,
    expectedRevision: expectedRev,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.release_prepare",
      payloadHash,
    },
    set: {
      handover_mode: mode,
      warehouse_name: input.warehouseName.trim(),
      warehouse_address: input.warehouseAddress.trim(),
      warehouse_contact: input.warehouseContact.trim(),
      required_id_mode: input.requiredIdMode,
      recipient_name: input.recipientName?.trim() ?? null,
      recipient_phone: input.recipientPhone?.trim() ?? null,
      carrier_qr_ref: input.carrierQrRef?.trim() ?? null,
      salam_freight_paid_by_seller: input.salamFreightPaidBySeller ? 1 : 0,
      optional_last_mile_fee_minor: lastMileFee,
      optional_last_mile_currency: (input.optionalLastMileCurrency ?? "TJS").trim().toUpperCase(),
      status: computedStatus,
      actor_ref: principal.ref,
      updated_at: input.nowIso,
    },
    ...(computedStatus === "ready_for_pickup" && mode === "self_pickup" &&
      (existing.status !== "ready_for_pickup" || existing.handover_mode !== "self_pickup") ?
      { events: [customerNoticeSource("ready_for_pickup")] } : {}),
    audit: { status: computedStatus, id_mode: input.requiredIdMode },
    result: {
      releaseId: existing.id,
      status: computedStatus,
      revision: expectedRev + 1,
      releaseInstructionsVisible: computedStatus === "ready_for_pickup",
    },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(
      res,
      (v) =>
        v as {
          releaseId: string;
          status: ReleaseStatus;
          revision: number;
          releaseInstructionsVisible: boolean;
        },
    );
    return {
      outcome: res.outcome,
      releaseId: prev?.releaseId ?? existing.id,
      status: prev?.status ?? computedStatus,
      revision: prev?.revision ?? expectedRev + 1,
      releaseInstructionsVisible: prev?.releaseInstructionsVisible ?? computedStatus === "ready_for_pickup",
    };
  }
  return { outcome: res.outcome };
}

export type CustomerPickupView =
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | {
      outcome: "pending";
      status: "pending_readiness";
      releaseInstructionsVisible: false;
      hasSubstituteShopCode: false;
    }
  | {
      outcome: "held_missing_carrier_id";
      status: "held_missing_carrier_id";
      releaseInstructionsVisible: false;
      hasSubstituteShopCode: false;
    }
  | {
      outcome: "ready";
      status: "ready_for_pickup" | "delivery_requested" | "delivery_outcome_unknown" | "handed_over";
      releaseInstructionsVisible: true;
      hasSubstituteShopCode: false;
      idIsNotAuthOrHandoverProof: true;
      handoverMode: HandoverMode;
      warehouseName: string;
      warehouseAddress: string;
      warehouseContact: string;
      requiredIdMode: RequiredIdMode;
      recipientName: string | null;
      recipientPhone: string | null;
      carrierQrRef: string | null;
      salamFreightPaidBySeller: boolean;
      optionalLastMileFeeMinor: number;
      optionalLastMileCurrency: string;
      handedOverAt: string | null;
    };

/**
 * Private C09.1 customer pickup view.
 * - Another customer sees NO pickup details (`forbidden`).
 * - Before actual warehouse readiness -> `pending` with zero leaked instructions.
 * - When carrier QR is required but missing -> `held_missing_carrier_id` with NO Shop code.
 * - When ready -> exposes ONLY the verified required carrier ID fields.
 */
export async function getCustomerPickupView(
  db: D1Database,
  requesterCustomerRef: string,
  orderRef: string,
  itemRef: string,
): Promise<CustomerPickupView> {
  const row = await db
    .prepare("SELECT * FROM warehouse_releases WHERE order_ref = ? AND item_ref = ?")
    .bind(orderRef.trim(), itemRef.trim())
    .first<WarehouseReleaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.authorized_customer_ref !== requesterCustomerRef.trim()) {
    return { outcome: "forbidden" };
  }

  if (row.status === "pending_readiness") {
    return {
      outcome: "pending",
      status: "pending_readiness",
      releaseInstructionsVisible: false,
      hasSubstituteShopCode: false,
    };
  }
  if (row.status === "held_missing_carrier_id") {
    return {
      outcome: "held_missing_carrier_id",
      status: "held_missing_carrier_id",
      releaseInstructionsVisible: false,
      hasSubstituteShopCode: false,
    };
  }

  return {
    outcome: "ready",
    status: row.status,
    releaseInstructionsVisible: true,
    hasSubstituteShopCode: false,
    idIsNotAuthOrHandoverProof: true,
    handoverMode: row.handover_mode,
    warehouseName: row.warehouse_name,
    warehouseAddress: row.warehouse_address,
    warehouseContact: row.warehouse_contact,
    requiredIdMode: row.required_id_mode,
    recipientName: row.required_id_mode === "name_and_phone" ? row.recipient_name : null,
    recipientPhone:
      row.required_id_mode === "phone_only" || row.required_id_mode === "name_and_phone"
        ? row.recipient_phone
        : null,
    carrierQrRef: row.required_id_mode === "carrier_qr" ? row.carrier_qr_ref : null,
    salamFreightPaidBySeller: row.salam_freight_paid_by_seller === 1,
    optionalLastMileFeeMinor: row.optional_last_mile_fee_minor,
    optionalLastMileCurrency: row.optional_last_mile_currency,
    handedOverAt: row.handed_over_at,
  };
}

export interface RequestCarrierDeliveryInput {
  key: string;
  releaseId: string;
  expectedRevision: number;
  optionalLastMileFeeMinor: number;
  optionalLastMileCurrency?: string;
  occurredAt: string;
}

export type ReleaseActionResult =
  | { outcome: "applied" | "replayed"; status: ReleaseStatus; revision: number }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Requests carrier-direct optional last-mile delivery (single handover intent).
 * Blocks any competing dispatch when a delivery request is already active or its outcome is unknown.
 */
export async function requestCarrierDelivery(
  db: D1Database,
  principal: Principal,
  input: RequestCarrierDeliveryInput,
): Promise<ReleaseActionResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.occurredAt) || !Number.isSafeInteger(input.optionalLastMileFeeMinor) || input.optionalLastMileFeeMinor < 0) {
    return { outcome: "invalid", reason: "invalid_delivery_request" };
  }

  const row = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (row === null) return { outcome: "not_found" };

  if (
    row.status === "delivery_requested" ||
    row.status === "delivery_outcome_unknown" ||
    row.status === "handed_over"
  ) {
    return { outcome: "blocked", reason: "competing_dispatch_blocked" };
  }
  if (row.status !== "ready_for_pickup") {
    return { outcome: "blocked", reason: "warehouse_not_ready" };
  }

  const payloadHash = await digestToken(JSON.stringify(["logistics.release_mode", input]));
  const res = await runUpdate(db, {
    table: "warehouse_releases",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.release_mode",
      payloadHash,
    },
    set: {
      handover_mode: "carrier_delivery",
      optional_last_mile_fee_minor: input.optionalLastMileFeeMinor,
      optional_last_mile_currency: (input.optionalLastMileCurrency ?? "TJS").trim().toUpperCase(),
      status: "delivery_requested",
      actor_ref: principal.ref,
      updated_at: input.occurredAt,
    },
    audit: { mode: "carrier_delivery", status: "delivery_requested" },
    result: { status: "delivery_requested", revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { status: ReleaseStatus; revision: number });
    return {
      outcome: res.outcome,
      status: prev?.status ?? "delivery_requested",
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}

export async function markDeliveryOutcomeUnknown(
  db: D1Database,
  principal: Principal,
  input: { key: string; releaseId: string; expectedRevision: number; occurredAt: string },
): Promise<ReleaseActionResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  const row = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.status !== "delivery_requested") {
    return { outcome: "blocked", reason: "not_in_delivery_requested" };
  }

  const payloadHash = await digestToken(JSON.stringify(["logistics.release_mode", "unknown", input]));
  const res = await runUpdate(db, {
    table: "warehouse_releases",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.release_mode",
      payloadHash,
    },
    set: {
      status: "delivery_outcome_unknown",
      actor_ref: principal.ref,
      updated_at: input.occurredAt,
    },
    audit: { mode: "carrier_delivery", status: "delivery_outcome_unknown" },
    result: { status: "delivery_outcome_unknown", revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { status: ReleaseStatus; revision: number });
    return {
      outcome: res.outcome,
      status: prev?.status ?? "delivery_outcome_unknown",
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Records a pickup/receipt reminder. Reminders NEVER mark receipt or physical handover.
 */
export async function recordReceiptReminder(
  db: D1Database,
  principal: Principal,
  input: { key: string; releaseId: string; expectedRevision: number; sentAt: string },
): Promise<ReleaseActionResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (!isValidIso(input.sentAt)) return { outcome: "invalid", reason: "invalid_sent_at" };

  const row = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (row === null) return { outcome: "not_found" };

  const payloadHash = await digestToken(JSON.stringify(["logistics.release_reminder", input]));
  const res = await runUpdate(db, {
    table: "warehouse_releases",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.release_reminder",
      payloadHash,
    },
    set: {
      last_reminder_at: input.sentAt,
      actor_ref: principal.ref,
      updated_at: input.sentAt,
    },
    audit: { status: row.status },
    result: { status: row.status, revision: input.expectedRevision + 1 },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { status: ReleaseStatus; revision: number });
    return {
      outcome: res.outcome,
      status: prev?.status ?? row.status,
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Confirms genuine physical handover by the Tajik cargo warehouse or carrier,
 * requiring actual handover evidence (never triggered by a reminder or pickup ID alone).
 */
export async function confirmPhysicalHandover(
  db: D1Database,
  principal: Principal,
  input: {
    key: string;
    releaseId: string;
    expectedRevision: number;
    handoverEvidenceRef: string;
    handedOverAt: string;
    verifiedHandover?: {batchId:string;parcelId:string;parcelRevision:number};
  },
): Promise<ReleaseActionResult> {
  if (!isOpsActor(principal)) return { outcome: "forbidden" };
  if (input.handoverEvidenceRef.trim().length < 4 || !isValidIso(input.handedOverAt)) {
    return { outcome: "invalid", reason: "handover_requires_genuine_evidence" };
  }

  const verify = input.verifiedHandover;
  const payloadHash = await digestToken(JSON.stringify(["logistics.release_handover", input]));
  if(verify){
    if(principal.kind!=="owner"||principal.via==="bridge"||principal.credentialId===null)return {outcome:"forbidden"};
    const old=await journalEntry(db,input.key);
    if(old){
      if(old.actor!==principal.ref||old.action!=="logistics.release_handover"||old.resource_type!=="warehouse_releases"||
        old.resource_id!==input.releaseId||old.expected_revision!==input.expectedRevision||old.payload_hash!==payloadHash)return {outcome:"key_reused"};
      return {outcome:"replayed",status:"handed_over",revision:old.result_revision};
    }
    const proof=await loadEvidence(db,input.handoverEvidenceRef);
    if(proof?.kind!=="delivery_proof"||proof.owner_kind!=="owner"||proof.owner_ref!==principal.ref||Date.parse(input.handedOverAt)>Date.now()){
      return {outcome:"blocked",reason:"handover_requires_genuine_evidence"};
    }
  }
  const row = await db
    .prepare("SELECT * FROM warehouse_releases WHERE id = ?")
    .bind(input.releaseId)
    .first<WarehouseReleaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.status === "pending_readiness" || row.status === "held_missing_carrier_id") {
    return { outcome: "blocked", reason: "cannot_handover_before_readiness" };
  }
  if (row.status === "handed_over") {
    return { outcome: "blocked", reason: "already_handed_over" };
  }

  const reviewed=await db.prepare("SELECT 1 FROM reviewed_warehouse_pickup WHERE release_id=?").bind(row.id).first();
  const authority=row.handover_mode==="carrier_delivery"?"reviewed_carrier_dispatch_handover":"supported_reviewed_pickup_releases";
  if(reviewed&&(!verify||!await db.prepare(`SELECT 1 FROM ${authority}
    WHERE release_id=? AND parcel_id=? AND batch_id=?`).bind(row.id,verify.parcelId,verify.batchId).first())){
    return {outcome:"blocked",reason:"reviewed_pickup_authority_unavailable"};
  }
  if(verify && (row.revision!==input.expectedRevision || ![
    "ready_for_pickup","delivery_requested","delivery_outcome_unknown",
  ].includes(row.status)))return {outcome:"conflict"};
  const res = await runUpdate(db, {
    table: "warehouse_releases",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "logistics",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "logistics.release_handover",
      payloadHash,
    },
    set: {
      status: "handed_over",
      handover_evidence_ref: input.handoverEvidenceRef.trim(),
      handed_over_at: input.handedOverAt,
      actor_ref: principal.ref,
      updated_at: input.handedOverAt,
    },
    ...(verify?{rows:[{table:"verified_warehouse_handovers",values:{
      release_id:row.id,release_revision:input.expectedRevision+1,parcel_id:verify.parcelId,parcel_revision:verify.parcelRevision,
      batch_id:verify.batchId,evidence_ref:input.handoverEvidenceRef,recorded_by:principal.ref,occurred_at:input.handedOverAt,
    }}]}:{}),
    audit: { mode: row.handover_mode },
    result: { status: "handed_over", revision: input.expectedRevision + 1 },
  }).catch((err:unknown)=>{
    if(verify&&err instanceof Error&&/verified_warehouse_handover_gate|reviewed_pickup_handover_guard|UNIQUE constraint failed: verified_warehouse_handovers/.test(err.message)){
      return {outcome:"evidence_or_custody_conflict"} as const;
    }
    throw err;
  });
  if(res.outcome==="evidence_or_custody_conflict")return {outcome:"blocked",reason:res.outcome};

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { status: ReleaseStatus; revision: number });
    return {
      outcome: res.outcome,
      status: prev?.status ?? "handed_over",
      revision: prev?.revision ?? input.expectedRevision + 1,
    };
  }
  return { outcome: res.outcome };
}
