// Step 7.17. Joint PLAN 2.7 ID-01–07 closeout record contract & validator.
// Neither HSK-AI-SHOP nor HSK-AI-Bot may close PLAN 2.7 alone: both commit SHAs,
// both CI outcomes, identical fixture version + SHA-256, minimal destinations,
// P7 OFF, unproven shortcuts disabled, and outage/recovery/rollback/fallback
// evidence are mandatory.
import { SHARED_AUTH_CONTRACT_VERSION, SHARED_AUTH_FIXTURE_VERSION } from "./contract";

export const ID_ACCEPTANCE_IDS = [
  "ID-01",
  "ID-02",
  "ID-03",
  "ID-04",
  "ID-05",
  "ID-06",
  "ID-07",
] as const;

export type IdAcceptanceKey = (typeof ID_ACCEPTANCE_IDS)[number];

export interface JointCloseoutRepoEvidence {
  repo: "HSK-AI-SHOP" | "HSK-AI-Bot";
  branch: string;
  sha: string;
  ciStatus: "passed" | "failed" | "pending";
  fixtureSha256: string;
}

export interface JointAcceptanceEntry {
  id: IdAcceptanceKey;
  status: "passed" | "failed" | "pending";
  minimalDestinations: readonly string[];
  noDuplicateOrders: boolean;
  noDuplicateEnrollment: boolean;
  noAutomaticPurchase: boolean;
}

export interface JointAuthCloseoutRecord {
  planSection: "2.7";
  contractVersion: string;
  fixtureSetVersion: string;
  shopRepo: JointCloseoutRepoEvidence | null;
  parentRepo: JointCloseoutRepoEvidence | null;
  p7CommercialBridgeEnabled: boolean;
  unprovenShortcutsDisabled: boolean;
  issuerOutageTested: boolean;
  recoveryTested: boolean;
  rollbackTested: boolean;
  hostFallbackTested: boolean;
  p6RetestRequired: boolean;
  acceptance: readonly JointAcceptanceEntry[];
}

export interface JointCloseoutValidationResult {
  valid: boolean;
  errors: string[];
}

const HEX_SHA_RE = /^[0-9a-f]{7,40}$/i;
const SHA256_RE = /^[0-9a-f]{64}$/i;

export function validateJointCloseoutRecord(
  record: JointAuthCloseoutRecord,
): JointCloseoutValidationResult {
  const errors: string[] = [];

  if (record.planSection !== "2.7") {
    errors.push("invalid_plan_section");
  }
  if (record.contractVersion !== SHARED_AUTH_CONTRACT_VERSION) {
    errors.push("contract_version_mismatch");
  }
  if (record.fixtureSetVersion !== SHARED_AUTH_FIXTURE_VERSION) {
    errors.push("fixture_version_mismatch");
  }

  if (!record.shopRepo || !HEX_SHA_RE.test(record.shopRepo.sha)) {
    errors.push("missing_or_invalid_shop_sha");
  }
  if (!record.parentRepo || !HEX_SHA_RE.test(record.parentRepo.sha)) {
    errors.push("missing_or_invalid_parent_sha");
  }
  if (
    record.shopRepo &&
    record.parentRepo &&
    record.shopRepo.sha.toLowerCase() === record.parentRepo.sha.toLowerCase()
  ) {
    errors.push("distinct_repo_shas_required");
  }
  if (record.shopRepo?.ciStatus !== "passed") {
    errors.push("shop_ci_not_passed");
  }
  if (record.parentRepo?.ciStatus !== "passed") {
    errors.push("parent_ci_not_passed");
  }
  if (
    !record.shopRepo ||
    !record.parentRepo ||
    !SHA256_RE.test(record.shopRepo.fixtureSha256) ||
    !SHA256_RE.test(record.parentRepo.fixtureSha256) ||
    record.shopRepo.fixtureSha256.toLowerCase() !== record.parentRepo.fixtureSha256.toLowerCase()
  ) {
    errors.push("fixture_sha256_mismatch");
  }

  if (record.p7CommercialBridgeEnabled) {
    errors.push("p7_must_be_off");
  }
  if (!record.unprovenShortcutsDisabled) {
    errors.push("unproven_shortcuts_must_be_disabled");
  }
  if (!record.issuerOutageTested) errors.push("issuer_outage_not_tested");
  if (!record.recoveryTested) errors.push("recovery_not_tested");
  if (!record.rollbackTested) errors.push("rollback_not_tested");
  if (!record.hostFallbackTested) errors.push("host_fallback_not_tested");
  if (!record.p6RetestRequired) errors.push("p6_retest_flag_required");

  const byId = new Map<IdAcceptanceKey, JointAcceptanceEntry>();
  for (const entry of record.acceptance) {
    if (byId.has(entry.id)) {
      errors.push(`duplicate_acceptance:${entry.id}`);
    }
    byId.set(entry.id, entry);
  }

  for (const id of ID_ACCEPTANCE_IDS) {
    const entry = byId.get(id);
    if (!entry) {
      errors.push(`missing_acceptance:${id}`);
      continue;
    }
    if (entry.status !== "passed") {
      errors.push(`acceptance_not_passed:${id}`);
    }
    if (entry.minimalDestinations.length === 0) {
      errors.push(`missing_minimal_destinations:${id}`);
    }
    if (!entry.noDuplicateOrders) {
      errors.push(`duplicate_orders_guard_missing:${id}`);
    }
    if (!entry.noDuplicateEnrollment) {
      errors.push(`duplicate_enrollment_guard_missing:${id}`);
    }
    if (!entry.noAutomaticPurchase) {
      errors.push(`automatic_purchase_guard_missing:${id}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
