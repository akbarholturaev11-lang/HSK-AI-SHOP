// Step 12.4. A06.3 Protected customer-supplied refund destination versioning,
// entitlement-driven refund payout intents (12.2 Salam / 12.3 Custom agency),
// actual manual transfer confirmation, duplicate evidence guard, and deletion
// workflow notification when obligations end (PLAN L669-685, L759; S08.03a).
import { customerNoticeSource } from "../notifications/sources";
import {
  resolveAccountObligationAndFinalizeDeletion,
  type ResolveObligationResult,
} from "../account/deletion";
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import type { AgencySettlementEntitlement } from "../cases/agency";
import type { SalamRescissionEntitlement } from "../cases/salam";
import { runCreate, runUpdate } from "../operations";
import { priorCreate } from "../db";
import { bindRefundDestination, canonicalRefundAccount, refundAccount, refundBank, refundBindingKeyTag } from "./destination-proof";

export type RefundDestinationReviewStatus = "pending_review" | "approved" | "rejected";
export type RefundIntentStatus =
  | "approved_pending"
  | "transfer_in_progress"
  | "unknown_reconciling"
  | "verified_refund"
  | "failed";

export interface RefundDestinationRow {
  id: string;
  case_id: string;
  customer_id: string;
  version: number;
  bank_name: string;
  recipient_name: string;
  masked_destination: string;
  review_status: RefundDestinationReviewStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

export interface RefundIntentRow {
  id: string;
  case_id: string;
  customer_id: string;
  contract_kind: "salam" | "custom_agency";
  entitlement_source: "salam_12_2" | "agency_12_3";
  amount_minor: number;
  disputed_held_minor: number;
  currency: string;
  destination_version: number;
  status: RefundIntentStatus;
  transfer_evidence_ref: string | null;
  attempt_count: number;
  verified_at: string | null;
  obligations_ended: number;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

const FORBIDDEN_SECRET_RE = /\b(pin|cvv|cvc|otp|password|passcode|secret)\b/i;

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

export function maskRefundDestination(raw: string): string {
  const clean = raw.replace(/\s+/g, "");
  if (clean.length <= 4) return "****";
  return `${"*".repeat(Math.min(12, clean.length - 4))}${clean.slice(-4)}`;
}

export interface RegisterRefundDestinationInput {
  key: string;
  caseId: string;
  customerId: string;
  bankName: string;
  recipientName: string;
  accountOrCard: string;
  protectedAccountKey?: string;
}

export type RegisterRefundDestinationResult =
  | { outcome: "applied" | "replayed"; destination: RefundDestinationRow }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Records a protected customer-supplied refund destination version.
 * Every new or changed destination enters `pending_review` and MUST be reviewed
 * by the owner before payout.
 */
export async function registerRefundDestination(
  db: D1Database,
  principal: Principal,
  input: RegisterRefundDestinationInput,
): Promise<RegisterRefundDestinationResult> {
  const isOwnerOrOps = principal.kind === "owner" || principal.kind === "agent";
  const isSelfCustomer = principal.kind === "customer" && principal.ref === input.customerId;
  if (!isOwnerOrOps && !isSelfCustomer) return { outcome: "forbidden" };

  const fields = [input.bankName, input.recipientName, input.accountOrCard];
  if (fields.some((f) => FORBIDDEN_SECRET_RE.test(f))) {
    return { outcome: "invalid", reason: "forbidden_secret_in_destination" };
  }
  if (
    input.caseId.trim().length < 2 ||
    input.bankName.trim().length < 2 ||
    input.recipientName.trim().length < 2 ||
    input.accountOrCard.trim().length < 4
  ) {
    return { outcome: "invalid", reason: "invalid_destination_fields" };
  }

  const exactKey=input.protectedAccountKey;
  const action="refunds.destination_register";
  let accountTag:string|null=null;
  let keyTag:string|null=null;
  let opHash:string|null=null;
  if(exactKey){
    if(!isSelfCustomer||principal.credentialId===null||!refundAccount.safeParse(input.accountOrCard).success||!refundBank.safeParse(input.bankName).success){
      return {outcome:"forbidden"};
    }
    keyTag=await refundBindingKeyTag(exactKey);
    accountTag=await bindRefundDestination(exactKey,input.caseId.trim(),input.customerId,input.bankName,input.accountOrCard);
    opHash=await digestToken(JSON.stringify([action,input.caseId,input.customerId,input.bankName,input.recipientName,accountTag]));
    const prior=await priorCreate(db,"refund_destinations",{key:input.key,actor:principal.ref,action,payloadHash:opHash});
    if(prior?.outcome==="key_reused")return prior;
    if(prior?.outcome==="replayed"){
      const destination=await db.prepare("SELECT * FROM refund_destinations WHERE id=?").bind(prior.id).first<RefundDestinationRow>();
      return destination?{outcome:"replayed",destination}:{outcome:"conflict"};
    }
  }
  const latest = await db
    .prepare("SELECT MAX(version) AS max_ver FROM refund_destinations WHERE case_id = ?")
    .bind(input.caseId.trim())
    .first<{ max_ver: number | null }>();
  const nextVersion = (latest?.max_ver ?? 0) + 1;
  const masked = maskRefundDestination(exactKey?canonicalRefundAccount(input.accountOrCard):input.accountOrCard.trim());
  const id = `rdst_${(
    await digestToken(`rdst:${input.caseId.trim()}:v${nextVersion}`)
  ).slice(0, 20)}`;
  const payloadHash = opHash ?? await digestToken(JSON.stringify([action, input, nextVersion]));

  const res = await runCreate(db, {
    table: "refund_destinations",
    id,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action,
      payloadHash,
    },
    values: {
      case_id: input.caseId.trim(),
      customer_id: input.customerId,
      version: nextVersion,
      bank_name: input.bankName.trim(),
      recipient_name: input.recipientName.trim(),
      masked_destination: masked,
      review_status: "pending_review",
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      actor_ref: principal.ref,
    },
    ...(accountTag?{rows:[{table:"exact_customer_refund_destinations",values:{
      destination_id:id,account_tag:accountTag,key_tag:keyTag,case_id:input.caseId.trim(),customer_id:input.customerId,
    }}]}:{}),
    audit: { version: nextVersion },
    result: { id, version: nextVersion },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const row = await db
      .prepare("SELECT * FROM refund_destinations WHERE id = ?")
      .bind(id)
      .first<RefundDestinationRow>();
    if (row === null) return { outcome: "conflict" };
    return { outcome: res.outcome, destination: row };
  }
  return { outcome: res.outcome };
}

export interface ReviewRefundDestinationInput {
  key: string;
  destinationId: string;
  expectedRevision: number;
  decision: "approved" | "rejected";
  reviewedAt: string;
  note?: string;
}

export type ReviewRefundDestinationResult =
  | { outcome: "applied" | "replayed"; destination: RefundDestinationRow }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/** Owner-only review of a customer-supplied destination version. */
export async function reviewRefundDestination(
  db: D1Database,
  principal: Principal,
  input: ReviewRefundDestinationInput,
): Promise<ReviewRefundDestinationResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!isValidIso(input.reviewedAt)) {
    return { outcome: "invalid", reason: "invalid_reviewed_at" };
  }

  const row = await db
    .prepare("SELECT * FROM refund_destinations WHERE id = ?")
    .bind(input.destinationId)
    .first<RefundDestinationRow>();
  if (row === null) return { outcome: "not_found" };

  const payloadHash = await digestToken(JSON.stringify(["refunds.destination_review", input]));
  const res = await runUpdate(db, {
    table: "refund_destinations",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.destination_review",
      payloadHash,
    },
    set: {
      review_status: input.decision,
      reviewed_by: principal.ref,
      reviewed_at: input.reviewedAt,
      review_note: input.note?.trim() || null,
      actor_ref: principal.ref,
    },
    audit: { version: row.version, status: input.decision },
    result: { id: row.id, review_status: input.decision },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM refund_destinations WHERE id = ?")
      .bind(row.id)
      .first<RefundDestinationRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, destination: updated };
  }
  return { outcome: res.outcome };
}

export type SelectedRefundEntitlement =
  | SalamRescissionEntitlement
  | AgencySettlementEntitlement;

export interface ApproveRefundIntentInput {
  key: string;
  caseId: string;
  customerId: string;
  destinationVersion: number;
  entitlement: SelectedRefundEntitlement;
}

export type ApproveRefundIntentResult =
  | { outcome: "applied" | "replayed"; intent: RefundIntentRow; paid: false }
  | { outcome: "forbidden" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

async function getLatestDestination(
  db: D1Database,
  caseId: string,
): Promise<RefundDestinationRow | null> {
  return db
    .prepare("SELECT * FROM refund_destinations WHERE case_id = ? ORDER BY version DESC LIMIT 1")
    .bind(caseId)
    .first<RefundDestinationRow>();
}

/**
 * Approves a refund intent from a Step 12.2 (Salam) or Step 12.3 (Custom agency)
 * entitlement.
 * - Approval is NOT payout (`status = 'approved_pending'`, `paid: false`).
 * - Requires the latest customer-supplied destination version to be owner-approved.
 * - Pays undisputed amounts independently even when disputed amounts remain held.
 */
export async function approveRefundIntent(
  db: D1Database,
  principal: Principal,
  input: ApproveRefundIntentInput,
): Promise<ApproveRefundIntentResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const entitlement = input.entitlement;
  const amountMinor =
    entitlement.contractKind === "salam"
      ? entitlement.refundableRemainingMinor
      : entitlement.undisputedRefundDueMinor;
  const disputedHeldMinor =
    entitlement.contractKind === "salam" ? 0 : entitlement.pendingReconciliationMinor;
  const entitlementSource =
    entitlement.contractKind === "salam" ? "salam_12_2" : "agency_12_3";

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { outcome: "invalid", reason: "no_undisputed_refund_due" };
  }

  const latestDest = await getLatestDestination(db, input.caseId.trim());
  if (
    latestDest === null ||
    latestDest.version !== input.destinationVersion ||
    latestDest.review_status !== "approved"
  ) {
    return { outcome: "blocked", reason: "destination_review_required" };
  }

  const intentId = `rfnd_${(
    await digestToken(`rfnd:${input.caseId.trim()}:${input.key}`)
  ).slice(0, 20)}`;
  const payloadHash = await digestToken(JSON.stringify(["refunds.approve", input]));

  const res = await runCreate(db, {
    table: "refund_intents",
    id: intentId,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.approve",
      payloadHash,
    },
    values: {
      case_id: input.caseId.trim(),
      customer_id: input.customerId,
      contract_kind: input.entitlement.contractKind,
      entitlement_source: entitlementSource,
      amount_minor: amountMinor,
      disputed_held_minor: disputedHeldMinor,
      currency: input.entitlement.currency,
      destination_version: latestDest.version,
      status: "approved_pending",
      transfer_evidence_ref: null,
      attempt_count: 0,
      verified_at: null,
      obligations_ended: 0,
      actor_ref: principal.ref,
    },
    audit: {
      amount_minor: amountMinor,
      source: entitlementSource,
      destination_version: latestDest.version,
    },
    result: { intentId },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const row = await db
      .prepare("SELECT * FROM refund_intents WHERE id = ?")
      .bind(intentId)
      .first<RefundIntentRow>();
    if (row === null) return { outcome: "conflict" };
    return { outcome: res.outcome, intent: row, paid: false };
  }
  return { outcome: res.outcome };
}

export interface InitiateManualTransferInput {
  key: string;
  intentId: string;
  expectedRevision: number;
  destinationVersion: number;
}

export type RefundMutationResult =
  | { outcome: "applied" | "replayed"; intent: RefundIntentRow }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Owner initiates manual bank/card transfer for an approved refund intent.
 * Blocks if customer submitted a newer unreviewed destination version or if an
 * earlier transfer attempt is still in `unknown_reconciling`.
 */
export async function initiateManualTransfer(
  db: D1Database,
  principal: Principal,
  input: InitiateManualTransferInput,
): Promise<RefundMutationResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const row = await db
    .prepare("SELECT * FROM refund_intents WHERE id = ?")
    .bind(input.intentId)
    .first<RefundIntentRow>();
  if (row === null) return { outcome: "not_found" };

  if (row.status === "unknown_reconciling") {
    return { outcome: "blocked", reason: "reconcile_unknown_transfer_first" };
  }
  if (row.status !== "approved_pending" && row.status !== "failed") {
    return { outcome: "blocked", reason: "intent_not_ready_for_transfer" };
  }

  const latestDest = await getLatestDestination(db, row.case_id);
  if (
    latestDest === null ||
    latestDest.version !== input.destinationVersion ||
    latestDest.review_status !== "approved"
  ) {
    return { outcome: "blocked", reason: "destination_changed_review_required" };
  }

  const nextAttempt = row.attempt_count + 1;
  const payloadHash = await digestToken(JSON.stringify(["refunds.transfer_initiate", input]));
  const res = await runUpdate(db, {
    table: "refund_intents",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.transfer_initiate",
      payloadHash,
    },
    set: {
      status: "transfer_in_progress",
      destination_version: latestDest.version,
      attempt_count: nextAttempt,
      actor_ref: principal.ref,
    },
    audit: { attempt: nextAttempt, destination_version: latestDest.version },
    result: { intentId: row.id, status: "transfer_in_progress" },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM refund_intents WHERE id = ?")
      .bind(row.id)
      .first<RefundIntentRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, intent: updated };
  }
  return { outcome: res.outcome };
}

/** Marks an ambiguous in-progress transfer as `unknown_reconciling` so retries wait for reconciliation. */
export async function markTransferUnknown(
  db: D1Database,
  principal: Principal,
  input: { key: string; intentId: string; expectedRevision: number },
): Promise<RefundMutationResult> {
  if (principal.kind !== "owner" && principal.kind !== "agent") return { outcome: "forbidden" };

  const row = await db
    .prepare("SELECT * FROM refund_intents WHERE id = ?")
    .bind(input.intentId)
    .first<RefundIntentRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.status !== "transfer_in_progress") {
    return { outcome: "blocked", reason: "transfer_not_in_progress" };
  }

  const payloadHash = await digestToken(JSON.stringify(["refunds.transfer_unknown", input]));
  const res = await runUpdate(db, {
    table: "refund_intents",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.transfer_unknown",
      payloadHash,
    },
    set: { status: "unknown_reconciling", actor_ref: principal.ref },
    audit: { attempt: row.attempt_count },
    result: { intentId: row.id, status: "unknown_reconciling" },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM refund_intents WHERE id = ?")
      .bind(row.id)
      .first<RefundIntentRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, intent: updated };
  }
  return { outcome: res.outcome };
}

/** Owner marks a verified failed transfer so safe retry is possible without marking refunded. */
export async function markTransferFailed(
  db: D1Database,
  principal: Principal,
  input: { key: string; intentId: string; expectedRevision: number },
): Promise<RefundMutationResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const row = await db
    .prepare("SELECT * FROM refund_intents WHERE id = ?")
    .bind(input.intentId)
    .first<RefundIntentRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.status !== "transfer_in_progress" && row.status !== "unknown_reconciling") {
    return { outcome: "blocked", reason: "transfer_not_active_or_unknown" };
  }

  const payloadHash = await digestToken(JSON.stringify(["refunds.transfer_failed", input]));
  const res = await runUpdate(db, {
    table: "refund_intents",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.transfer_failed",
      payloadHash,
    },
    set: { status: "failed", actor_ref: principal.ref },
    audit: { attempt: row.attempt_count },
    result: { intentId: row.id, status: "failed" },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM refund_intents WHERE id = ?")
      .bind(row.id)
      .first<RefundIntentRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, intent: updated };
  }
  return { outcome: res.outcome };
}

export interface ConfirmManualTransferInput {
  key: string;
  intentId: string;
  expectedRevision: number;
  transferEvidenceRef: string;
  occurredAt: string;
  /** Set true when this payout settles the final pending refund obligation for the case. */
  obligationsEnded?: boolean;
}

export type ConfirmManualTransferResult =
  | {
      outcome: "applied" | "replayed";
      intent: RefundIntentRow;
      deletionNotification: ResolveObligationResult | null;
    }
  | { outcome: "duplicate_evidence"; existingIntentId: string }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Confirms an actual manual refund transfer with authoritative transfer evidence.
 * - Duplicate transfer evidence posts ONCE (`duplicate_evidence` on reuse).
 * - When `obligationsEnded` is true, notifies the Step 8.2 deletion workflow via
 *   `resolveAccountObligationAndFinalizeDeletion`.
 */
export async function confirmManualTransfer(
  db: D1Database,
  principal: Principal,
  input: ConfirmManualTransferInput,
): Promise<ConfirmManualTransferResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const evidenceRef = input.transferEvidenceRef.trim();
  if (evidenceRef.length < 3 || !isValidIso(input.occurredAt)) {
    return { outcome: "invalid", reason: "invalid_transfer_evidence" };
  }

  const row = await db
    .prepare("SELECT * FROM refund_intents WHERE id = ?")
    .bind(input.intentId)
    .first<RefundIntentRow>();
  if (row === null) return { outcome: "not_found" };

  // Duplicate transfer evidence posts once
  const existingEv = await db
    .prepare("SELECT id FROM refund_intents WHERE transfer_evidence_ref = ?")
    .bind(evidenceRef)
    .first<{ id: string }>();
  if (existingEv !== null) {
    return { outcome: "duplicate_evidence", existingIntentId: existingEv.id };
  }

  if (row.status !== "transfer_in_progress" && row.status !== "unknown_reconciling") {
    return { outcome: "blocked", reason: "transfer_must_be_initiated_first" };
  }

  const latestDest = await getLatestDestination(db, row.case_id);
  if (
    latestDest === null ||
    latestDest.version !== row.destination_version ||
    latestDest.review_status !== "approved"
  ) {
    return { outcome: "blocked", reason: "destination_changed_review_required" };
  }

  const ended = input.obligationsEnded === true;
  const payloadHash = await digestToken(JSON.stringify(["refunds.transfer_confirm", input]));
  const res = await runUpdate(db, {
    table: "refund_intents",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "refunds",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "refunds.transfer_confirm",
      payloadHash,
    },
    set: {
      status: "verified_refund",
      transfer_evidence_ref: evidenceRef,
      verified_at: input.occurredAt,
      obligations_ended: ended ? 1 : 0,
      actor_ref: principal.ref,
    },
    events: [customerNoticeSource("refund_completed")],
    audit: { amount_minor: row.amount_minor, obligations_ended: ended ? 1 : 0 },
    result: { intentId: row.id, status: "verified_refund" },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM refund_intents WHERE id = ?")
      .bind(row.id)
      .first<RefundIntentRow>();
    if (updated === null) return { outcome: "not_found" };

    let deletionNotification: ResolveObligationResult | null = null;
    if (ended) {
      deletionNotification = await resolveAccountObligationAndFinalizeDeletion(
        db,
        {
          customerId: row.customer_id,
          kind: "pending_refund",
          refId: row.case_id,
        },
        new Date(input.occurredAt),
      );
    }
    return { outcome: res.outcome, intent: updated, deletionNotification };
  }
  return { outcome: res.outcome };
}
