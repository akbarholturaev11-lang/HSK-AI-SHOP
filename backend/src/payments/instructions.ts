// Step 10.6. Versioned lawful receiving methods under Finance settings,
// C06/C07 manual payment instruction issuer with pre-issue rechecks and
// atomic reserve coupling, and idempotent private receipt submission
// (PLAN S08.01a, S08.01b, S01.03; migration 0045_receiving_and_instructions.sql).
//
// Invariants:
// - Owner-only management of lawful receiving methods (bank/logo, recipient,
//   account/card, optional genuine QR, active/verified state).
// - NEVER collects or stores PIN, CVV, CVC, or passwords.
// - Rotating or deactivating a receiving method stops NEW instructions from
//   using it while historical issued instructions remain 100% traceable and
//   reconcilable with their immutable snapshot.
// - Missing active verified receiving method OR a losing atomic reserve emits
//   NO payable details (fail closed; no invented bank details, no bank API).
// - Customer receipt upload ("I have paid") records ONE private pending
//   submission (deduplicated on timeout retry), NEVER marks paid, NEVER
//   asserts formed Salam, and NEVER authorizes procurement before owner
//   verifies actual bank credit.

import { operationKeySchema } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { actorLabel, type Principal } from "../auth/policy";
import {
  createAtomicReserveIntention,
  markIntentionFundsState,
  type IntentionKind,
  type OrderCapitalInput,
} from "../finance/reserve";
import { computeAvailableCapacity } from "../finance/capacity";
import { runCreate, runStepUpCreate, runUpdate, storedResult, type CreateCommand } from "../operations";

export type PaymentScreenCode = "C06" | "C07";
export type PaymentInstructionState =
  | "awaiting_transfer"
  | "receipt_submitted_pending_owner"
  | "verified_paid"
  | "expired_unpaid";

export interface ReceivingMethodRow {
  id: string;
  bank_name: string;
  bank_logo_ref: string | null;
  recipient_name: string;
  account_or_card: string;
  qr_evidence_ref: string | null;
  active: number;
  verified: number;
  version: number;
  actor_ref: string;
  revision: number;
}

export interface ReceivingMethodVersionRow {
  id: string;
  receiving_method_id: string;
  version: number;
  bank_name: string;
  bank_logo_ref: string | null;
  recipient_name: string;
  account_or_card: string;
  qr_evidence_ref: string | null;
  active: number;
  verified: number;
  actor_ref: string;
  recorded_at: string;
}

export interface CreateReceivingMethodInput {
  key: string;
  bankName: string;
  bankLogoRef?: string | null;
  recipientName: string;
  accountOrCard: string;
  qrEvidenceRef?: string | null;
  active?: boolean;
  verified?: boolean;
  ownerDraftApproval?: { receipt: string; body: { bank_name: string; recipient_name: string; account_or_card: string } };
}

export interface UpdateReceivingMethodInput {
  key: string;
  receivingMethodId: string;
  expectedRevision: number;
  bankName?: string;
  bankLogoRef?: string | null;
  recipientName?: string;
  accountOrCard?: string;
  qrEvidenceRef?: string | null;
  active?: boolean;
  verified?: boolean;
}

export type ReceivingOpResult =
  | { outcome: "applied"; id: string; version: number; revision: number }
  | { outcome: "replayed"; id: string; version: number; revision: number }
  | { outcome: "forbidden" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "not_found" }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" }
  | { outcome: "step_up_required" };

export interface PaymentInstructionRow {
  id: string;
  screen_code: PaymentScreenCode;
  order_ref: string;
  intention_id: string;
  receiving_method_id: string;
  receiving_method_version: number;
  snap_bank_name: string;
  snap_bank_logo_ref: string | null;
  snap_recipient_name: string;
  snap_account_or_card: string;
  snap_qr_evidence_ref: string | null;
  exact_amount_tjs_minor: number;
  currency: "TJS";
  destination_locality_id: string;
  delivery_deadline_at: string;
  expires_at: string;
  custom_quote_id: string | null;
  custom_carrier_id: string | null;
  custom_carrier_version: number | null;
  custom_terms_evidence_ref: string | null;
  payment_state: PaymentInstructionState;
  salam_formed: number;
  procurement_authorized: number;
  actor_ref: string;
  issued_at: string;
  revision: number;
}

export interface IssuePaymentInstructionInput {
  key: string;
  screenCode: PaymentScreenCode;
  orderRef: string;
  expectedPoolRevision: number;
  /** Recheck gates required before first issue. */
  consentAccepted: boolean;
  eligible: boolean;
  /** Required true for C06 (Salam): specific identified supplier item is not eligible Salam. */
  isFungibleSpecifiedGoods?: boolean;
  exactAmountTjsMinor: number;
  destinationLocalityId: string;
  deliveryDeadlineAt: string;
  hasActiveNotificationChannel: boolean;
  /** Reserve / funding parameters passed to Step 10.5 atomic reserve. */
  totalExposureTjsMinor: number;
  orderCapital?: OrderCapitalInput;
  /** Server-only checked owning customer accepting exact C07 policy; not an HTTP body field. */
  reviewedCustomerCheckout?: true;
  /** Trusted canonical C07 contract evidence; not an HTTP payload. */
  customAgreement?: { quoteId: string; carrierId: string; carrierVersion: number; termsEvidenceRef: string };
  expiresAt: string;
  /** Optional explicit receiving method id; defaults to latest active verified method. */
  receivingMethodId?: string;
}

export type IssueBlockReason =
  | "missing_consent"
  | "ineligible_order"
  | "ineligible_salam_subject"
  | "invalid_amount"
  | "missing_destination_or_deadline"
  | "missing_active_channel"
  | "no_active_verified_receiving_method"
  | "reserve_failed"
  | "custom_terms_unavailable";

export type IssuePaymentInstructionResult =
  | {
      outcome: "issued";
      instruction: PaymentInstructionRow;
      poolRevision: number;
      bankApiRequired: false;
      copyDetails: {
        bankName: string;
        recipientName: string;
        accountOrCard: string;
        exactAmountTjsMinor: number;
        orderRef: string;
      };
    }
  | {
      outcome: "blocked";
      reason: IssueBlockReason;
      detail: string;
      payableDetailsEmitted: false;
    }
  | { outcome: "forbidden" }
  | { outcome: "conflict"; message: string };

export interface SubmitCustomerReceiptInput {
  key: string;
  instructionId: string;
  evidenceRef: string;
  receiptFingerprint: string;
  submittedBy: string;
}

export type SubmitCustomerReceiptResult =
  | {
      outcome: "recorded" | "deduplicated";
      submissionId: string;
      instructionId: string;
      status: "pending_owner_verification";
      paid: false;
      salamFormed: false;
      procurementAuthorized: false;
    }
  | { outcome: "not_found" }
  | { outcome: "evidence_missing" }
  | { outcome: "invalid"; reason: string }
  | { outcome: "conflict"; message: string };

const FORBIDDEN_SECRET_RE = /\b(pin|cvv|cvc|password|passcode|otp|secret)\b/i;

function containsForbiddenCredential(values: (string | null | undefined)[]): boolean {
  return values.some((v) => typeof v === "string" && FORBIDDEN_SECRET_RE.test(v));
}

function isNonEmpty(s: string | undefined | null): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

/**
 * Owner-only creation of a lawful merchant receiving method under Finance settings.
 * Records v1 in receiving_method_versions atomically. Never stores PIN/CVV/password.
 */
export async function createReceivingMethod(
  db: D1Database,
  principal: Principal,
  input: CreateReceivingMethodInput,
): Promise<ReceivingOpResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  if (
    !isNonEmpty(input.bankName) ||
    input.bankName.trim().length < 2 ||
    !isNonEmpty(input.recipientName) ||
    input.recipientName.trim().length < 2 ||
    !isNonEmpty(input.accountOrCard) ||
    input.accountOrCard.trim().length < 4
  ) {
    return { outcome: "invalid", reason: "missing_required_receiving_fields" };
  }

  if (
    containsForbiddenCredential([
      input.bankName,
      input.recipientName,
      input.accountOrCard,
      input.bankLogoRef,
      input.qrEvidenceRef,
    ])
  ) {
    return { outcome: "invalid", reason: "forbidden_credential_field" };
  }

  const approval = input.ownerDraftApproval;
  if (approval && (principal.via === "bridge" || input.active !== false || input.verified !== false ||
      input.qrEvidenceRef !== undefined || input.bankLogoRef !== undefined ||
      approval.body.bank_name !== input.bankName.trim() || approval.body.recipient_name !== input.recipientName.trim() ||
      approval.body.account_or_card !== input.accountOrCard.trim())) return { outcome: "forbidden" };
  const activeInt = input.active === false ? 0 : 1;
  const verifiedInt = input.verified === false ? 0 : 1;
  const id = `rm_${(await digestToken(`rm:${input.key}:${input.accountOrCard}`)).slice(0, 22)}`;
  const verId = `rmv_${(await digestToken(`rmv:${id}:1`)).slice(0, 22)}`;
  const payloadHash = await digestToken(
    JSON.stringify([
      "receiving.create",
      input.bankName.trim(),
      input.bankLogoRef ?? null,
      input.recipientName.trim(),
      input.accountOrCard.trim(),
      input.qrEvidenceRef ?? null,
      activeInt,
      verifiedInt,
    ]),
  );

  const command: CreateCommand = {
    table: "receiving_methods",
    id,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: approval ? "receiving.prepare_draft" : "receiving.create",
      payloadHash,
    },
    values: {
      bank_name: input.bankName.trim(),
      bank_logo_ref: input.bankLogoRef?.trim() ?? null,
      recipient_name: input.recipientName.trim(),
      account_or_card: input.accountOrCard.trim(),
      qr_evidence_ref: input.qrEvidenceRef?.trim() ?? null,
      active: activeInt,
      verified: verifiedInt,
      version: 1,
      actor_ref: principal.ref,
    },
    rows: [
      {
        table: "receiving_method_versions",
        values: {
          id: verId,
          receiving_method_id: id,
          version: 1,
          bank_name: input.bankName.trim(),
          bank_logo_ref: input.bankLogoRef?.trim() ?? null,
          recipient_name: input.recipientName.trim(),
          account_or_card: input.accountOrCard.trim(),
          qr_evidence_ref: input.qrEvidenceRef?.trim() ?? null,
          active: activeInt,
          verified: verifiedInt,
          actor_ref: principal.ref,
        },
      },
    ],
    audit: { active: activeInt, verified: verifiedInt, version: 1 },
    result: { id, version: 1, revision: 1 },
  };
  const res = approval ? await runStepUpCreate(db, {
    ...command, credentialId: principal.credentialId,
    operation: { key: input.key, actor: actorLabel(principal), action: "receiving.prepare_draft" },
    stepUpReceiptId: approval.receipt, approval: { target: "shop-receiving-draft", body: approval.body },
  }) : await runCreate(db, command);

  if (res.outcome === "applied") return { outcome: "applied", id, version: 1, revision: 1 };
  if (res.outcome === "replayed") {
    const prev = storedResult(res, (v) => v as { id: string; version: number; revision: number });
    return {
      outcome: "replayed",
      id: prev?.id ?? res.id,
      version: prev?.version ?? 1,
      revision: prev?.revision ?? 1,
    };
  }
  return { outcome: res.outcome };
}

/**
 * Owner-only update/rotation/deactivation of a receiving method.
 * Appends a new immutable version row; never alters previously issued instructions.
 */
export async function updateReceivingMethod(
  db: D1Database,
  principal: Principal,
  input: UpdateReceivingMethodInput,
): Promise<ReceivingOpResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const current = await db
    .prepare("SELECT * FROM receiving_methods WHERE id = ?")
    .bind(input.receivingMethodId)
    .first<ReceivingMethodRow>();
  if (current === null) return { outcome: "not_found" };

  const bankName = input.bankName !== undefined ? input.bankName.trim() : current.bank_name;
  const bankLogoRef = input.bankLogoRef !== undefined ? (input.bankLogoRef?.trim() ?? null) : current.bank_logo_ref;
  const recipientName = input.recipientName !== undefined ? input.recipientName.trim() : current.recipient_name;
  const accountOrCard = input.accountOrCard !== undefined ? input.accountOrCard.trim() : current.account_or_card;
  const qrEvidenceRef =
    input.qrEvidenceRef !== undefined ? (input.qrEvidenceRef?.trim() ?? null) : current.qr_evidence_ref;
  const activeInt = input.active !== undefined ? (input.active ? 1 : 0) : current.active;
  const verifiedInt = input.verified !== undefined ? (input.verified ? 1 : 0) : current.verified;

  if (bankName.length < 2 || recipientName.length < 2 || accountOrCard.length < 4) {
    return { outcome: "invalid", reason: "missing_required_receiving_fields" };
  }
  if (containsForbiddenCredential([bankName, recipientName, accountOrCard, bankLogoRef, qrEvidenceRef])) {
    return { outcome: "invalid", reason: "forbidden_credential_field" };
  }

  const nextVersion = current.version + 1;
  const verId = `rmv_${(await digestToken(`rmv:${current.id}:${nextVersion}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(
    JSON.stringify([
      "receiving.update",
      current.id,
      input.expectedRevision,
      bankName,
      bankLogoRef,
      recipientName,
      accountOrCard,
      qrEvidenceRef,
      activeInt,
      verifiedInt,
    ]),
  );

  const res = await runUpdate(db, {
    table: "receiving_methods",
    id: current.id,
    expectedRevision: input.expectedRevision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    set: {
      bank_name: bankName,
      bank_logo_ref: bankLogoRef,
      recipient_name: recipientName,
      account_or_card: accountOrCard,
      qr_evidence_ref: qrEvidenceRef,
      active: activeInt,
      verified: verifiedInt,
      version: nextVersion,
      actor_ref: principal.ref,
      updated_at: new Date().toISOString(),
    },
    rows: [
      {
        table: "receiving_method_versions",
        values: {
          id: verId,
          receiving_method_id: current.id,
          version: nextVersion,
          bank_name: bankName,
          bank_logo_ref: bankLogoRef,
          recipient_name: recipientName,
          account_or_card: accountOrCard,
          qr_evidence_ref: qrEvidenceRef,
          active: activeInt,
          verified: verifiedInt,
          actor_ref: principal.ref,
        },
      },
    ],
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "receiving.update",
      payloadHash,
    },
    audit: { active: activeInt, verified: verifiedInt, version: nextVersion },
    result: { id: current.id, version: nextVersion },
  });

  if (res.outcome === "applied") {
    return { outcome: "applied", id: current.id, version: nextVersion, revision: res.revision };
  }
  if (res.outcome === "replayed") {
    return { outcome: "replayed", id: current.id, version: nextVersion, revision: res.revision };
  }
  if (res.outcome === "step_up_required") return { outcome: "forbidden" };
  return { outcome: res.outcome };
}

export async function listActiveVerifiedReceivingMethods(db: D1Database): Promise<ReceivingMethodRow[]> {
  const rows = await db
    .prepare("SELECT * FROM receiving_methods WHERE active = 1 AND verified = 1 ORDER BY updated_at DESC, id ASC")
    .all<ReceivingMethodRow>();
  return rows.results;
}

export async function getReceivingMethodHistory(
  db: D1Database,
  receivingMethodId: string,
): Promise<ReceivingMethodVersionRow[]> {
  const rows = await db
    .prepare("SELECT * FROM receiving_method_versions WHERE receiving_method_id = ? ORDER BY version ASC")
    .bind(receivingMethodId)
    .all<ReceivingMethodVersionRow>();
  return rows.results;
}

/**
 * Issues immutable C06 (Salam) or C07 (Custom) manual payment instructions.
 *
 * Pre-issue recheck order:
 * 1. Consent, eligibility (+ Salam fungible subject check), exact TJS amount,
 *    destination/deadline, active notification channel.
 * 2. Verified active receiving method exists (missing => emits NO details).
 * 3. Atomic reserve via Step 10.5 (losing reserve => emits NO details).
 * 4. Snapshots receiving method version + commercial terms into immutable
 *    payment_instructions row. No bank API required.
 */
export async function issuePaymentInstruction(
  db: D1Database,
  principal: Principal,
  input: IssuePaymentInstructionInput,
): Promise<IssuePaymentInstructionResult> {
  if (principal.kind !== "owner" && !(principal.kind === "customer" && input.screenCode === "C07" && input.reviewedCustomerCheckout === true)) {
    return { outcome: "forbidden" };
  }

  if (!input.consentAccepted) {
    return {
      outcome: "blocked",
      reason: "missing_consent",
      detail: "Explicit customer consent is required before issuing payment instructions.",
      payableDetailsEmitted: false,
    };
  }
  if (!input.eligible) {
    return {
      outcome: "blocked",
      reason: "ineligible_order",
      detail: "Order is not eligible for payment instruction issue.",
      payableDetailsEmitted: false,
    };
  }
  if (input.screenCode === "C06" && input.isFungibleSpecifiedGoods === false) {
    return {
      outcome: "blocked",
      reason: "ineligible_salam_subject",
      detail: "Specific identified supplier item is not an eligible Salam subject (S01.03).",
      payableDetailsEmitted: false,
    };
  }
  if (!Number.isSafeInteger(input.exactAmountTjsMinor) || input.exactAmountTjsMinor <= 0) {
    return {
      outcome: "blocked",
      reason: "invalid_amount",
      detail: "Immutable server TJS amount must be a positive integer.",
      payableDetailsEmitted: false,
    };
  }
  if (!isNonEmpty(input.destinationLocalityId) || Number.isNaN(Date.parse(input.deliveryDeadlineAt))) {
    return {
      outcome: "blocked",
      reason: "missing_destination_or_deadline",
      detail: "Definite agreed destination locality and delivery deadline are required.",
      payableDetailsEmitted: false,
    };
  }
  if (!input.hasActiveNotificationChannel) {
    return {
      outcome: "blocked",
      reason: "missing_active_channel",
      detail: "Active verified notification channel (Web Push or Telegram Bot) is required.",
      payableDetailsEmitted: false,
    };
  }

  // Must have an active, verified receiving method BEFORE reserving or emitting details
  let rm: ReceivingMethodRow | null;
  if (input.receivingMethodId !== undefined) {
    rm = await db
      .prepare("SELECT * FROM receiving_methods WHERE id = ? AND active = 1 AND verified = 1")
      .bind(input.receivingMethodId)
      .first<ReceivingMethodRow>();
  } else {
    rm = await db
      .prepare("SELECT * FROM receiving_methods WHERE active = 1 AND verified = 1 ORDER BY updated_at DESC, id ASC LIMIT 1")
      .first<ReceivingMethodRow>();
  }

  if (rm === null) {
    return {
      outcome: "blocked",
      reason: "no_active_verified_receiving_method",
      detail: "No active verified lawful receiving method is configured under Finance settings.",
      payableDetailsEmitted: false,
    };
  }

  if (input.screenCode === "C07") return issueCustomUnpaid(db, principal, input, rm);

  // C06 still requires its existing atomic reserve.
  const intentionKind: IntentionKind = "salam_order_instruction";
  const reserveRes = await createAtomicReserveIntention(db, principal, {
    key: `${input.key}_res`,
    expectedPoolRevision: input.expectedPoolRevision,
    intentionKind,
    referenceId: input.orderRef,
    totalExposureTjsMinor: input.totalExposureTjsMinor,
    ...(input.orderCapital !== undefined ? { orderCapital: input.orderCapital } : {}),
    expiresAt: input.expiresAt,
  });

  if (reserveRes.outcome !== "applied" && reserveRes.outcome !== "replayed") {
    return {
      outcome: "blocked",
      reason: "reserve_failed",
      detail: `Atomic reserve did not win (${reserveRes.outcome}); no payable details emitted.`,
      payableDetailsEmitted: false,
    };
  }

  const instructionId = `pin_${(await digestToken(`pin:${input.orderRef}:${rm.id}:${rm.version}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(
    JSON.stringify([
      "payment.issue_instruction",
      input.screenCode,
      input.orderRef,
      rm.id,
      rm.version,
      input.exactAmountTjsMinor,
      input.destinationLocalityId,
      input.deliveryDeadlineAt,
    ]),
  );

  const createRes = await runCreate(db, {
    table: "payment_instructions",
    id: instructionId,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "payment.issue_instruction",
      payloadHash,
    },
    values: {
      screen_code: input.screenCode,
      order_ref: input.orderRef,
      intention_id: reserveRes.intentionId,
      receiving_method_id: rm.id,
      receiving_method_version: rm.version,
      snap_bank_name: rm.bank_name,
      snap_bank_logo_ref: rm.bank_logo_ref,
      snap_recipient_name: rm.recipient_name,
      snap_account_or_card: rm.account_or_card,
      snap_qr_evidence_ref: rm.qr_evidence_ref,
      exact_amount_tjs_minor: input.exactAmountTjsMinor,
      currency: "TJS",
      destination_locality_id: input.destinationLocalityId,
      delivery_deadline_at: input.deliveryDeadlineAt,
      expires_at: input.expiresAt,
      payment_state: "awaiting_transfer",
      salam_formed: 0,
      procurement_authorized: 0,
      actor_ref: principal.ref,
    },
    audit: {
      screen: input.screenCode.toLowerCase(),
      amount_minor: input.exactAmountTjsMinor,
      rm_version: rm.version,
    },
    result: { id: instructionId },
  });

  if (createRes.outcome !== "applied" && createRes.outcome !== "replayed") {
    return { outcome: "conflict", message: createRes.outcome };
  }

  const row = await db
    .prepare("SELECT * FROM payment_instructions WHERE id = ?")
    .bind(instructionId)
    .first<PaymentInstructionRow>();
  if (row === null) return { outcome: "conflict", message: "instruction_missing_after_create" };

  return {
    outcome: "issued",
    instruction: row,
    poolRevision: reserveRes.poolRevision,
    bankApiRequired: false,
    copyDetails: {
      bankName: row.snap_bank_name,
      recipientName: row.snap_recipient_name,
      accountOrCard: row.snap_account_or_card,
      exactAmountTjsMinor: row.exact_amount_tjs_minor,
      orderRef: row.order_ref,
    },
  };
}

function customIssueBlocked(detail: string): IssuePaymentInstructionResult {
  return { outcome: "blocked", reason: "custom_terms_unavailable", detail, payableDetailsEmitted: false };
}

async function issueCustomUnpaid(
  db: D1Database, principal: Principal, input: IssuePaymentInstructionInput, rm: ReceivingMethodRow,
): Promise<IssuePaymentInstructionResult> {
  if (principal.credentialId === null) return { outcome: "forbidden" };
  const agreement = input.customAgreement;
  if (principal.kind === "customer") {
    const owned = agreement && await db.prepare(`SELECT 1 FROM custom_quote_checkout_acceptances a JOIN orders o ON o.id = a.order_id
      WHERE a.quote_id = ? AND a.customer_id = ? AND o.order_ref = ? AND o.customer_id = ?`).bind(agreement.quoteId, principal.ref, input.orderRef, principal.ref).first();
    if (!owned) return { outcome: "forbidden" };
  }
  if (!agreement || input.orderCapital || !operationKeySchema.safeParse(input.key).success ||
      !Number.isSafeInteger(input.totalExposureTjsMinor) || input.totalExposureTjsMinor <= 0 ||
      input.totalExposureTjsMinor > input.exactAmountTjsMinor ||
      !Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.now()) {
    return customIssueBlocked("C07 requires current accepted terms, verified route evidence and zero pre-funded capital.");
  }
  const pool = await computeAvailableCapacity(db);
  if (!pool.funding_ready) return customIssueBlocked("Owner finance limits must be configured.");
  const intentionId = `int_${(await digestToken(`c07:int:${input.orderRef}`)).slice(0, 24)}`;
  const instructionId = `pin_${(await digestToken(`c07:pin:${input.orderRef}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(JSON.stringify([
    "payment.issue_custom_unpaid", input.orderRef, rm.id, rm.version, input.exactAmountTjsMinor,
    input.totalExposureTjsMinor, input.expiresAt, input.destinationLocalityId, input.deliveryDeadlineAt,
    agreement.quoteId, agreement.carrierId, agreement.carrierVersion, agreement.termsEvidenceRef,
  ]));
  try {
    const res = await runUpdate(db, {
      table: "finance_capacity_pools",
      id: "owner_tjs",
      expectedRevision: input.expectedPoolRevision,
      credentialId: principal.credentialId,
      resourceType: "payment",
      pauseScopes: ["new_orders"],
      operation: { key: input.key, action: "payment.issue_instruction", actor: principal.ref, payloadHash },
      result: { id: instructionId },
      audit: { screen: "c07", amount_minor: input.exactAmountTjsMinor, rm_version: rm.version },
      rows: [{
        table: "payable_intentions",
        values: {
          id: intentionId, intention_kind: "custom_agency_instruction", reference_id: input.orderRef,
          total_exposure_tjs_minor: input.totalExposureTjsMinor, order_capital_applied_minor: 0,
          residual_owner_reserve_minor: 0, reservation_id: null, funds_certainty: "none",
          state: "active", expires_at: input.expiresAt, actor_ref: principal.ref, last_operation_key: input.key,
        },
      }, {
        table: "payment_instructions",
        values: {
          id: instructionId, screen_code: "C07", order_ref: input.orderRef, intention_id: intentionId,
          receiving_method_id: rm.id, receiving_method_version: rm.version, snap_bank_name: rm.bank_name,
          snap_bank_logo_ref: rm.bank_logo_ref, snap_recipient_name: rm.recipient_name,
          snap_account_or_card: rm.account_or_card, snap_qr_evidence_ref: rm.qr_evidence_ref,
          exact_amount_tjs_minor: input.exactAmountTjsMinor, currency: "TJS",
          destination_locality_id: input.destinationLocalityId, delivery_deadline_at: input.deliveryDeadlineAt,
          expires_at: input.expiresAt, payment_state: "awaiting_transfer", actor_ref: principal.ref,
          custom_quote_id: agreement.quoteId, custom_carrier_id: agreement.carrierId,
          custom_carrier_version: agreement.carrierVersion, custom_terms_evidence_ref: agreement.termsEvidenceRef,
          last_operation_key: input.key,
        },
      }],
    });
    if (res.outcome !== "applied" && res.outcome !== "replayed") return { outcome: "conflict", message: res.outcome };

    // A restart replays the same journal entry, never offers a second transfer
    // after the first is disputed, already received or the instruction is stale.
    const row = await readCustomPayableRow(db, input.orderRef, principal);
    if (!row) return customIssueBlocked("Existing instruction must be reconciled or is no longer payable.");
    return {
      outcome: "issued", instruction: row, poolRevision: res.revision, bankApiRequired: false,
      copyDetails: { bankName: row.snap_bank_name, recipientName: row.snap_recipient_name,
        accountOrCard: row.snap_account_or_card, exactAmountTjsMinor: row.exact_amount_tjs_minor, orderRef: row.order_ref },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if ((message.includes("custom_payment_issue_guard") || message.includes("reviewed_custom_payment_instruction_exact"))) return customIssueBlocked("Accepted quote, route or receiving method is no longer eligible.");
    if (/UNIQUE constraint failed: (payable_intentions|payment_instructions)\./.test(message)) {
      return { outcome: "conflict", message: "existing_instruction" };
    }
    throw error;
  }
}

async function readCustomPayableRow(db: D1Database, orderRef: string, principal: Principal) {
  return db.prepare(`
    SELECT i.* FROM payment_instructions i
    JOIN payable_intentions p ON p.id = i.intention_id AND p.state = 'active' AND p.funds_certainty = 'none'
    JOIN orders o ON o.order_ref = i.order_ref AND o.order_status = 'awaiting_payment'
    JOIN customers c ON c.id = o.customer_id AND c.status = 'active'
    JOIN customer_notification_guard g ON g.customer_id = c.id
    JOIN customer_notification_bindings b ON b.id = g.active_binding_id AND b.customer_id = c.id
      AND b.binding_revision = g.binding_revision AND b.status = 'active' AND b.verified_at IS NOT NULL
    JOIN quote_versions q ON q.id = i.custom_quote_id AND q.order_id = o.id
      AND q.quote_revision = o.active_quote_revision AND q.status = 'accepted'
    JOIN receiving_methods rm ON rm.id = i.receiving_method_id AND rm.version = i.receiving_method_version
      AND rm.active = 1 AND rm.verified = 1
    JOIN carrier_services s ON s.id = i.custom_carrier_id AND s.version = i.custom_carrier_version
      AND s.status = 'active' AND s.evidence_ref IS NOT NULL
    JOIN carrier_locality_coverage cv ON cv.carrier_service_id = s.id
      AND cv.locality_id = i.destination_locality_id AND cv.active = 1
    JOIN localities l ON l.id = cv.locality_id AND l.active = 1
    WHERE i.order_ref = ? AND i.payment_state = 'awaiting_transfer'
      AND EXISTS (
        SELECT 1 FROM auth_credentials a WHERE a.id = ? AND a.principal_kind = ?
          AND a.principal_ref = ? AND a.revoked_at IS NULL
          AND a.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          AND ((a.principal_kind = 'customer' AND a.principal_ref = o.customer_id)
            OR (a.principal_kind = 'owner' AND EXISTS (SELECT 1 FROM operators op
              WHERE op.id = a.principal_ref AND op.status = 'active')))
      )
      AND i.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE active = 1 AND id = 'new_orders')
      AND EXISTS (SELECT 1 FROM finance_settings_versions fm
        WHERE fm.version = (SELECT MAX(version) FROM finance_settings_versions)
          AND fm.budget_tjs_minor IS NOT NULL AND fm.protected_reserve_tjs_minor IS NOT NULL)
  `).bind(orderRef, principal.credentialId, principal.kind, principal.ref)
    .first<PaymentInstructionRow>();
}

/** Private customer read primitive. The live C07 HTTP/UI stays disabled. */
export async function readCustomerCustomPaymentInstruction(db: D1Database, principal: Principal, orderRef: string) {
  if (principal.kind !== "customer" || principal.credentialId === null) return null;
  const row = await readCustomPayableRow(db, orderRef, principal);
  return row ? {
    orderRef: row.order_ref, bankName: row.snap_bank_name,
    recipientName: row.snap_recipient_name, accountOrCard: row.snap_account_or_card,
    exactAmountTjsMinor: row.exact_amount_tjs_minor, currency: row.currency, expiresAt: row.expires_at,
  } : null;
}

/**
 * Records a private customer receipt submission ("I have paid") pending owner
 * verification.
 *
 * Invariants (S08.01a, S01.03):
 * - Uploading the same receipt twice (e.g., after timeout) deduplicates to ONE
 *   pending submission.
 * - NEVER marks the order paid, NEVER asserts formed Salam, and NEVER
 *   authorizes supplier procurement.
 * - Marks the linked payable_intention funds_certainty = 'uncertain' so expiry
 *   cannot release the capacity reservation while owner verifies actual bank credit.
 */
export async function submitCustomerReceipt(
  db: D1Database,
  principal: Principal,
  input: SubmitCustomerReceiptInput,
): Promise<SubmitCustomerReceiptResult> {
  if (!isNonEmpty(input.evidenceRef) || input.receiptFingerprint.trim().length < 8 || !isNonEmpty(input.submittedBy)) {
    return { outcome: "invalid", reason: "invalid_receipt_submission" };
  }

  const inst = await db
    .prepare("SELECT * FROM payment_instructions WHERE id = ?")
    .bind(input.instructionId)
    .first<PaymentInstructionRow>();
  if (inst === null) return { outcome: "not_found" };

  const custom = inst.screen_code === "C07";
  if (custom) {
    const order = await db.prepare("SELECT customer_id FROM orders WHERE order_ref = ?")
      .bind(inst.order_ref).first<{ customer_id: string }>();
    if (principal.kind !== "customer" || principal.ref !== order?.customer_id || input.submittedBy !== principal.ref) {
      return { outcome: "not_found" };
    }
  }
  const ev = await db
    .prepare("SELECT 1 AS ok FROM evidence_objects WHERE id = ? AND custom_reference_intent_key IS NULL" +
      (custom ? " AND owner_kind = 'customer' AND owner_ref = ? AND kind = 'payment_receipt'" : ""))
    .bind(input.evidenceRef.trim(), ...(custom ? [principal.ref] : []))
    .first<{ ok: number }>();
  if (ev === null) return { outcome: "evidence_missing" };

  // Deduplicate identical receipt uploaded twice after timeout
  const existing = await db
    .prepare("SELECT id, evidence_ref FROM payment_instruction_receipts WHERE instruction_id = ? AND receipt_fingerprint = ?")
    .bind(inst.id, input.receiptFingerprint.trim())
    .first<{ id: string; evidence_ref: string }>();
  if (existing !== null) {
    if (custom && existing.evidence_ref !== input.evidenceRef.trim()) {
      return { outcome: "conflict", message: "receipt_fingerprint_already_bound" };
    }
    return {
      outcome: "deduplicated",
      submissionId: existing.id,
      instructionId: inst.id,
      status: "pending_owner_verification",
      paid: false,
      salamFormed: false,
      procurementAuthorized: false,
    };
  }

  const subId = `prs_${(await digestToken(`prs:${inst.id}:${input.receiptFingerprint.trim()}`)).slice(0, 22)}`;
  const payloadHash = await digestToken(
    JSON.stringify(["payment.submit_receipt", inst.id, input.evidenceRef.trim(), input.receiptFingerprint.trim()]),
  );

  if (custom && inst.payment_state === "verified_paid") return { outcome: "conflict", message: "already_verified" };

  const res = await runUpdate(db, {
    table: "payment_instructions",
    id: inst.id,
    expectedRevision: inst.revision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    set: {
      payment_state: custom && inst.payment_state === "expired_unpaid" ? "expired_unpaid" : "receipt_submitted_pending_owner",
      // Explicitly keep salam_formed=0 and procurement_authorized=0 until actual bank credit verification
      salam_formed: 0,
      procurement_authorized: 0,
    },
    ...(custom ? { updates: [{
      table: "payable_intentions",
      set: { funds_certainty: "uncertain" },
      where: [
        { column: "id", op: "=" as const, value: inst.intention_id },
        { column: "funds_certainty", op: "=" as const, value: "none" },
      ],
    }] } : {}),
    rows: [
      {
        table: "payment_instruction_receipts",
        values: {
          id: subId,
          instruction_id: inst.id,
          evidence_ref: input.evidenceRef.trim(),
          receipt_fingerprint: input.receiptFingerprint.trim(),
          submitted_by: input.submittedBy.trim(),
          status: "pending_owner_verification",
          revision: 1,
          last_operation_key: input.key,
        },
      },
    ],
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "payment.submit_receipt",
      payloadHash,
    },
    audit: { status: "pending_owner_verification" },
    result: { submissionId: subId },
  });

  if (res.outcome !== "applied" && res.outcome !== "replayed") {
    return { outcome: "conflict", message: res.outcome };
  }

  // Mark linked intention funds_certainty = 'uncertain' so expiry protects the transfer
  if (!custom) {
    const intent = await db
      .prepare("SELECT revision, funds_certainty, state FROM payable_intentions WHERE id = ?")
      .bind(inst.intention_id)
      .first<{ revision: number; funds_certainty: string; state: string }>();
    if (intent !== null && intent.state === "active" && intent.funds_certainty === "none") {
      await markIntentionFundsState(db, principal, {
        key: `${input.key}_unc`, intentionId: inst.intention_id,
        expectedRevision: intent.revision, fundsCertainty: "uncertain",
      });
    }
  }

  return {
    outcome: res.outcome === "replayed" ? "deduplicated" : "recorded",
    submissionId: subId,
    instructionId: inst.id,
    status: "pending_owner_verification",
    paid: false,
    salamFormed: false,
    procurementAuthorized: false,
  };
}

export async function getPaymentInstruction(
  db: D1Database,
  instructionId: string,
): Promise<PaymentInstructionRow | null> {
  return db.prepare("SELECT * FROM payment_instructions WHERE id = ?").bind(instructionId).first<PaymentInstructionRow>();
}
