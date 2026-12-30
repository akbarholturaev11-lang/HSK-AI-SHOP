// Tasks 18.3, 18.4, 18.5: Owner and customer HTTP routes for P7 reward campaigns,
// per-unit PRO QR claims, and achievement milestone LakLak coupons.
// Customer endpoints fail closed (403) while `p7.rewards` release flag is OFF.
import { Hono } from "hono";
import { z } from "zod";
import { OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { isOwner, panelApproval } from "../auth/owner-guard";
import { fail, jsonBody, type AppEnv } from "../http";
import { createRewardCampaign, listRewardCampaigns, setRewardCampaignState } from "./campaigns";
import { addMilestoneCouponsToPool, claimMilestoneCoupon } from "./milestone";
import {
  claimPerUnitProCode,
  inspectPerUnitClaimCode,
  mintPerUnitClaimCodes,
  reconcileUnknownUnitClaim,
} from "./unit";

const campaignIdSchema = z.string().regex(/^rcmp_[A-Za-z0-9_-]{6,60}$/);
const unitCodeIdSchema = z.string().regex(/^pqc_[A-Za-z0-9_-]{6,60}$/);

const createCampaignBodySchema = z
  .object({
    campaign_kind: z.enum(["per_unit_pro_qr", "milestone_laklak_coupon"]),
    title_tj: z.string().trim().min(2).max(160),
    title_ru: z.string().trim().min(2).max(160),
    benefit_summary_tj: z.string().trim().min(2).max(300),
    benefit_summary_ru: z.string().trim().min(2).max(300),
    benefit_type: z.enum(["pro_days", "pro_discount_pct", "laklak_coupon"]),
    benefit_value: z.number().int().positive().max(1_000_000),
    milestone_code: z.string().trim().min(2).max(64).nullable().optional(),
    eligibility_rule: z.enum(["new_or_free", "all_verified_accounts", "milestone_verified"]),
    max_grants: z.number().int().positive().max(100_000),
    budget_tjs_minor: z.number().int().positive().max(100_000_000_000),
    unit_cost_tjs_minor: z.number().int().positive().max(100_000_000_000),
    valid_from: z.string().datetime(),
    valid_until: z.string().datetime(),
    evidence_ref: z.string().trim().min(3).max(160),
  })
  .strict();

const stateBodySchema = z
  .object({
    expected_revision: z.number().int().min(1),
    state: z.enum(["ACTIVE", "PAUSED", "ENDED"]),
    owner_approval_ref: z.string().trim().min(3).max(160).nullable().optional(),
  })
  .strict();

const mintCodesBodySchema = z
  .object({
    count: z.number().int().min(1).max(100),
    product_id: z.string().regex(/^prd_[A-Za-z0-9_-]{6,60}$/).nullable().optional(),
    stock_lot_id: z.string().trim().min(1).max(64).nullable().optional(),
    expires_at: z.string().datetime().optional(),
  })
  .strict();

const loadCouponsBodySchema = z
  .object({
    coupons: z.array(z.string().trim().min(4).max(80)).min(1).max(200),
    evidence_ref: z.string().trim().min(3).max(160),
    valid_until: z.string().datetime(),
  })
  .strict();

const reconcileBodySchema = z
  .object({
    resolution: z.enum(["confirm_granted", "release_not_granted"]),
    parent_grant_ref: z.string().trim().min(3).max(160).optional(),
    account_tier: z.enum(["new", "free", "trial", "pro"]).optional(),
  })
  .strict();

export const ownerRewards = new Hono<AppEnv>();

ownerRewards.get("/campaigns", async (c) => {
  if (!isOwner(c.get("principal"))) return fail(c, "forbidden");
  const campaigns = await listRewardCampaigns(c.env.SHOP_DB);
  return c.json(
    { rewards_enabled: c.get("config").rewardsEnabled, campaigns },
    200,
    { "Cache-Control": "private, no-store" },
  );
});

ownerRewards.post("/campaigns", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = createCampaignBodySchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await createRewardCampaign(c.env.SHOP_DB, p, {
    key: key.data,
    campaignKind: d.campaign_kind,
    titleTj: d.title_tj,
    titleRu: d.title_ru,
    benefitSummaryTj: d.benefit_summary_tj,
    benefitSummaryRu: d.benefit_summary_ru,
    benefitType: d.benefit_type,
    benefitValue: d.benefit_value,
    ...(d.milestone_code !== undefined ? { milestoneCode: d.milestone_code } : {}),
    eligibilityRule: d.eligibility_rule,
    maxGrants: d.max_grants,
    budgetTjsMinor: d.budget_tjs_minor,
    unitCostTjsMinor: d.unit_cost_tjs_minor,
    validFrom: d.valid_from,
    validUntil: d.valid_until,
    evidenceRef: d.evidence_ref,
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json({ campaign: r.campaign }, r.outcome === "applied" ? 201 : 200, {
      "Cache-Control": "private, no-store",
    });
  }
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

ownerRewards.post("/campaigns/:id/state", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const id = campaignIdSchema.safeParse(c.req.param("id"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  const body = stateBodySchema.safeParse(await jsonBody(c));
  if (!id.success || !key.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  if (
    d.state === "ACTIVE" &&
    !(await panelApproval(c, "rewards.campaign_activate", id.data, d))
  ) {
    return fail(c, "step_up_required");
  }
  const r = await setRewardCampaignState(c.env.SHOP_DB, p, {
    key: key.data,
    campaignId: id.data,
    expectedRevision: d.expected_revision,
    state: d.state,
    ...(d.owner_approval_ref !== undefined ? { ownerApprovalRef: d.owner_approval_ref } : {}),
  });
  if (r.outcome === "applied" || r.outcome === "replayed") {
    return c.json({ campaign: r.campaign }, 200, { "Cache-Control": "private, no-store" });
  }
  if (r.outcome === "conflict") return fail(c, "revision_conflict");
  if (r.outcome === "key_reused") return fail(c, "operation_key_reused");
  if (r.outcome === "revoked") return fail(c, "unauthorized");
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

ownerRewards.post("/campaigns/:id/unit-codes", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const id = campaignIdSchema.safeParse(c.req.param("id"));
  const body = mintCodesBodySchema.safeParse(await jsonBody(c));
  if (!id.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await mintPerUnitClaimCodes(c.env.SHOP_DB, p, {
    campaignId: id.data,
    count: d.count,
    ...(d.product_id !== undefined ? { productId: d.product_id } : {}),
    ...(d.stock_lot_id !== undefined ? { stockLotId: d.stock_lot_id } : {}),
    ...(d.expires_at !== undefined ? { expiresAt: d.expires_at } : {}),
  });
  if (r.outcome === "minted") {
    return c.json({ codes: r.codes }, 201, { "Cache-Control": "private, no-store" });
  }
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

ownerRewards.post("/campaigns/:id/coupons", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const id = campaignIdSchema.safeParse(c.req.param("id"));
  const body = loadCouponsBodySchema.safeParse(await jsonBody(c));
  if (!id.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await addMilestoneCouponsToPool(c.env.SHOP_DB, p, {
    campaignId: id.data,
    coupons: d.coupons,
    evidenceRef: d.evidence_ref,
    validUntil: d.valid_until,
  });
  if (r.outcome === "added") {
    return c.json(
      { added: r.added, skipped_duplicates: r.skippedDuplicates },
      201,
      { "Cache-Control": "private, no-store" },
    );
  }
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

ownerRewards.post("/unit-claims/:id/reconcile", async (c) => {
  const p = c.get("principal");
  if (!isOwner(p)) return fail(c, "forbidden");
  const id = unitCodeIdSchema.safeParse(c.req.param("id"));
  const body = reconcileBodySchema.safeParse(await jsonBody(c));
  if (!id.success || !body.success) return fail(c, "invalid_request");
  const d = body.data;
  const r = await reconcileUnknownUnitClaim(c.env.SHOP_DB, p, {
    codeId: id.data,
    resolution: d.resolution,
    ...(d.parent_grant_ref !== undefined ? { parentGrantRef: d.parent_grant_ref } : {}),
    ...(d.account_tier !== undefined ? { accountTier: d.account_tier } : {}),
  });
  if (r.outcome === "reconciled") {
    return c.json({ state: r.state }, 200, { "Cache-Control": "private, no-store" });
  }
  if (r.outcome === "invalid") return fail(c, "invalid_request");
  return fail(c, r.outcome);
});

// Customer P7 reward routes (mounted under /api/v1/customer/rewards).
// Fail closed while `p7.rewards` release flag is OFF; never impacts P3 login or standalone Shop.
export const customerRewards = new Hono<AppEnv>();

customerRewards.get("/unit/:code", async (c) => {
  if (!c.get("config").rewardsEnabled) return fail(c, "forbidden");
  const res = await inspectPerUnitClaimCode(c.env.SHOP_DB, c.req.param("code"));
  return c.json(res, res.status === "not_found" ? 404 : 200, { "Cache-Control": "private, no-store" });
});

customerRewards.post("/unit/:code/claim", async (c) => {
  if (!c.get("config").rewardsEnabled) return fail(c, "forbidden");
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!key.success) return fail(c, "invalid_request");
  const customer = c.get("principal");
  // Parent PRO authority integration stays fail-closed until parent P7 claim endpoint is wired.
  const res = await claimPerUnitProCode(c.env.SHOP_DB, {
    customerId: customer.ref,
    rawCode: c.req.param("code"),
    idempotencyKey: key.data,
    parentAuthority: null,
  });
  if (res.outcome === "claimed" || res.outcome === "replayed") {
    return c.json(res, 200, { "Cache-Control": "private, no-store" });
  }
  if (res.outcome === "not_found") return fail(c, "not_found");
  return c.json(res, res.outcome === "parent_unavailable" ? 503 : 409, {
    "Cache-Control": "private, no-store",
  });
});

customerRewards.post("/milestones/:campaignId/claim", async (c) => {
  if (!c.get("config").rewardsEnabled) return fail(c, "forbidden");
  const id = campaignIdSchema.safeParse(c.req.param("campaignId"));
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!id.success || !key.success) return fail(c, "invalid_request");
  const customer = c.get("principal");
  const res = await claimMilestoneCoupon(c.env.SHOP_DB, {
    campaignId: id.data,
    customerId: customer.ref,
    idempotencyKey: key.data,
    parentVerifier: null,
  });
  if (res.outcome === "granted" || res.outcome === "replayed") {
    return c.json(res, 200, { "Cache-Control": "private, no-store" });
  }
  if (res.outcome === "not_found") return fail(c, "not_found");
  return c.json(res, res.outcome === "parent_unavailable" ? 503 : 409, {
    "Cache-Control": "private, no-store",
  });
});

customerRewards.get("/my-grants", async (c) => {
  if (!c.get("config").rewardsEnabled) return fail(c, "forbidden");
  const customer = c.get("principal");
  const [unitGrants, milestoneGrants] = await Promise.all([
    c.env.SHOP_DB.prepare(
      `SELECT u.id, u.campaign_id, u.state, u.parent_account_tier, u.claimed_at, u.expires_at,
              c.title_tj, c.title_ru, c.benefit_summary_tj, c.benefit_summary_ru
       FROM per_unit_claim_codes u
       JOIN reward_campaigns c ON c.id = u.campaign_id
       WHERE u.claimed_by_customer_id = ? AND u.state IN ('CLAIMED', 'UNKNOWN_PENDING_RECONCILE')
       ORDER BY u.updated_at DESC LIMIT 30`,
    )
      .bind(customer.ref)
      .all(),
    c.env.SHOP_DB.prepare(
      `SELECT g.id, g.campaign_id, g.milestone_code, g.state, g.granted_at, p.coupon_code, p.valid_until,
              c.title_tj, c.title_ru, c.benefit_summary_tj, c.benefit_summary_ru
       FROM milestone_coupon_grants g
       JOIN milestone_coupon_pool p ON p.id = g.coupon_pool_id
       JOIN reward_campaigns c ON c.id = g.campaign_id
       WHERE g.customer_id = ?
       ORDER BY g.granted_at DESC LIMIT 30`,
    )
      .bind(customer.ref)
      .all(),
  ]);
  return c.json(
    {
      unit_grants: unitGrants.results,
      milestone_grants: milestoneGrants.results,
    },
    200,
    { "Cache-Control": "private, no-store" },
  );
});
