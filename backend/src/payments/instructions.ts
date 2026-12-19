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

import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import {
  createAtomicReserveIntention,
  markIntentionFundsState,
  type IntentionKind,
  type OrderCapitalInput,
} from "../finance/reserve";
import { runCreate, runUpdate, storedResult } from "../operations";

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
  | { outcome: "key_reused" };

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
  | "reserve_failed";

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

  const res = await runCreate(db, {
    table: "receiving_methods",
    id,
    resourceType: "payment",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "receiving.create",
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
  });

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
  if (principal.kind !== "owner") return { outcome: "forbidden" };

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

  // Atomic conditional reserve + intention via Step 10.5 — losing reserve emits NO payable details
  const intentionKind: IntentionKind =
    input.screenCode === "C06" ? "salam_order_instruction" : "custom_agency_instruction";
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

  const ev = await db
    .prepare("SELECT 1 AS ok FROM evidence_objects WHERE id = ?")
    .bind(input.evidenceRef.trim())
    .first<{ ok: number }>();
  if (ev === null) return { outcome: "evidence_missing" };

  // Deduplicate identical receipt uploaded twice after timeout
  const existing = await db
    .prepare("SELECT id FROM payment_instruction_receipts WHERE instruction_id = ? AND receipt_fingerprint = ?")
    .bind(inst.id, input.receiptFingerprint.trim())
    .first<{ id: string }>();
  if (existing !== null) {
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

  const res = await runUpdate(db, {
    table: "payment_instructions",
    id: inst.id,
    expectedRevision: inst.revision,
    resourceType: "payment",
    credentialId: principal.credentialId,
    set: {
      payment_state: "receipt_submitted_pending_owner",
      // Explicitly keep salam_formed=0 and procurement_authorized=0 until actual bank credit verification
      salam_formed: 0,
      procurement_authorized: 0,
    },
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
  const intent = await db
    .prepare("SELECT revision, funds_certainty, state FROM payable_intentions WHERE id = ?")
    .bind(inst.intention_id)
    .first<{ revision: number; funds_certainty: string; state: string }>();
  if (intent !== null && intent.state === "active" && intent.funds_certainty === "none") {
    await markIntentionFundsState(db, principal, {
      key: `${input.key}_unc`,
      intentionId: inst.intention_id,
      expectedRevision: intent.revision,
      fundsCertainty: "uncertain",
    });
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
