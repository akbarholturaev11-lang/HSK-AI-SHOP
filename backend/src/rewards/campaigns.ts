// Task 18.3 (S10.05a): Canonical P7 reward campaign lifecycle, budget/capacity
// governance, and separated funnel counts (per-unit PRO QR & milestone LakLak coupons).
import { digestToken } from "../auth/credentials";
import type { Principal } from "../auth/policy";
import { recordAudit } from "../audit";
import { runCreate, runUpdate } from "../operations";

export type RewardCampaignKind = "per_unit_pro_qr" | "milestone_laklak_coupon";
export type RewardBenefitType = "pro_days" | "pro_discount_pct" | "laklak_coupon";
export type RewardEligibilityRule = "new_or_free" | "all_verified_accounts" | "milestone_verified";
export type RewardCampaignState = "DRAFT" | "ACTIVE" | "PAUSED" | "ENDED";

export interface RewardCampaignRow {
  id: string;
  version: number;
  campaign_kind: RewardCampaignKind;
  title_tj: string;
  title_ru: string;
  benefit_summary_tj: string;
  benefit_summary_ru: string;
  benefit_type: RewardBenefitType;
  benefit_value: number;
  milestone_code: string | null;
  eligibility_rule: RewardEligibilityRule;
  max_grants: number;
  granted_count: number;
  reserved_count: number;
  budget_tjs_minor: number;
  unit_cost_tjs_minor: number;
  spent_tjs_minor: number;
  valid_from: string;
  valid_until: string;
  state: RewardCampaignState;
  evidence_ref: string;
  owner_approval_ref: string | null;
  no_chance_or_gambling: number;
  revision: number;
  last_operation_key: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RewardCampaignSummary extends RewardCampaignRow {
  issued_unit_codes: number;
  claimed_unit_codes: number;
  unknown_unit_codes: number;
  available_coupons: number;
  assigned_coupons: number;
  redeemed_coupons: number;
}

export interface CreateRewardCampaignInput {
  key: string;
  campaignKind: RewardCampaignKind;
  titleTj: string;
  titleRu: string;
  benefitSummaryTj: string;
  benefitSummaryRu: string;
  benefitType: RewardBenefitType;
  benefitValue: number;
  milestoneCode?: string | null;
  eligibilityRule: RewardEligibilityRule;
  maxGrants: number;
  budgetTjsMinor: number;
  unitCostTjsMinor: number;
  validFrom: string;
  validUntil: string;
  evidenceRef: string;
}

export type CreateRewardCampaignResult =
  | { outcome: "applied" | "replayed"; campaign: RewardCampaignRow }
  | { outcome: "forbidden" | "invalid" | "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

function isIso(raw: string): boolean {
  return !Number.isNaN(Date.parse(raw));
}

export async function createRewardCampaign(
  db: D1Database,
  principal: Principal,
  input: CreateRewardCampaignInput,
): Promise<CreateRewardCampaignResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const titleTj = input.titleTj.trim();
  const titleRu = input.titleRu.trim();
  const sumTj = input.benefitSummaryTj.trim();
  const sumRu = input.benefitSummaryRu.trim();
  const evidenceRef = input.evidenceRef.trim();
  const milestoneCode = input.milestoneCode?.trim() || null;

  const validKindBenefit =
    (input.campaignKind === "per_unit_pro_qr" &&
      (input.benefitType === "pro_days" || input.benefitType === "pro_discount_pct")) ||
    (input.campaignKind === "milestone_laklak_coupon" &&
      input.benefitType === "laklak_coupon" &&
      milestoneCode !== null &&
      milestoneCode.length >= 2);

  if (
    !validKindBenefit ||
    titleTj.length < 2 ||
    titleRu.length < 2 ||
    sumTj.length < 2 ||
    sumRu.length < 2 ||
    evidenceRef.length < 3 ||
    !Number.isSafeInteger(input.benefitValue) ||
    input.benefitValue <= 0 ||
    !Number.isSafeInteger(input.maxGrants) ||
    input.maxGrants <= 0 ||
    !Number.isSafeInteger(input.budgetTjsMinor) ||
    input.budgetTjsMinor <= 0 ||
    !Number.isSafeInteger(input.unitCostTjsMinor) ||
    input.unitCostTjsMinor <= 0 ||
    input.unitCostTjsMinor > input.budgetTjsMinor ||
    !isIso(input.validFrom) ||
    !isIso(input.validUntil) ||
    Date.parse(input.validFrom) >= Date.parse(input.validUntil)
  ) {
    return { outcome: "invalid" };
  }

  const id = `rcmp_${(await digestToken(`rcmp:${input.key}`)).slice(0, 20)}`;
  const payloadHash = await digestToken(JSON.stringify(["rewards.campaign_create", input]));

  const res = await runCreate(db, {
    table: "reward_campaigns",
    id,
    resourceType: "marketing",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "rewards.campaign_create",
      payloadHash,
    },
    values: {
      campaign_kind: input.campaignKind,
      title_tj: titleTj,
      title_ru: titleRu,
      benefit_summary_tj: sumTj,
      benefit_summary_ru: sumRu,
      benefit_type: input.benefitType,
      benefit_value: input.benefitValue,
      milestone_code: milestoneCode,
      eligibility_rule: input.eligibilityRule,
      max_grants: input.maxGrants,
      budget_tjs_minor: input.budgetTjsMinor,
      unit_cost_tjs_minor: input.unitCostTjsMinor,
      valid_from: new Date(input.validFrom).toISOString(),
      valid_until: new Date(input.validUntil).toISOString(),
      state: "DRAFT",
      evidence_ref: evidenceRef,
      no_chance_or_gambling: 1,
      created_by: principal.ref,
    },
    audit: { kind: input.campaignKind, max_grants: input.maxGrants, budget_minor: input.budgetTjsMinor },
    result: { id },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const campaign = await db
      .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
      .bind(id)
      .first<RewardCampaignRow>();
    if (!campaign) return { outcome: "conflict" };
    return { outcome: res.outcome, campaign };
  }
  return { outcome: res.outcome };
}

export interface SetRewardCampaignStateInput {
  key: string;
  campaignId: string;
  expectedRevision: number;
  state: "ACTIVE" | "PAUSED" | "ENDED";
  ownerApprovalRef?: string | null;
}

export type SetRewardCampaignStateResult =
  | { outcome: "applied" | "replayed"; campaign: RewardCampaignRow }
  | { outcome: "forbidden" | "not_found" | "invalid" | "conflict" | "revoked" | "paused" | "key_reused" | "step_up_required" };

export async function setRewardCampaignState(
  db: D1Database,
  principal: Principal,
  input: SetRewardCampaignStateInput,
): Promise<SetRewardCampaignStateResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };

  const current = await db
    .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
    .bind(input.campaignId)
    .first<RewardCampaignRow>();
  if (!current) return { outcome: "not_found" };
  if (current.state === "ENDED" && input.state !== "ENDED") return { outcome: "conflict" };

  const approvalRef = input.ownerApprovalRef?.trim() || current.owner_approval_ref;
  if (input.state === "ACTIVE" && (!approvalRef || approvalRef.length < 3)) {
    return { outcome: "invalid" };
  }

  const payloadHash = await digestToken(JSON.stringify(["rewards.campaign_state", input]));
  const res = await runUpdate(db, {
    table: "reward_campaigns",
    id: current.id,
    expectedRevision: input.expectedRevision,
    resourceType: "marketing",
    credentialId: principal.credentialId,
    operation: {
      key: input.key,
      actor: principal.ref,
      action: "rewards.campaign_state",
      payloadHash,
    },
    set: {
      state: input.state,
      ...(approvalRef ? { owner_approval_ref: approvalRef } : {}),
      updated_at: new Date().toISOString(),
    },
    audit: { state: input.state.toLowerCase() },
    result: { id: current.id, state: input.state },
  });

  if (res.outcome === "applied" || res.outcome === "replayed") {
    const updated = await db
      .prepare("SELECT * FROM reward_campaigns WHERE id = ?")
      .bind(current.id)
      .first<RewardCampaignRow>();
    if (!updated) return { outcome: "not_found" };
    return { outcome: res.outcome, campaign: updated };
  }
  return { outcome: res.outcome };
}

export async function listRewardCampaigns(db: D1Database): Promise<RewardCampaignSummary[]> {
  const rows = await db
    .prepare(
      `SELECT c.*,
         (SELECT COUNT(*) FROM per_unit_claim_codes u WHERE u.campaign_id = c.id) AS issued_unit_codes,
         (SELECT COUNT(*) FROM per_unit_claim_codes u WHERE u.campaign_id = c.id AND u.state = 'CLAIMED') AS claimed_unit_codes,
         (SELECT COUNT(*) FROM per_unit_claim_codes u WHERE u.campaign_id = c.id AND u.state = 'UNKNOWN_PENDING_RECONCILE') AS unknown_unit_codes,
         (SELECT COUNT(*) FROM milestone_coupon_pool p WHERE p.campaign_id = c.id AND p.state = 'AVAILABLE') AS available_coupons,
         (SELECT COUNT(*) FROM milestone_coupon_grants g WHERE g.campaign_id = c.id) AS assigned_coupons,
         (SELECT COUNT(*) FROM milestone_coupon_grants g WHERE g.campaign_id = c.id AND g.state = 'REDEEMED_VERIFIED') AS redeemed_coupons
       FROM reward_campaigns c
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 50`,
    )
    .all<RewardCampaignSummary>();
  return rows.results;
}

export async function auditRewardEvent(
  db: D1Database,
  actor: string,
  action: "rewards.unit_mint" | "rewards.unit_claim" | "rewards.unit_reconcile" | "rewards.coupon_load" | "rewards.milestone_claim",
  resourceId: string,
  detail: Record<string, string | number>,
): Promise<void> {
  await recordAudit(db, {
    actor,
    action,
    resourceType: "marketing",
    resourceId,
    outcome: "applied",
    detail,
  });
}
