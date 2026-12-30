// Tasks 18.3, 18.4, 18.5: P7 reward campaigns, opaque per-unit PRO QR claims
// (non-consuming scan, concurrency fence, incompatible tier release, UNKNOWN
// reconciliation), and achievement milestone LakLak coupon pools.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { P7_REWARDS_FLAG } from "../src/env";
import { app } from "../src/index";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import {
  addMilestoneCouponsToPool,
  claimMilestoneCoupon,
  claimPerUnitProCode,
  createRewardCampaign,
  inspectPerUnitClaimCode,
  listRewardCampaigns,
  mintPerUnitClaimCodes,
  reconcileUnknownUnitClaim,
  setRewardCampaignState,
  type ParentMilestoneVerifier,
  type ParentProAuthority,
} from "../src/rewards";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let ownerToken: string;
let customerToken: string;
let seq = 0;
const nextKey = () => `p7-rewards-op-${String(++seq).padStart(6, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const oc = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  ownerToken = oc.token;
  const resolvedOwner = await resolveCredential(db, ownerToken);
  if (!resolvedOwner) throw new Error("owner missing");
  owner = resolvedOwner;

  await db.prepare("INSERT INTO customers (id, status) VALUES ('cust_p7_000000000001', 'active')").run();
  const cc = await issueCredential(db, { kind: "customer", ref: "cust_p7_000000000001", ttlSeconds: 3600 });
  customerToken = cc.token;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Tasks 18.3–18.5 — P7 Reward Campaigns, Per-Unit Pro QR & Milestone Coupons", () => {
  it("fails closed on customer P7 reward routes when p7.rewards flag is OFF", async () => {
    const envOff = testEnvBindings({ SHOP_DB: db, RELEASE_FLAGS: "{}" });
    const res = await app.request(
      "/api/v1/customer/rewards/my-grants",
      { headers: { Authorization: `Bearer ${customerToken}` } },
      envOff,
    );
    expect(res.status).toBe(403);

    const envOn = testEnvBindings({
      SHOP_DB: db,
      RELEASE_FLAGS: JSON.stringify({ [P7_REWARDS_FLAG]: true }),
    });
    const resOn = await app.request(
      "/api/v1/customer/rewards/my-grants",
      { headers: { Authorization: `Bearer ${customerToken}` } },
      envOn,
    );
    expect(resOn.status).toBe(200);
    expect(await resOn.json()).toEqual({ unit_grants: [], milestone_grants: [] });
  });

  it("18.3 + 18.4: keeps scan non-consuming, fences concurrent claims, protects active PRO, and reconciles UNKNOWN", async () => {
    const created = await createRewardCampaign(db, owner, {
      key: nextKey(),
      campaignKind: "per_unit_pro_qr",
      titleTj: "14 рӯзи HSK AI PRO",
      titleRu: "14 дней HSK AI PRO",
      benefitSummaryTj: "14 рӯзи дастрасии PRO бо маҷмӯа",
      benefitSummaryRu: "14 дней доступа PRO с набором",
      benefitType: "pro_days",
      benefitValue: 14,
      eligibilityRule: "new_or_free",
      maxGrants: 2,
      budgetTjsMinor: 2000,
      unitCostTjsMinor: 1000,
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-12-31T23:59:59.000Z",
      evidenceRef: "owner-budget-2026",
    });
    expect(created.outcome).toBe("applied");
    if (created.outcome !== "applied") return;

    const minted = await mintPerUnitClaimCodes(db, owner, {
      campaignId: created.campaign.id,
      count: 3,
    });
    expect(minted.outcome).toBe("minted");
    if (minted.outcome !== "minted") return;
    const [code1, code2, code3] = minted.codes;
    if (!code1 || !code2 || !code3) throw new Error("expected 3 codes");

    // Raw codes are NOT stored in D1 (SHA-256 digest only)
    const dumped = JSON.stringify((await db.prepare("SELECT * FROM per_unit_claim_codes").all()).results);
    expect(dumped).not.toContain(code1.rawCode);

    // Draft campaign -> scan reports campaign_paused without consuming
    const previewDraft = await inspectPerUnitClaimCode(db, code1.rawCode, new Date("2026-12-30T00:00:00.000Z"));
    expect(previewDraft).toMatchObject({ status: "campaign_paused", consumedByScan: false });

    // Activate campaign
    const activated = await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: created.campaign.id,
      expectedRevision: created.campaign.revision,
      state: "ACTIVE",
      ownerApprovalRef: "owner-act-2026",
    });
    expect(activated.outcome).toBe("applied");

    // Multiple scans never consume the code
    const scanA = await inspectPerUnitClaimCode(db, code1.rawCode, new Date("2026-12-30T00:00:00.000Z"));
    const scanB = await inspectPerUnitClaimCode(db, code1.rawCode, new Date("2026-12-30T00:00:00.000Z"));
    expect(scanA).toMatchObject({ status: "available", consumedByScan: false });
    expect(scanB).toMatchObject({ status: "available", consumedByScan: false });

    // Active PRO incompatible tier releases reservation without consuming code or reducing entitlement
    const incompatibleParent: ParentProAuthority = {
      async applyProBenefit() {
        return { status: "incompatible_tier", accountTier: "pro", reason: "active_pro_cannot_stack" };
      },
    };
    const rejected = await claimPerUnitProCode(db, {
      customerId: "cust_pro_user_001",
      rawCode: code1.rawCode,
      idempotencyKey: nextKey(),
      parentAuthority: incompatibleParent,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(rejected).toMatchObject({
      outcome: "incompatible_tier",
      codeConsumed: false,
      entitlementReduced: false,
    });
    expect(await inspectPerUnitClaimCode(db, code1.rawCode, new Date("2026-12-30T00:00:00.000Z"))).toMatchObject({
      status: "available",
    });

    // Two concurrent devices claiming the SAME code -> at most ONE grant
    let parentCalls = 0;
    const okParent: ParentProAuthority = {
      async applyProBenefit(req) {
        parentCalls++;
        return { status: "granted", parentGrantRef: `hsk_pro_${req.codeId}`, accountTier: "free" };
      },
    };
    const [r1, r2] = await Promise.all([
      claimPerUnitProCode(db, {
        customerId: "cust_dev_a_0001",
        rawCode: code1.rawCode,
        idempotencyKey: nextKey(),
        parentAuthority: okParent,
        now: new Date("2026-12-30T00:00:00.000Z"),
      }),
      claimPerUnitProCode(db, {
        customerId: "cust_dev_b_0002",
        rawCode: code1.rawCode,
        idempotencyKey: nextKey(),
        parentAuthority: okParent,
        now: new Date("2026-12-30T00:00:00.000Z"),
      }),
    ]);
    expect(parentCalls).toBe(1);
    const outcomes = [r1.outcome, r2.outcome].sort();
    expect(outcomes).toContain("claimed");
    expect(outcomes.filter((o) => o === "claimed")).toHaveLength(1);

    // Timeout on code2 enters UNKNOWN_PENDING_RECONCILE and blocks third code (maxGrants=2: 1 granted + 1 reserved)
    const timeoutParent: ParentProAuthority = {
      async applyProBenefit() {
        throw new Error("timeout");
      },
    };
    const unk = await claimPerUnitProCode(db, {
      customerId: "cust_timeout_0001",
      rawCode: code2.rawCode,
      idempotencyKey: nextKey(),
      parentAuthority: timeoutParent,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(unk).toMatchObject({ outcome: "pending_reconcile" });

    // Third claim blocked by maxGrants (1 granted + 1 reserved = 2)
    const capped = await claimPerUnitProCode(db, {
      customerId: "cust_over_cap_001",
      rawCode: code3.rawCode,
      idempotencyKey: nextKey(),
      parentAuthority: okParent,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(capped).toEqual({ outcome: "budget_or_capacity_exhausted" });

    // Owner reconciles UNKNOWN -> confirm_granted
    const reconciled = await reconcileUnknownUnitClaim(db, owner, {
      codeId: code2.id,
      resolution: "confirm_granted",
      parentGrantRef: "hsk_pro_confirmed_late",
      accountTier: "free",
    });
    expect(reconciled).toEqual({ outcome: "reconciled", state: "CLAIMED" });
    const list = await listRewardCampaigns(db);
    expect(list[0]).toMatchObject({ granted_count: 2, reserved_count: 0, spent_tjs_minor: 2000 });
  });

  it("18.5: assigns one LakLak milestone coupon per account/milestone, replays after pause, and blocks exhausted pool", async () => {
    const camp = await createRewardCampaign(db, owner, {
      key: nextKey(),
      campaignKind: "milestone_laklak_coupon",
      titleTj: "Купони HSK 1",
      titleRu: "Купон HSK 1",
      benefitSummaryTj: "Тахфифи 15 сомонӣ дар LakLak",
      benefitSummaryRu: "Скидка 15 сомони в LakLak",
      benefitType: "laklak_coupon",
      benefitValue: 1500,
      milestoneCode: "hsk1_complete",
      eligibilityRule: "milestone_verified",
      maxGrants: 5,
      budgetTjsMinor: 7500,
      unitCostTjsMinor: 1500,
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-12-31T23:59:59.000Z",
      evidenceRef: "laklak-coupon-batch-1",
    });
    expect(camp.outcome).toBe("applied");
    if (camp.outcome !== "applied") return;

    await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: camp.campaign.id,
      expectedRevision: camp.campaign.revision,
      state: "ACTIVE",
      ownerApprovalRef: "owner-ms-act-1",
    });

    const loaded = await addMilestoneCouponsToPool(db, owner, {
      campaignId: camp.campaign.id,
      coupons: ["LAK-HSK1-AAA1", "LAK-HSK1-AAA1"],
      evidenceRef: "laklak-seller-export-1",
      validUntil: "2027-12-31T23:59:59.000Z",
    });
    expect(loaded).toEqual({ outcome: "added", added: 1, skippedDuplicates: 1 });

    const verifier: ParentMilestoneVerifier = {
      async verifyMilestone({ milestoneCode }) {
        return { verified: true, proofRef: `ms_proof_${milestoneCode}_ok` };
      },
    };

    const g1 = await claimMilestoneCoupon(db, {
      campaignId: camp.campaign.id,
      customerId: "cust_p7_000000000001",
      idempotencyKey: nextKey(),
      parentVerifier: verifier,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(g1.outcome).toBe("granted");
    if (g1.outcome !== "granted") return;
    expect(g1.grant).toMatchObject({
      couponCode: "LAK-HSK1-AAA1",
      copyCountsAsRedemption: false,
      state: "GRANTED",
    });

    // Second buyer sees exhausted pool
    const exhausted = await claimMilestoneCoupon(db, {
      campaignId: camp.campaign.id,
      customerId: "cust_p7_other_000002",
      idempotencyKey: nextKey(),
      parentVerifier: verifier,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(exhausted).toEqual({ outcome: "pool_exhausted" });

    // Owner pauses campaign; original learner still replays same grant cleanly (S10.05a)
    const freshCamp = (await listRewardCampaigns(db)).find((c) => c.id === camp.campaign.id);
    if (!freshCamp) throw new Error("missing campaign");
    await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: camp.campaign.id,
      expectedRevision: freshCamp.revision,
      state: "PAUSED",
    });

    const replay = await claimMilestoneCoupon(db, {
      campaignId: camp.campaign.id,
      customerId: "cust_p7_000000000001",
      idempotencyKey: nextKey(),
      parentVerifier: verifier,
      now: new Date("2026-12-30T00:00:00.000Z"),
    });
    expect(replay).toEqual({ outcome: "replayed", grant: g1.grant });

    // Owner HTTP GET /api/v1/owner/rewards/campaigns returns live funnel counts
    const env = testEnvBindings({ SHOP_DB: db });
    const httpList = await app.request(
      "/api/v1/owner/rewards/campaigns",
      { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}`, Origin: "http://localhost:5173" } },
      env,
    );
    expect(httpList.status).toBe(200);
    expect(await httpList.json()).toMatchObject({
      rewards_enabled: false,
      campaigns: [{ id: camp.campaign.id, state: "PAUSED", assigned_coupons: 1, redeemed_coupons: 0 }],
    });
  });
});
