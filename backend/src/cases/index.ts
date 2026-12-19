// Step 12.1. C10.1–C10.4 & A05.1 One case per eligible issue, contract/custody routing,
// support-assisted fallback when evidence unavailable, and refund transfer guard (S04.01i, S08.03a).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { runCreate, runUpdate, storedResult } from "../operations";

export type CaseContractKind = "salam" | "custom_agency" | "laklak_handoff";
export type CaseCustodyState = "pre_purchase" | "in_transit" | "at_warehouse" | "received";
export type CaseReasonCode =
  | "cancel_before_purchase"
  | "delay_or_non_delivery"
  | "defect_or_damaged"
  | "wrong_or_missing_item"
  | "other_lawful_remedy";
export type CaseRoute =
  | "pre_purchase_cancellation"
  | "pre_receipt_remedy_review"
  | "in_flight_remedy_review"
  | "post_receipt_return_review";
export type CaseEvidenceStatus = "provided" | "unavailable_support_fallback";
export type CaseStatus = "active" | "refunded" | "closed";

export interface ReturnCaseRow {
  id: string;
  order_ref: string;
  item_ref: string;
  issue_key: string;
  authorized_customer_ref: string;
  contract_kind: "salam" | "custom_agency";
  formed: number;
  purchased: number;
  custody_state: CaseCustodyState;
  route: CaseRoute;
  reason_code: CaseReasonCode;
  quantity: number;
  eligible_amount_minor: number;
  refunded_minor: number;
  currency: string;
  evidence_status: CaseEvidenceStatus;
  evidence_ref: string | null;
  support_assisted: number;
  status: CaseStatus;
  refund_transfer_evidence_ref: string | null;
  refunded_at: string | null;
  private_destination_ref: string | null;
  actor_ref: string;
  revision: number;
  last_operation_key: string;
}

export interface SafeReturnCaseView {
  caseId: string;
  orderRef: string;
  itemRef: string;
  issueKey: string;
  contractKind: "salam" | "custom_agency";
  route: CaseRoute;
  reasonCode: CaseReasonCode;
  quantity: number;
  eligibleAmountMinor: number;
  refundedMinor: number;
  currency: string;
  evidenceStatus: CaseEvidenceStatus;
  supportAssisted: boolean;
  status: CaseStatus;
  refundedAt: string | null;
  privateDestinationRedacted: true;
  revision: number;
}

function isOpsActor(p: Principal): boolean {
  return p.kind === "owner" || p.kind === "agent";
}

function isValidIso(s: string): boolean {
  return !Number.isNaN(Date.parse(s));
}

function toSafeView(row: ReturnCaseRow): SafeReturnCaseView {
  return {
    caseId: row.id,
    orderRef: row.order_ref,
    itemRef: row.item_ref,
    issueKey: row.issue_key,
    contractKind: row.contract_kind,
    route: row.route,
    reasonCode: row.reason_code,
    quantity: row.quantity,
    eligibleAmountMinor: row.eligible_amount_minor,
    refundedMinor: row.refunded_minor,
    currency: row.currency,
    evidenceStatus: row.evidence_status,
    supportAssisted: row.support_assisted === 1,
    status: row.status,
    refundedAt: row.refunded_at,
    privateDestinationRedacted: true,
    revision: row.revision,
  };
}

function resolveRoute(
  formed: boolean,
  purchased: boolean,
  custodyState: CaseCustodyState,
  reasonCode: CaseReasonCode,
): CaseRoute {
  if (!formed || !purchased || custodyState === "pre_purchase") {
    return "pre_purchase_cancellation";
  }
  if (custodyState !== "received" && reasonCode === "defect_or_damaged") {
    return "pre_receipt_remedy_review";
  }
  if (custodyState !== "received") {
    return "in_flight_remedy_review";
  }
  return "post_receipt_return_review";
}

export interface OpenReturnCaseInput {
  key: string;
  orderRef: string;
  itemRef: string;
  issueKey: string;
  authorizedCustomerRef: string;
  contractKind: CaseContractKind;
  formed: boolean;
  purchased: boolean;
  custodyState: CaseCustodyState;
  reasonCode: CaseReasonCode;
  quantity: number;
  eligibleAmountMinor: number;
  currency?: string;
  evidenceRef?: string | null;
  evidenceUnavailable?: boolean;
  supportAssisted?: boolean;
  privateDestinationRef?: string | null;
}

export type OpenReturnCaseResult =
  | {
      outcome: "applied" | "replayed" | "existing";
      caseView: SafeReturnCaseView;
    }
  | { outcome: "forbidden" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Opens ONE case per eligible (orderRef, itemRef, issueKey).
 * - Repeated submission returns the same existing case without creating duplicates.
 * - LakLak handoff orders are never returned via Shop.
 * - Missing/unobtainable photo or evidence NEVER blocks a lawful complaint:
 *   automatically records `unavailable_support_fallback` and support-assisted registration.
 */
export async function openReturnCase(
  db: D1Database,
  principal: Principal,
  input: OpenReturnCaseInput,
): Promise<OpenReturnCaseResult> {
  const isOwnerCustomer =
    principal.kind === "customer" && principal.ref === input.authorizedCustomerRef;
  if (!isOpsActor(principal) && !isOwnerCustomer) {
    return { outcome: "forbidden" };
  }

  if (input.contractKind === "laklak_handoff") {
    return { outcome: "blocked", reason: "laklak_return_not_handled_by_shop" };
  }

  if (
    input.orderRef.trim().length < 2 ||
    input.itemRef.trim().length < 1 ||
    input.issueKey.trim().length < 2 ||
    !Number.isSafeInteger(input.quantity) ||
    input.quantity <= 0 ||
    !Number.isSafeInteger(input.eligibleAmountMinor) ||
    input.eligibleAmountMinor < 0
  ) {
    return { outcome: "invalid", reason: "invalid_case_fields" };
  }

  // Repeated submission opens the exact same case
  const existing = await db
    .prepare("SELECT * FROM return_cases WHERE order_ref = ? AND item_ref = ? AND issue_key = ?")
    .bind(input.orderRef.trim(), input.itemRef.trim(), input.issueKey.trim())
    .first<ReturnCaseRow>();
  if (existing !== null) {
    return { outcome: "existing", caseView: toSafeView(existing) };
  }

  const route = resolveRoute(input.formed, input.purchased, input.custodyState, input.reasonCode);
  const trimmedEvidence = input.evidenceRef?.trim() ?? "";
  const hasEvidence = trimmedEvidence.length >= 3 && input.evidenceUnavailable !== true;
  const evidenceStatus: CaseEvidenceStatus = hasEvidence
    ? "provided"
    : "unavailable_support_fallback";
  const supportAssisted = input.supportAssisted === true || !hasEvidence;

  const caseId = `cs_${(
    await digestToken(`cs:${input.orderRef.trim()}:${input.itemRef.trim()}:${input.issueKey.trim()}`)
  ).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify(["cases.open", input]));

  let res;
  try {
    res = await runCreate(db, {
      table: "return_cases",
      id: caseId,
      resourceType: "cases",
      credentialId: principal.credentialId,
      operation: {
        key: input.key,
        actor: principal.ref,
        action: "cases.open",
        payloadHash,
      },
      values: {
        order_ref: input.orderRef.trim(),
        item_ref: input.itemRef.trim(),
        issue_key: input.issueKey.trim(),
        authorized_customer_ref: input.authorizedCustomerRef,
        contract_kind: input.contractKind,
        formed: input.formed ? 1 : 0,
        purchased: input.purchased ? 1 : 0,
        custody_state: input.custodyState,
        route,
        reason_code: input.reasonCode,
        quantity: input.quantity,
        eligible_amount_minor: input.eligibleAmountMinor,
        refunded_minor: 0,
        currency: input.currency ?? "TJS",
        evidence_status: evidenceStatus,
        evidence_ref: hasEvidence ? trimmedEvidence : null,
        support_assisted: supportAssisted ? 1 : 0,
        status: "active",
        refund_transfer_evidence_ref: null,
        refunded_at: null,
        private_destination_ref: input.privateDestinationRef ?? null,
        actor_ref: principal.ref,
      },
      audit: {
        route,
        reason: input.reasonCode,
        support_assisted: supportAssisted ? 1 : 0,
      },
      result: { caseId },
    });
  } catch (err) {
    const raced = await db
      .prepare("SELECT * FROM return_cases WHERE order_ref = ? AND item_ref = ? AND issue_key = ?")
      .bind(input.orderRef.trim(), input.itemRef.trim(), input.issueKey.trim())
      .first<ReturnCaseRow>();
    if (raced !== null) return { outcome: "existing", caseView: toSafeView(raced) };
    throw err;
  }

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const row = await db
      .prepare("SELECT * FROM return_cases WHERE id = ?")
      .bind(caseId)
      .first<ReturnCaseRow>();
    if (row === null) return { outcome: "conflict" };
    return { outcome: res.outcome, caseView: toSafeView(row) };
  }
  return { outcome: res.outcome };
}

/**
 * Private read view: returns case details ONLY to the authorized customer or ops actor,
 * and NEVER discloses private destination details.
 */
export async function getReturnCaseForActor(
  db: D1Database,
  principal: Principal,
  caseId: string,
): Promise<{ outcome: "ok"; caseView: SafeReturnCaseView } | { outcome: "not_found" }> {
  const row = await db
    .prepare("SELECT * FROM return_cases WHERE id = ?")
    .bind(caseId)
    .first<ReturnCaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (!isOpsActor(principal) && principal.ref !== row.authorized_customer_ref) {
    return { outcome: "not_found" };
  }
  return { outcome: "ok", caseView: toSafeView(row) };
}

export interface CompleteCaseRefundInput {
  key: string;
  caseId: string;
  expectedRevision: number;
  amountMinor: number;
  transferEvidenceRef: string;
  occurredAt: string;
}

export type CompleteCaseRefundResult =
  | {
      outcome: "applied" | "replayed";
      caseView: SafeReturnCaseView;
    }
  | { outcome: "forbidden" }
  | { outcome: "not_found" }
  | { outcome: "blocked"; reason: string }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

/**
 * Completes a refund on an active case.
 * - Owner-only money action.
 * - Requires actual transfer evidence (never marks refunded without it).
 * - Blocks duplicate or excess full refunds (`refunded_minor + amountMinor > eligible_amount_minor`).
 */
export async function completeCaseRefund(
  db: D1Database,
  principal: Principal,
  input: CompleteCaseRefundInput,
): Promise<CompleteCaseRefundResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor <= 0 ||
    input.transferEvidenceRef.trim().length < 3 ||
    !isValidIso(input.occurredAt)
  ) {
    return { outcome: "invalid", reason: "invalid_refund_transfer_evidence" };
  }

  const row = await db
    .prepare("SELECT * FROM return_cases WHERE id = ?")
    .bind(input.caseId)
    .first<ReturnCaseRow>();
  if (row === null) return { outcome: "not_found" };
  if (row.status === "refunded" || row.refunded_minor + input.amountMinor > row.eligible_amount_minor) {
    return { outcome: "blocked", reason: "duplicate_or_excess_refund" };
  }

  const nextRefunded = row.refunded_minor + input.amountMinor;
  const nextStatus: CaseStatus =
    nextRefunded === row.eligible_amount_minor ? "refunded" : "active";
  const payloadHash = await digestToken(JSON.stringify(["cases.refund_complete", input]));

  const res = await runUpdate(db, {
    table: "return_cases",
    id: row.id,
    expectedRevision: input.expectedRevision,
    resourceType: "cases",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "cases.refund_complete",
      payloadHash,
    },
    set: {
      refunded_minor: nextRefunded,
      status: nextStatus,
      refund_transfer_evidence_ref: input.transferEvidenceRef.trim(),
      refunded_at: input.occurredAt,
      actor_ref: principal.ref,
    },
    audit: {
      amount_minor: input.amountMinor,
      status: nextStatus,
    },
    result: { caseId: row.id },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    storedResult(res, (v) => v as { caseId: string });
    const updated = await db
      .prepare("SELECT * FROM return_cases WHERE id = ?")
      .bind(row.id)
      .first<ReturnCaseRow>();
    if (updated === null) return { outcome: "not_found" };
    return { outcome: res.outcome, caseView: toSafeView(updated) };
  }
  return { outcome: res.outcome };
}

export * from "./salam";
export * from "./agency";
export * from "./buyout";
