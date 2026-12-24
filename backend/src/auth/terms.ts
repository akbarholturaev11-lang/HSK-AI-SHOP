// Step 7.8. Server-side legal document acknowledgements bound to the verified
// Shop customer owner (PLAN §3A, ID-02, S03.02h, S15.03a).
// - Both Terms and Privacy controls start unchecked and must match exact
//   current versions.
// - Never bundles purchase, marketing, contacts, or notification permissions.
// - Missing or stale versions block new private actions while preserving
//   existing service/orders/Inbox access.
import { LEGAL_DOCUMENT_VERSION } from "@hsk-ai-shop/shared";
import { resolveCredential } from "./credentials";

export interface CurrentLegalDocs {
  termsVersion: string;
  privacyVersion: string;
}

export const CURRENT_LEGAL_DOCS: CurrentLegalDocs = {
  termsVersion: LEGAL_DOCUMENT_VERSION,
  privacyVersion: LEGAL_DOCUMENT_VERSION,
};

export type AcknowledgementBlockReason =
  | "account_deleted"
  | "acknowledgements_required"
  | "stale_document_version";

export interface AcknowledgementStatus {
  allowed: boolean;
  reason: AcknowledgementBlockReason | null;
  missingTerms: boolean;
  missingPrivacy: boolean;
  currentDocs: CurrentLegalDocs;
}

interface CustomerDocRow {
  id: string;
  status: "active" | "restricted" | "deleted";
  terms_version: string | null;
  privacy_version: string | null;
  acknowledged_at: string | null;
}

/**
 * Checks whether a customer has accepted the exact current Terms and Privacy
 * versions. Blocks new private actions if either is missing or stale.
 */
export async function checkCustomerAcknowledgements(
  db: D1Database,
  customerId: string,
  currentDocs: CurrentLegalDocs = CURRENT_LEGAL_DOCS,
): Promise<AcknowledgementStatus> {
  const row = await db
    .prepare(
      "SELECT id, status, terms_version, privacy_version, acknowledged_at FROM customers WHERE id = ?",
    )
    .bind(customerId)
    .first<CustomerDocRow>();

  if (row === null || row.status === "deleted") {
    return {
      allowed: false,
      reason: "account_deleted",
      missingTerms: true,
      missingPrivacy: true,
      currentDocs,
    };
  }

  const termsCurrent =
    row.acknowledged_at !== null && row.terms_version === currentDocs.termsVersion;
  const privacyCurrent =
    row.acknowledged_at !== null && row.privacy_version === currentDocs.privacyVersion;

  if (termsCurrent && privacyCurrent) {
    return {
      allowed: true,
      reason: null,
      missingTerms: false,
      missingPrivacy: false,
      currentDocs,
    };
  }

  const hadPrevious = row.acknowledged_at !== null;
  return {
    allowed: false,
    reason: hadPrevious ? "stale_document_version" : "acknowledgements_required",
    missingTerms: !termsCurrent,
    missingPrivacy: !privacyCurrent,
    currentDocs,
  };
}

export interface RecordAcknowledgementsInput {
  sessionToken: string;
  termsAccepted: boolean;
  privacyAccepted: boolean;
  termsVersion: string;
  privacyVersion: string;
}

export type RecordAcknowledgementsResult =
  | {
      accepted: true;
      customerId: string;
      termsVersion: string;
      privacyVersion: string;
      acknowledgedAt: string;
      errorCode: null;
    }
  | {
      accepted: false;
      customerId: string | null;
      errorCode:
        | "unauthorized"
        | "account_deleted"
        | "acknowledgements_required"
        | "stale_document_version";
    };

/**
 * Binds explicit acceptance of both current document versions to the verified
 * customer owner. Rejects unchecked controls, stale versions, deleted accounts,
 * or non-customer credentials.
 */
export async function recordCustomerAcknowledgements(
  db: D1Database,
  input: RecordAcknowledgementsInput,
  currentDocs: CurrentLegalDocs = CURRENT_LEGAL_DOCS,
  now: Date = new Date(),
): Promise<RecordAcknowledgementsResult> {
  const principal = await resolveCredential(db, input.sessionToken, now);
  if (principal === null || principal.kind !== "customer") {
    return { accepted: false, customerId: null, errorCode: "unauthorized" };
  }

  const customer = await db
    .prepare("SELECT id, status FROM customers WHERE id = ?")
    .bind(principal.ref)
    .first<{ id: string; status: "active" | "restricted" | "deleted" }>();

  if (customer === null || customer.status === "deleted") {
    return { accepted: false, customerId: null, errorCode: "account_deleted" };
  }

  if (!input.termsAccepted || !input.privacyAccepted) {
    return {
      accepted: false,
      customerId: customer.id,
      errorCode: "acknowledgements_required",
    };
  }

  if (
    input.termsVersion !== currentDocs.termsVersion ||
    input.privacyVersion !== currentDocs.privacyVersion
  ) {
    return {
      accepted: false,
      customerId: customer.id,
      errorCode: "stale_document_version",
    };
  }

  const nowIso = now.toISOString();
  await db
    .prepare(
      `UPDATE customers
       SET terms_version = ?, privacy_version = ?, acknowledged_at = ?, updated_at = ?
       WHERE id = ? AND status <> 'deleted'`,
    )
    .bind(currentDocs.termsVersion, currentDocs.privacyVersion, nowIso, nowIso, customer.id)
    .run();

  return {
    accepted: true,
    customerId: customer.id,
    termsVersion: currentDocs.termsVersion,
    privacyVersion: currentDocs.privacyVersion,
    acknowledgedAt: nowIso,
    errorCode: null,
  };
}
