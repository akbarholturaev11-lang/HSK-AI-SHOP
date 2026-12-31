// Task 18.4 (S10.02a, S10.03a): Opaque per-unit PRO QR claim lifecycle.
// - Scanning/inspecting NEVER consumes or reserves a code.
// - Two concurrent devices claiming the same code yield at most ONE reservation/grant.
// - External parent authority call runs OUTSIDE the D1 transaction; timeouts
//   or unclear responses stay UNKNOWN_PENDING_RECONCILE (never blindly replayed).
// - Active PRO/trial incompatible with the campaign's offer releases the
//   reservation cleanly without consuming the code or reducing existing entitlement.
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { randomHex } from "../lib/ids";
import { auditRewardEvent, type RewardCampaignRow } from "./campaigns";

export type ParentAccountTier = "new" | "free" | "trial" | "pro";

export type ParentProApplyOutcome =
  | { readonly status: "granted"; readonly parentGrantRef: string; readonly accountTier: ParentAccountTier }
  | { readonly status: "incompatible_tier"; readonly accountTier: ParentAccountTier; readonly reason: string }
  | { readonly status: "unknown"; readonly reason: string };

export interface ParentProAuthority {
  applyProBenefit(input: {
    customerId: string;
    campaignId: string;
    codeId: string;
    benefitType: "pro_days" | "pro_discount_pct";
    benefitValue: number;
    eligibilityRule: "new_or_free" | "all_verified_accounts" | "milestone_verified";
    idempotencyKey: string;
  }): Promise<ParentProApplyOutcome>;
}

export interface PerUnitCodeRow {
  id: string;
  campaign_id: string;
  code_digest: string;
  code_hint: string;
  product_id: string | null;
  stock_lot_id: string | null;
  state: "ISSUED" | "RESERVED" | "CLAIMED" | "UNKNOWN_PENDING_RECONCILE" | "EXPIRED" | "REVOKED";
  claimed_by_customer_id: string | null;
  parent_account_tier: ParentAccountTier | null;
  parent_grant_ref: string | null;
  claim_idempotency_key: string | null;
  reserved_at: string | null;
  claimed_at: string | null;
  expires_at: string;
  revision: number;
}

export interface MintPerUnitCodesInput {
  campaignId: string;
  count: number;
  productId?: string | null;
  stockLotId?: string | null;
  expiresAt?: string;
}

export type MintPerUnitCodesResult =
  | { outcome: "minted"; codes: Array<{ id: string; rawCode: string; codeHint: string; expiresAt: string }> }
  | { outcome: "forbidden" | "not_found" | "invalid" | "state_conflict" };

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export async function mintPerUnitClaimCodes(
  db: D1Database,
  principal: Principal,
  input: MintPerUnitCodesInput,
): Promise<MintPerUnitCodesResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > 100) {
    return { outcome: "invalid" };
  }
  const campaign = await db
    .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
    .bind(input.campaignId)
    .first<RewardCampaignRow>();
  if (!campaign) return { outcome: "not_found" };
  if (campaign.campaign_kind !== "per_unit_pro_qr" || campaign.state === "ENDED") {
    return { outcome: "state_conflict" };
  }
  const expiresAt = input.expiresAt ? new Date(input.expiresAt).toISOString() : campaign.valid_until;
  if (Number.isNaN(Date.parse(expiresAt)) || expiresAt > campaign.valid_until) {
    return { outcome: "invalid" };
  }

  const minted: Array<{ id: string; rawCode: string; codeHint: string; expiresAt: string }> = [];
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < input.count; i++) {
    const rawCode = `HSKP-${randomHex(10).toUpperCase()}`;
    const digest = await digestToken(`unit-claim:${rawCode}`);
    const id = `pqc_${randomHex(11)}`;
    const hint = rawCode.slice(-4);
    minted.push({ id, rawCode, codeHint: hint, expiresAt });
    statements.push(
      db
        .prepare(
          `INSERT INTO per_unit_claim_codes
             (id, campaign_id, code_digest, code_hint, product_id, stock_lot_id, state, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, 'ISSUED', ?)`,
        )
        .bind(id, campaign.id, digest, hint, input.productId ?? null, input.stockLotId ?? null, expiresAt),
    );
  }
  await db.batch(statements);
  await auditRewardEvent(db, principal.ref, "rewards.unit_mint", campaign.id, { count: minted.length });
  return { outcome: "minted", codes: minted };
}

export interface InspectPerUnitCodeResult {
  readonly status:
    | "available"
    | "claimed"
    | "pending_reconcile"
    | "expired"
    | "revoked"
    | "campaign_paused"
    | "not_found";
  readonly consumedByScan: false;
  readonly benefit?: {
    readonly titleTj: string;
    readonly titleRu: string;
    readonly summaryTj: string;
    readonly summaryRu: string;
    readonly benefitType: "pro_days" | "pro_discount_pct" | "laklak_coupon";
    readonly benefitValue: number;
    readonly expiresAt: string;
  };
}

/** Read-only QR scan preview: NEVER consumes or mutates code state (S10.02a). */
export async function inspectPerUnitClaimCode(
  db: D1Database,
  rawCode: string,
  now = new Date(),
): Promise<InspectPerUnitCodeResult> {
  const normalized = normalizeCode(rawCode);
  if (normalized.length < 8 || normalized.length > 64) {
    return { status: "not_found", consumedByScan: false };
  }
  const digest = await digestToken(`unit-claim:${normalized}`);
  const row = await db
    .prepare(
      `SELECT u.state, u.expires_at, c.state AS campaign_state, c.valid_from, c.valid_until,
              c.title_tj, c.title_ru, c.benefit_summary_tj, c.benefit_summary_ru,
              c.benefit_type, c.benefit_value
       FROM per_unit_claim_codes u
       JOIN reward_campaigns c ON c.id = u.campaign_id
       WHERE u.code_digest = ?
       LIMIT 1`,
    )
    .bind(digest)
    .first<{
      state: PerUnitCodeRow["state"];
      expires_at: string;
      campaign_state: RewardCampaignRow["state"];
      valid_from: string;
      valid_until: string;
      title_tj: string;
      title_ru: string;
      benefit_summary_tj: string;
      benefit_summary_ru: string;
      benefit_type: RewardCampaignRow["benefit_type"];
      benefit_value: number;
    }>();

  if (!row) return { status: "not_found", consumedByScan: false };
  const benefit = {
    titleTj: row.title_tj,
    titleRu: row.title_ru,
    summaryTj: row.benefit_summary_tj,
    summaryRu: row.benefit_summary_ru,
    benefitType: row.benefit_type,
    benefitValue: row.benefit_value,
    expiresAt: row.expires_at,
  };
  const nowIso = now.toISOString();
  if (row.state === "CLAIMED") return { status: "claimed", consumedByScan: false, benefit };
  if (row.state === "UNKNOWN_PENDING_RECONCILE" || row.state === "RESERVED") {
    return { status: "pending_reconcile", consumedByScan: false, benefit };
  }
  if (row.state === "REVOKED") return { status: "revoked", consumedByScan: false, benefit };
  if (row.state === "EXPIRED" || nowIso > row.expires_at || nowIso > row.valid_until) {
    return { status: "expired", consumedByScan: false, benefit };
  }
  if (row.campaign_state !== "ACTIVE" || nowIso < row.valid_from) {
    return { status: "campaign_paused", consumedByScan: false, benefit };
  }
  return { status: "available", consumedByScan: false, benefit };
}

export type ClaimPerUnitProResult =
  | {
      readonly outcome: "claimed" | "replayed";
      readonly codeId: string;
      readonly parentGrantRef: string;
      readonly accountTier: ParentAccountTier;
    }
  | {
      readonly outcome: "pending_reconcile";
      readonly codeId: string;
      readonly reason: string;
    }
  | {
      readonly outcome: "incompatible_tier";
      readonly codeId: string;
      readonly accountTier: ParentAccountTier;
      readonly codeConsumed: false;
      readonly entitlementReduced: false;
      readonly reason: string;
    }
  | {
      readonly outcome:
        | "not_found"
        | "already_claimed"
        | "expired"
        | "revoked"
        | "campaign_paused"
        | "budget_or_capacity_exhausted"
        | "parent_unavailable";
    };

export async function claimPerUnitProCode(
  db: D1Database,
  input: {
    customerId: string;
    rawCode: string;
    idempotencyKey: string;
    parentAuthority: ParentProAuthority | null;
    now?: Date;
  },
): Promise<ClaimPerUnitProResult> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const normalized = normalizeCode(input.rawCode);
  if (normalized.length < 8 || normalized.length > 64) return { outcome: "not_found" };

  // Replay check by idempotency key for same customer.
  const replayed = await db
    .prepare(
      `SELECT id, state, claimed_by_customer_id, parent_grant_ref, parent_account_tier
       FROM per_unit_claim_codes WHERE claim_idempotency_key = ? LIMIT 1`,
    )
    .bind(input.idempotencyKey)
    .first<Pick<PerUnitCodeRow, "id" | "state" | "claimed_by_customer_id" | "parent_grant_ref" | "parent_account_tier">>();
  if (replayed && replayed.claimed_by_customer_id === input.customerId) {
    if (replayed.state === "CLAIMED" && replayed.parent_grant_ref && replayed.parent_account_tier) {
      return {
        outcome: "replayed",
        codeId: replayed.id,
        parentGrantRef: replayed.parent_grant_ref,
        accountTier: replayed.parent_account_tier,
      };
    }
    if (replayed.state === "UNKNOWN_PENDING_RECONCILE" || replayed.state === "RESERVED") {
      return { outcome: "pending_reconcile", codeId: replayed.id, reason: "reconciliation_in_progress" };
    }
  }

  const digest = await digestToken(`unit-claim:${normalized}`);
  const code = await db
    .prepare("SELECT * FROM per_unit_claim_codes WHERE code_digest = ? LIMIT 1")
    .bind(digest)
    .first<PerUnitCodeRow>();
  if (!code) return { outcome: "not_found" };

  if (code.state === "CLAIMED") return { outcome: "already_claimed" };
  if (code.state === "REVOKED") return { outcome: "revoked" };
  if (code.state === "UNKNOWN_PENDING_RECONCILE" || code.state === "RESERVED") {
    return { outcome: "pending_reconcile", codeId: code.id, reason: "claim_pending_reconciliation" };
  }
  if (code.state === "EXPIRED" || nowIso > code.expires_at) return { outcome: "expired" };

  const campaign = await db
    .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
    .bind(code.campaign_id)
    .first<RewardCampaignRow>();
  if (!campaign || campaign.campaign_kind !== "per_unit_pro_qr") return { outcome: "not_found" };
  if (nowIso > campaign.valid_until) return { outcome: "expired" };
  if (campaign.state !== "ACTIVE" || nowIso < campaign.valid_from) return { outcome: "campaign_paused" };
  if (input.parentAuthority === null) return { outcome: "parent_unavailable" };

  // Atomic conditional reservation of BOTH code AND campaign capacity/budget in one D1 batch.
  const [reserveCode, reserveCamp] = await db.batch([
    db
      .prepare(
        `UPDATE per_unit_claim_codes
         SET state = 'RESERVED',
             claimed_by_customer_id = ?,
             claim_idempotency_key = ?,
             reserved_at = ?,
             updated_at = ?,
             revision = revision + 1
         WHERE id = ? AND state = 'ISSUED' AND revision = ?
           AND EXISTS (
             SELECT 1 FROM reward_campaigns c
             WHERE c.id = ? AND c.state = 'ACTIVE'
               AND c.reserved_count + c.granted_count < c.max_grants
               AND c.spent_tjs_minor + ((c.reserved_count + 1) * c.unit_cost_tjs_minor) <= c.budget_tjs_minor
           )`,
      )
      .bind(input.customerId, input.idempotencyKey, nowIso, nowIso, code.id, code.revision, campaign.id),
    db
      .prepare(
        `UPDATE reward_campaigns
         SET reserved_count = reserved_count + 1,
             updated_at = ?,
             revision = revision + 1
         WHERE id = ?
           AND EXISTS (
             SELECT 1 FROM per_unit_claim_codes u
             WHERE u.id = ? AND u.state = 'RESERVED' AND u.claim_idempotency_key = ?
           )`,
      )
      .bind(nowIso, campaign.id, code.id, input.idempotencyKey),
  ]);

  if ((reserveCode?.meta.changes ?? 0) === 0 || (reserveCamp?.meta.changes ?? 0) === 0) {
    // Re-check why atomic reservation lost the race.
    const latest = await db
      .prepare("SELECT state FROM per_unit_claim_codes WHERE id = ?")
      .bind(code.id)
      .first<{ state: PerUnitCodeRow["state"] }>();
    if (latest?.state === "CLAIMED") return { outcome: "already_claimed" };
    if (latest?.state === "RESERVED" || latest?.state === "UNKNOWN_PENDING_RECONCILE") {
      return { outcome: "pending_reconcile", codeId: code.id, reason: "concurrent_claim_in_flight" };
    }
    return { outcome: "budget_or_capacity_exhausted" };
  }

  // Call parent authority OUTSIDE database transaction.
  let parentOutcome: ParentProApplyOutcome;
  try {
    parentOutcome = await input.parentAuthority.applyProBenefit({
      customerId: input.customerId,
      campaignId: campaign.id,
      codeId: code.id,
      benefitType: campaign.benefit_type as "pro_days" | "pro_discount_pct",
      benefitValue: campaign.benefit_value,
      eligibilityRule: campaign.eligibility_rule,
      idempotencyKey: input.idempotencyKey,
    });
  } catch {
    parentOutcome = { status: "unknown", reason: "parent_timeout_or_network_error" };
  }

  const settleAt = new Date().toISOString();
  if (parentOutcome.status === "granted") {
    await db.batch([
      db
        .prepare(
          `UPDATE per_unit_claim_codes
           SET state = 'CLAIMED',
               parent_account_tier = ?,
               parent_grant_ref = ?,
               claimed_at = ?,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ? AND state = 'RESERVED' AND claim_idempotency_key = ?`,
        )
        .bind(parentOutcome.accountTier, parentOutcome.parentGrantRef, settleAt, settleAt, code.id, input.idempotencyKey),
      db
        .prepare(
          `UPDATE reward_campaigns
           SET reserved_count = CASE WHEN reserved_count > 0 THEN reserved_count - 1 ELSE 0 END,
               granted_count = granted_count + 1,
               spent_tjs_minor = spent_tjs_minor + unit_cost_tjs_minor,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ?`,
        )
        .bind(settleAt, campaign.id),
    ]);
    await auditRewardEvent(db, `customer:${input.customerId}`, "rewards.unit_claim", code.id, { outcome: "claimed" });
    return {
      outcome: "claimed",
      codeId: code.id,
      parentGrantRef: parentOutcome.parentGrantRef,
      accountTier: parentOutcome.accountTier,
    };
  }

  if (parentOutcome.status === "incompatible_tier") {
    // S10.03a: release reservation without consuming code or reducing existing PRO/trial.
    await db.batch([
      db
        .prepare(
          `UPDATE per_unit_claim_codes
           SET state = 'ISSUED',
               claimed_by_customer_id = NULL,
               claim_idempotency_key = NULL,
               reserved_at = NULL,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ? AND state = 'RESERVED' AND claim_idempotency_key = ?`,
        )
        .bind(settleAt, code.id, input.idempotencyKey),
      db
        .prepare(
          `UPDATE reward_campaigns
           SET reserved_count = CASE WHEN reserved_count > 0 THEN reserved_count - 1 ELSE 0 END,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ?`,
        )
        .bind(settleAt, campaign.id),
    ]);
    await auditRewardEvent(db, `customer:${input.customerId}`, "rewards.unit_claim", code.id, {
      outcome: "incompatible_tier",
    });
    return {
      outcome: "incompatible_tier",
      codeId: code.id,
      accountTier: parentOutcome.accountTier,
      codeConsumed: false,
      entitlementReduced: false,
      reason: parentOutcome.reason,
    };
  }

  // S10.02a: Unknown parent outcome holds reservation as UNKNOWN_PENDING_RECONCILE.
  await db
    .prepare(
      `UPDATE per_unit_claim_codes
       SET state = 'UNKNOWN_PENDING_RECONCILE',
           updated_at = ?,
           revision = revision + 1
       WHERE id = ? AND state = 'RESERVED' AND claim_idempotency_key = ?`,
    )
    .bind(settleAt, code.id, input.idempotencyKey)
    .run();
  await auditRewardEvent(db, `customer:${input.customerId}`, "rewards.unit_claim", code.id, {
    outcome: "unknown_pending_reconcile",
  });
  return { outcome: "pending_reconcile", codeId: code.id, reason: parentOutcome.reason };
}

export async function reconcileUnknownUnitClaim(
  db: D1Database,
  principal: Principal,
  input: {
    codeId: string;
    resolution: "confirm_granted" | "release_not_granted";
    parentGrantRef?: string;
    accountTier?: ParentAccountTier;
  },
): Promise<{ outcome: "reconciled"; state: "CLAIMED" | "ISSUED" } | { outcome: "forbidden" | "not_found" | "invalid" | "state_conflict" }> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const code = await db
    .prepare("SELECT * FROM per_unit_claim_codes WHERE id = ?")
    .bind(input.codeId)
    .first<PerUnitCodeRow>();
  if (!code) return { outcome: "not_found" };
  if (code.state !== "UNKNOWN_PENDING_RECONCILE") return { outcome: "state_conflict" };

  const nowIso = new Date().toISOString();
  if (input.resolution === "confirm_granted") {
    const grantRef = input.parentGrantRef?.trim();
    if (!grantRef || grantRef.length < 3 || !code.claimed_by_customer_id) return { outcome: "invalid" };
    await db.batch([
      db
        .prepare(
          `UPDATE per_unit_claim_codes
           SET state = 'CLAIMED',
               parent_grant_ref = ?,
               parent_account_tier = ?,
               claimed_at = ?,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ? AND state = 'UNKNOWN_PENDING_RECONCILE'`,
        )
        .bind(grantRef, input.accountTier ?? "free", nowIso, nowIso, code.id),
      db
        .prepare(
          `UPDATE reward_campaigns
           SET reserved_count = CASE WHEN reserved_count > 0 THEN reserved_count - 1 ELSE 0 END,
               granted_count = granted_count + 1,
               spent_tjs_minor = spent_tjs_minor + unit_cost_tjs_minor,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ?`,
        )
        .bind(nowIso, code.campaign_id),
    ]);
    await auditRewardEvent(db, principal.ref, "rewards.unit_reconcile", code.id, { outcome: "confirmed" });
    return { outcome: "reconciled", state: "CLAIMED" };
  }

  await db.batch([
    db
      .prepare(
        `UPDATE per_unit_claim_codes
         SET state = 'ISSUED',
             claimed_by_customer_id = NULL,
             claim_idempotency_key = NULL,
             reserved_at = NULL,
             updated_at = ?,
             revision = revision + 1
         WHERE id = ? AND state = 'UNKNOWN_PENDING_RECONCILE'`,
      )
      .bind(nowIso, code.id),
    db
      .prepare(
        `UPDATE reward_campaigns
         SET reserved_count = CASE WHEN reserved_count > 0 THEN reserved_count - 1 ELSE 0 END,
             updated_at = ?,
             revision = revision + 1
         WHERE id = ?`,
      )
      .bind(nowIso, code.campaign_id),
  ]);
  await auditRewardEvent(db, principal.ref, "rewards.unit_reconcile", code.id, { outcome: "released" });
  return { outcome: "reconciled", state: "ISSUED" };
}
