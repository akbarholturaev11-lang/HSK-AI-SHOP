// Task 18.5 (S10.04a): Achievement milestone LakLak coupon pool and one-grant
// per (campaign, account, milestone) issuance.
// - Owner-managed verified LakLak coupon pool fallback (no external API required).
// - Strictly ONE grant per account & milestone; retries return the same grant.
// - Exhausted pool or paused/budget-exhausted campaign blocks new grants cleanly.
// - Copy/view action NEVER marks redemption; verified redemption is separate.
import type { Principal } from "../auth/policy";
import { randomHex } from "../lib/ids";
import { auditRewardEvent, type RewardCampaignRow } from "./campaigns";

export type ParentMilestoneVerification =
  | { readonly verified: true; readonly proofRef: string }
  | { readonly verified: false; readonly reason: "not_achieved" | "unknown_suspended" };

export interface ParentMilestoneVerifier {
  verifyMilestone(input: {
    customerId: string;
    milestoneCode: string;
  }): Promise<ParentMilestoneVerification>;
}

export interface MilestoneGrantView {
  readonly grantId: string;
  readonly campaignId: string;
  readonly milestoneCode: string;
  readonly couponCode: string;
  readonly validUntil: string;
  readonly state: "GRANTED" | "UNKNOWN_PENDING_RECONCILE" | "REDEEMED_VERIFIED";
  readonly copyCountsAsRedemption: false;
  readonly grantedAt: string;
}

export async function addMilestoneCouponsToPool(
  db: D1Database,
  principal: Principal,
  input: {
    campaignId: string;
    coupons: readonly string[];
    evidenceRef: string;
    validUntil: string;
  },
): Promise<{ outcome: "added"; added: number; skippedDuplicates: number } | { outcome: "forbidden" | "not_found" | "invalid" | "state_conflict" }> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const evidenceRef = input.evidenceRef.trim();
  if (
    evidenceRef.length < 3 ||
    input.coupons.length === 0 ||
    input.coupons.length > 200 ||
    Number.isNaN(Date.parse(input.validUntil))
  ) {
    return { outcome: "invalid" };
  }

  const campaign = await db
    .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
    .bind(input.campaignId)
    .first<RewardCampaignRow>();
  if (!campaign) return { outcome: "not_found" };
  if (campaign.campaign_kind !== "milestone_laklak_coupon" || campaign.state === "ENDED") {
    return { outcome: "state_conflict" };
  }

  const validCodes = input.coupons.map((c) => c.trim()).filter((c) => c.length >= 4 && c.length <= 80);
  const uniqueCodes = [...new Set(validCodes)];
  if (uniqueCodes.length === 0) return { outcome: "invalid" };

  const validUntilIso = new Date(input.validUntil).toISOString();
  const statements = uniqueCodes.map((code) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO milestone_coupon_pool
           (id, campaign_id, coupon_code, evidence_ref, state, valid_until, created_by)
         VALUES (?, ?, ?, ?, 'AVAILABLE', ?, ?)`,
      )
      .bind(`mcp_${randomHex(11)}`, campaign.id, code, evidenceRef, validUntilIso, principal.ref),
  );
  const results = await db.batch(statements);
  const added = results.reduce((sum, r) => sum + (r.meta.changes ?? 0), 0);
  const skippedDuplicates = validCodes.length - added;

  if (added > 0) {
    await auditRewardEvent(db, principal.ref, "rewards.coupon_load", campaign.id, { count: added });
  }
  return { outcome: "added", added, skippedDuplicates };
}

export type ClaimMilestoneCouponResult =
  | { readonly outcome: "granted" | "replayed"; readonly grant: MilestoneGrantView }
  | {
      readonly outcome:
        | "not_found"
        | "campaign_paused"
        | "expired"
        | "milestone_not_achieved"
        | "parent_unavailable"
        | "pool_exhausted"
        | "budget_or_capacity_exhausted";
    };

async function readExistingGrant(
  db: D1Database,
  campaignId: string,
  customerId: string,
  milestoneCode: string,
): Promise<MilestoneGrantView | null> {
  const row = await db
    .prepare(
      `SELECT g.id, g.campaign_id, g.milestone_code, p.coupon_code, p.valid_until, g.state, g.granted_at
       FROM milestone_coupon_grants g
       JOIN milestone_coupon_pool p ON p.id = g.coupon_pool_id
       WHERE g.campaign_id = ? AND g.customer_id = ? AND g.milestone_code = ?
       LIMIT 1`,
    )
    .bind(campaignId, customerId, milestoneCode)
    .first<{
      id: string;
      campaign_id: string;
      milestone_code: string;
      coupon_code: string;
      valid_until: string;
      state: MilestoneGrantView["state"];
      granted_at: string;
    }>();
  if (!row) return null;
  return {
    grantId: row.id,
    campaignId: row.campaign_id,
    milestoneCode: row.milestone_code,
    couponCode: row.coupon_code,
    validUntil: row.valid_until,
    state: row.state,
    copyCountsAsRedemption: false,
    grantedAt: row.granted_at,
  };
}

export async function claimMilestoneCoupon(
  db: D1Database,
  input: {
    campaignId: string;
    customerId: string;
    idempotencyKey: string;
    parentVerifier: ParentMilestoneVerifier | null;
    now?: Date;
  },
): Promise<ClaimMilestoneCouponResult> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const campaign = await db
    .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
    .bind(input.campaignId)
    .first<RewardCampaignRow>();
  if (!campaign || campaign.campaign_kind !== "milestone_laklak_coupon" || !campaign.milestone_code) {
    return { outcome: "not_found" };
  }

  // Retried same milestone returns the same grant even if campaign paused afterwards (S10.05a).
  const existing = await readExistingGrant(db, campaign.id, input.customerId, campaign.milestone_code);
  if (existing) {
    return { outcome: "replayed", grant: existing };
  }

  if (nowIso > campaign.valid_until) return { outcome: "expired" };
  if (campaign.state !== "ACTIVE" || nowIso < campaign.valid_from) return { outcome: "campaign_paused" };
  if (input.parentVerifier === null) return { outcome: "parent_unavailable" };

  let verification: ParentMilestoneVerification;
  try {
    verification = await input.parentVerifier.verifyMilestone({
      customerId: input.customerId,
      milestoneCode: campaign.milestone_code,
    });
  } catch {
    return { outcome: "parent_unavailable" };
  }
  if (!verification.verified) {
    return {
      outcome: verification.reason === "not_achieved" ? "milestone_not_achieved" : "parent_unavailable",
    };
  }

  // Pick one currently AVAILABLE unexpired coupon from the verified pool.
  const candidate = await db
    .prepare(
      `SELECT id, coupon_code, valid_until
       FROM milestone_coupon_pool
       WHERE campaign_id = ? AND state = 'AVAILABLE' AND julianday(valid_until) > julianday(?)
       ORDER BY created_at ASC, id ASC
       LIMIT 1`,
    )
    .bind(campaign.id, nowIso)
    .first<{ id: string; coupon_code: string; valid_until: string }>();
  if (!candidate) return { outcome: "pool_exhausted" };

  const grantId = `mcg_${randomHex(11)}`;
  try {
    const [claimPool, insertGrant, updateCamp] = await db.batch([
      db
        .prepare(
          `UPDATE milestone_coupon_pool
           SET state = 'ASSIGNED', assigned_grant_id = ?
           WHERE id = ? AND state = 'AVAILABLE'
             AND EXISTS (
               SELECT 1 FROM reward_campaigns c
               WHERE c.id = ? AND c.state = 'ACTIVE'
                 AND c.reserved_count + c.granted_count < c.max_grants
                 AND c.spent_tjs_minor + c.unit_cost_tjs_minor <= c.budget_tjs_minor
             )
             AND NOT EXISTS (
               SELECT 1 FROM milestone_coupon_grants g
               WHERE g.campaign_id = ? AND g.customer_id = ? AND g.milestone_code = ?
             )`,
        )
        .bind(grantId, candidate.id, campaign.id, campaign.id, input.customerId, campaign.milestone_code),
      db
        .prepare(
          `INSERT INTO milestone_coupon_grants
             (id, campaign_id, customer_id, milestone_code, parent_milestone_proof_ref,
              coupon_pool_id, state, idempotency_key, granted_at)
           SELECT ?, ?, ?, ?, ?, ?, 'GRANTED', ?, ?
           WHERE EXISTS (
             SELECT 1 FROM milestone_coupon_pool p
             WHERE p.id = ? AND p.state = 'ASSIGNED' AND p.assigned_grant_id = ?
           )`,
        )
        .bind(
          grantId,
          campaign.id,
          input.customerId,
          campaign.milestone_code,
          verification.proofRef,
          candidate.id,
          input.idempotencyKey,
          nowIso,
          candidate.id,
          grantId,
        ),
      db
        .prepare(
          `UPDATE reward_campaigns
           SET granted_count = granted_count + 1,
               spent_tjs_minor = spent_tjs_minor + unit_cost_tjs_minor,
               updated_at = ?,
               revision = revision + 1
           WHERE id = ?
             AND EXISTS (SELECT 1 FROM milestone_coupon_grants g WHERE g.id = ?)`,
        )
        .bind(nowIso, campaign.id, grantId),
    ]);

    if ((claimPool?.meta.changes ?? 0) === 0 || (insertGrant?.meta.changes ?? 0) === 0 || (updateCamp?.meta.changes ?? 0) === 0) {
      const raced = await readExistingGrant(db, campaign.id, input.customerId, campaign.milestone_code);
      if (raced) return { outcome: "replayed", grant: raced };
      const freshCamp = await db
        .prepare("SELECT reserved_count, granted_count, max_grants, spent_tjs_minor, unit_cost_tjs_minor, budget_tjs_minor FROM reward_campaigns WHERE id = ?")
        .bind(campaign.id)
        .first<Pick<RewardCampaignRow, "reserved_count" | "granted_count" | "max_grants" | "spent_tjs_minor" | "unit_cost_tjs_minor" | "budget_tjs_minor">>();
      if (
        freshCamp &&
        (freshCamp.reserved_count + freshCamp.granted_count >= freshCamp.max_grants ||
          freshCamp.spent_tjs_minor + freshCamp.unit_cost_tjs_minor > freshCamp.budget_tjs_minor)
      ) {
        return { outcome: "budget_or_capacity_exhausted" };
      }
      return { outcome: "pool_exhausted" };
    }
  } catch {
    const raced = await readExistingGrant(db, campaign.id, input.customerId, campaign.milestone_code);
    if (raced) return { outcome: "replayed", grant: raced };
    return { outcome: "pool_exhausted" };
  }

  await auditRewardEvent(db, `customer:${input.customerId}`, "rewards.milestone_claim", grantId, {
    outcome: "granted",
  });
  return {
    outcome: "granted",
    grant: {
      grantId,
      campaignId: campaign.id,
      milestoneCode: campaign.milestone_code,
      couponCode: candidate.coupon_code,
      validUntil: candidate.valid_until,
      state: "GRANTED",
      copyCountsAsRedemption: false,
      grantedAt: nowIso,
    },
  };
}
