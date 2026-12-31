// Tasks 18.4, 18.5 & 18.6: Real Ed25519 two-way P7 rewards bridge
// (Shop → HSK AI per-unit PRO QR handoff + HSK AI → Shop milestone proof
// redemption) and 30-day consolidated Shop finance summary aggregates.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { P7_REWARDS_FLAG } from "../src/env";
import { app } from "../src/index";
import { signParentToken } from "../src/parent/snapshot";
import {
  addMilestoneCouponsToPool,
  createRewardCampaign,
  mintPerUnitClaimCodes,
  P7_PURPOSE_MILESTONE,
  P7_PURPOSE_PREMIUM_QR,
  P7_TOKEN_TYPE,
  setRewardCampaignState,
} from "../src/rewards";
import { saveOwnerWorkTime } from "../src/finance/owner-time";
import { correctLedgerEntry, postLedgerEntry } from "../src/finance/ledger";
import { OWNER_COOKIE } from "../src/routes/operator-auth";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

const SHOP_ORIGIN = "http://localhost";
const PARENT_ORIGIN = "https://hskai.app";

function b64u(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

async function generateEd25519Pair(): Promise<{
  seed: Uint8Array;
  seedB64u: string;
  publicKey: Uint8Array;
  publicKeyB64u: string;
}> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer);
  // PKCS#8 Ed25519 seed is the final 32 bytes.
  const seed = pkcs8.slice(pkcs8.length - 32);
  const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  return { seed, seedB64u: b64u(seed), publicKey, publicKeyB64u: b64u(publicKey) };
}

function decodeJwtParts(token: string): { header: Record<string, unknown>; payload: Record<string, unknown>; signingInput: string; signature: Uint8Array } {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) throw new Error("not compact JWS");
  return {
    header: JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as Record<string, unknown>,
    payload: JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Record<string, unknown>,
    signingInput: `${h}.${p}`,
    signature: new Uint8Array(Buffer.from(s, "base64url")),
  };
}

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let ownerToken: string;
let customerToken: string;
let otherCustomerToken: string;
let seq = 0;
const nextKey = () => `p7-bridge-op-${String(++seq).padStart(6, "0")}`;

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const oc = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  ownerToken = oc.token;
  const resolvedOwner = await resolveCredential(db, ownerToken);
  if (!resolvedOwner) throw new Error("owner missing");
  owner = resolvedOwner;

  await db.batch([
    db.prepare("INSERT INTO customers (id, status) VALUES ('cust_p7_bridge_000001', 'active')"),
    db.prepare("INSERT INTO customers (id, status) VALUES ('cust_p7_bridge_000002', 'active')"),
    db.prepare(
      `INSERT INTO customer_identities (id, customer_id, kind, subject, status)
       VALUES ('cid_p7_bridge_0001', 'cust_p7_bridge_000001', 'hsk_ai_issuer', 'sub_learner_alpha', 'active')`,
    ),
    db.prepare(
      `INSERT INTO customer_identities (id, customer_id, kind, subject, status)
       VALUES ('cid_p7_bridge_0002', 'cust_p7_bridge_000002', 'hsk_ai_issuer', 'sub_learner_beta', 'active')`,
    ),
  ]);
  const cc1 = await issueCredential(db, { kind: "customer", ref: "cust_p7_bridge_000001", ttlSeconds: 3600 });
  const cc2 = await issueCredential(db, { kind: "customer", ref: "cust_p7_bridge_000002", ttlSeconds: 3600 });
  customerToken = cc1.token;
  otherCustomerToken = cc2.token;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Tasks 18.4–18.5 — Real Ed25519 Two-Way P7 Rewards Bridge", () => {
  it("signs a non-consuming premium_qr_claim handoff token verifiable by Shop's Ed25519 public key", async () => {
    const shopKeys = await generateEd25519Pair();
    const parentKeys = await generateEd25519Pair();
    const env = testEnvBindings({
      SHOP_DB: db,
      SHOP_ORIGIN,
      RELEASE_FLAGS: JSON.stringify({ [P7_REWARDS_FLAG]: true }),
      SHOP_P7_PARENT_ORIGIN: PARENT_ORIGIN,
      SHOP_P7_SIGNING_KEY: shopKeys.seedB64u,
      SHOP_P7_PARENT_PUBLIC_KEY: parentKeys.publicKeyB64u,
    });

    const created = await createRewardCampaign(db, owner, {
      key: nextKey(),
      campaignKind: "per_unit_pro_qr",
      titleTj: "Тахфифи 20% барои HSK AI PRO",
      titleRu: "Скидка 20% на HSK AI PRO",
      benefitSummaryTj: "Бо рамзи QR дар китоб",
      benefitSummaryRu: "По QR-коду внутри книги",
      benefitType: "pro_discount_pct",
      benefitValue: 20,
      eligibilityRule: "new_or_free",
      maxGrants: 10,
      budgetTjsMinor: 50_000,
      unitCostTjsMinor: 5_000,
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-12-31T23:59:59.000Z",
      evidenceRef: "owner-budget-p7-qr",
    });
    expect(created.outcome).toBe("applied");
    if (created.outcome !== "applied") return;

    const activated = await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: created.campaign.id,
      expectedRevision: created.campaign.revision,
      state: "ACTIVE",
      ownerApprovalRef: "owner-appr-qr-01",
    });
    expect(activated.outcome).toBe("applied");

    const minted = await mintPerUnitClaimCodes(db, owner, {
      campaignId: created.campaign.id,
      count: 1,
    });
    expect(minted.outcome).toBe("minted");
    if (minted.outcome !== "minted") return;
    const firstCode = minted.codes[0];
    expect(firstCode).toBeDefined();
    if (!firstCode) return;
    const { id: codeId, rawCode } = firstCode;

    // Fail-closed when flag is OFF.
    const offRes = await app.request(
      `/api/v1/public/rewards/unit/${encodeURIComponent(rawCode)}`,
      {},
      testEnvBindings({ SHOP_DB: db, RELEASE_FLAGS: "{}" }),
    );
    expect(offRes.status).toBe(403);

    // Public preview is non-consuming and reports handoff_available = true.
    const previewRes = await app.request(`/api/v1/public/rewards/unit/${encodeURIComponent(rawCode)}`, {}, env);
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as { status: string; consumedByScan: boolean; handoff_available: boolean };
    expect(preview.status).toBe("available");
    expect(preview.consumedByScan).toBe(false);
    expect(preview.handoff_available).toBe(true);

    // Cross-origin POST to public handoff is rejected (sameOriginWrite).
    const crossOriginRes = await app.request(
      "/api/v1/public/rewards/unit/handoff",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
        body: JSON.stringify({ code: rawCode }),
      },
      env,
    );
    expect(crossOriginRes.status).toBe(403);

    // Same-origin POST returns a signed hskai-p7+jwt handoff token.
    const handoffRes = await app.request(
      "/api/v1/public/rewards/unit/handoff",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: SHOP_ORIGIN },
        body: JSON.stringify({ code: rawCode }),
      },
      env,
    );
    expect(handoffRes.status).toBe(200);
    expect(handoffRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    const handoff = (await handoffRes.json()) as {
      outcome: string;
      handoff_token: string;
      parent_claim_url: string;
    };
    expect(handoff.outcome).toBe("ready");
    expect(handoff.parent_claim_url).toBe(`${PARENT_ORIGIN}/shop-rewards#qr=${handoff.handoff_token}`);
    expect(handoff.parent_claim_url).not.toContain(rawCode);

    // Verify exact EdDSA signature + claims expected by HSK-AI `verify_shop_token`.
    const decoded = decodeJwtParts(handoff.handoff_token);
    expect(decoded.header).toEqual({ alg: "EdDSA", typ: P7_TOKEN_TYPE });
    expect(decoded.payload.iss).toBe(SHOP_ORIGIN);
    expect(decoded.payload.aud).toBe(PARENT_ORIGIN);
    expect(decoded.payload.purpose).toBe(P7_PURPOSE_PREMIUM_QR);
    expect(decoded.payload.jti).toBe(codeId);
    expect(Number(decoded.payload.exp) - Number(decoded.payload.iat)).toBe(600);

    const verifyKey = await crypto.subtle.importKey("raw", shopKeys.publicKey, { name: "Ed25519" }, false, ["verify"]);
    const sigOk = await crypto.subtle.verify(
      { name: "Ed25519" },
      verifyKey,
      decoded.signature,
      new TextEncoder().encode(decoded.signingInput),
    );
    expect(sigOk).toBe(true);

    // Handoff NEVER consumes the code on Shop; DB state remains ISSUED.
    const dbRow = await db.prepare("SELECT state FROM per_unit_claim_codes WHERE id = ?").bind(codeId).first<{ state: string }>();
    expect(dbRow?.state).toBe("ISSUED");
  });

  it("verifies parent-signed milestone proofs, enforces subject binding, and issues one LakLak coupon idempotently", async () => {
    const shopKeys = await generateEd25519Pair();
    const parentKeys = await generateEd25519Pair();
    const env = testEnvBindings({
      SHOP_DB: db,
      SHOP_ORIGIN,
      RELEASE_FLAGS: JSON.stringify({ [P7_REWARDS_FLAG]: true }),
      SHOP_P7_PARENT_ORIGIN: PARENT_ORIGIN,
      SHOP_P7_SIGNING_KEY: shopKeys.seedB64u,
      SHOP_P7_PARENT_PUBLIC_KEY: parentKeys.publicKeyB64u,
    });

    const created = await createRewardCampaign(db, owner, {
      key: nextKey(),
      campaignKind: "milestone_laklak_coupon",
      titleTj: "Купони LakLak барои 7 рӯз",
      titleRu: "Купон LakLak за серию 7 дней",
      benefitSummaryTj: "Тахфифи 25 сомонӣ дар LakLak",
      benefitSummaryRu: "Скидка 25 сомони на LakLak",
      benefitType: "laklak_coupon",
      benefitValue: 2500,
      milestoneCode: "streak:7",
      eligibilityRule: "milestone_verified",
      maxGrants: 5,
      budgetTjsMinor: 12_500,
      unitCostTjsMinor: 2_500,
      validFrom: "2026-01-01T00:00:00.000Z",
      validUntil: "2027-12-31T23:59:59.000Z",
      evidenceRef: "owner-budget-p7-ms",
    });
    expect(created.outcome).toBe("applied");
    if (created.outcome !== "applied") return;

    await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: created.campaign.id,
      expectedRevision: created.campaign.revision,
      state: "ACTIVE",
      ownerApprovalRef: "owner-appr-ms-01",
    });
    await addMilestoneCouponsToPool(db, owner, {
      campaignId: created.campaign.id,
      coupons: ["LAKLAK-STR7-AAA1", "LAKLAK-STR7-BBB2"],
      evidenceRef: "laklak-batch-01",
      validUntil: "2027-12-31T23:59:59.000Z",
    });

    const nowS = Math.floor(Date.now() / 1000);
    const validProof = await signParentToken(parentKeys.seed, {
      iss: PARENT_ORIGIN,
      aud: SHOP_ORIGIN,
      purpose: P7_PURPOSE_MILESTONE,
      sub: "sub_learner_alpha",
      milestone: "streak:7",
      jti: "a".repeat(64),
      iat: nowS,
      exp: nowS + 600,
    });
    const wrongKeyProof = await signParentToken(shopKeys.seed, {
      iss: PARENT_ORIGIN,
      aud: SHOP_ORIGIN,
      purpose: P7_PURPOSE_MILESTONE,
      sub: "sub_learner_alpha",
      milestone: "streak:7",
      jti: "b".repeat(64),
      iat: nowS,
      exp: nowS + 600,
    });
    const expiredProof = await signParentToken(parentKeys.seed, {
      iss: PARENT_ORIGIN,
      aud: SHOP_ORIGIN,
      purpose: P7_PURPOSE_MILESTONE,
      sub: "sub_learner_alpha",
      milestone: "streak:7",
      jti: "c".repeat(64),
      iat: nowS - 1200,
      exp: nowS - 300,
    });

    // Rejects wrong signing key (400), expired token (410), and another customer's identity (403).
    const badSig = await app.request(
      "/api/v1/customer/rewards/milestones/redeem",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${customerToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": nextKey(),
        },
        body: JSON.stringify({ proof: wrongKeyProof }),
      },
      env,
    );
    expect(badSig.status).toBe(400);

    const expired = await app.request(
      "/api/v1/customer/rewards/milestones/redeem",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${customerToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": nextKey(),
        },
        body: JSON.stringify({ proof: expiredProof }),
      },
      env,
    );
    expect(expired.status).toBe(410);

    const wrongCustomer = await app.request(
      "/api/v1/customer/rewards/milestones/redeem",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${otherCustomerToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": nextKey(),
        },
        body: JSON.stringify({ proof: validProof }),
      },
      env,
    );
    expect(wrongCustomer.status).toBe(403);

    // Matching customer redeems and receives one LakLak coupon.
    const first = await app.request(
      "/api/v1/customer/rewards/milestones/redeem",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${customerToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": nextKey(),
        },
        body: JSON.stringify({ proof: validProof }),
      },
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      outcome: string;
      grant: { couponCode: string; copyCountsAsRedemption: boolean; milestoneCode: string };
    };
    expect(firstBody.outcome).toBe("granted");
    expect(["LAKLAK-STR7-AAA1", "LAKLAK-STR7-BBB2"]).toContain(firstBody.grant.couponCode);
    expect(firstBody.grant.copyCountsAsRedemption).toBe(false);
    expect(firstBody.grant.milestoneCode).toBe("streak:7");

    // Pause campaign; retry still replays the exact same coupon without consuming another pool code.
    await setRewardCampaignState(db, owner, {
      key: nextKey(),
      campaignId: created.campaign.id,
      expectedRevision: created.campaign.revision + 2,
      state: "PAUSED",
    });

    const replay = await app.request(
      "/api/v1/customer/rewards/milestones/redeem",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${customerToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": nextKey(),
        },
        body: JSON.stringify({ proof: validProof }),
      },
      env,
    );
    expect(replay.status).toBe(200);
    const replayBody = (await replay.json()) as { outcome: string; grant: { couponCode: string } };
    expect(replayBody.outcome).toBe("replayed");
    expect(replayBody.grant.couponCode).toBe(firstBody.grant.couponCode);
  });
});

describe("Task 18.6 (S08.04d) — 30-day Shop Finance Summary with Shared Costs & Owner Time", () => {
  it("returns rolling 30-day verified totals, shared_unallocated_cost_minor, and owner_work_time", async () => {
    const nowIso = new Date().toISOString();
    const weekMonday = (() => {
      const d = new Date(Date.now() + 5 * 3_600_000);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    })();

    await db.batch([
      db.prepare(
        `INSERT INTO evidence_objects
           (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
         VALUES ('ev_fin_cons_000000000001', 'payment_receipt', 'owner', 'akbarshoh', 'image/webp', 120, ?, 'evidence/cons-1.webp', 'op_ev_cons_00000001')`,
      ).bind("a".repeat(64)),
      db.prepare(
        `INSERT INTO ledger_entries
           (id, posting_key, direction, source_kind, source_ref, category, accounting_effect, signed_amount_minor,
            currency, entry_kind, is_cash_movement, evidence_ref, actor_ref, effective_at, revision, last_operation_key)
         VALUES
           ('led_cons_00000000000001', 'pk_cons_01', 'china_catalog', 'salam_sale', 'ord_1', 'recognized_revenue', 'increase', 50000, 'TJS', 'original', 0, 'ev_fin_cons_000000000001', 'owner:akbarshoh', ?, 1, 'op_cons_00000001'),
           ('led_cons_00000000000002', 'pk_cons_02', 'china_catalog', 'supplier_purchase', 'ord_1', 'cogs', 'decrease', -20000, 'TJS', 'original', 0, 'ev_fin_cons_000000000001', 'owner:akbarshoh', ?, 1, 'op_cons_00000002'),
           ('led_cons_00000000000003', 'pk_cons_03', 'shared_unallocated', 'packaging_expense', 'pkg_1', 'operating_expense', 'decrease', -4500, 'TJS', 'original', 0, 'ev_fin_cons_000000000001', 'owner:akbarshoh', ?, 1, 'op_cons_00000003'),
           ('led_cons_00000000000004', 'pk_cons_04', 'shared_unallocated', 'bank_receipt', 'ord_1', 'cash', 'increase', 25500, 'TJS', 'original', 1, 'ev_fin_cons_000000000001', 'owner:akbarshoh', ?, 1, 'op_cons_00000004')`,
      ).bind(nowIso, nowIso, nowIso, nowIso),
    ]);

    const savedTime = await saveOwnerWorkTime(db, owner, nextKey(), {
      week_monday: weekMonday,
      expected_version: 0,
      worked_minutes: 150,
      hourly_value_tjs_minor: 6000,
    });
    expect(savedTime.outcome).toBe("ok");

    const env = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN });
    const res = await app.request(
      "/api/v1/owner/finance/shop-summary?days=30&channel=all&currency=TJS",
      { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      days: number;
      unverified_proof_count: number;
      shared_unallocated_cost_minor: number | null;
      owner_work_time: { weeks_recorded: number; worked_minutes: number; hours: number; time_cost_tjs_minor: number | null; is_cash_expense: boolean } | null;
      report: { recognizedRevenueMinor: number; recognizedCostMinor: number | null; netProfitMinor: number | null; cashBalanceMinor: number; partial: boolean };
    };
    expect(body.days).toBe(30);
    expect(body.unverified_proof_count).toBe(0);
    expect(body.shared_unallocated_cost_minor).toBe(4500);
    expect(body.report.recognizedRevenueMinor).toBe(50000);
    expect(body.report.recognizedCostMinor).toBe(24500);
    expect(body.report.netProfitMinor).toBe(25500);
    expect(body.report.cashBalanceMinor).toBe(25500);
    expect(body.report.partial).toBe(false);
    expect(body.owner_work_time).toEqual({
      weeks_recorded: 1,
      worked_minutes: 150,
      hours: 2.5,
      time_cost_tjs_minor: 15000,
      is_cash_expense: false,
    });
  });

  it("subtracts expense reversals cleanly instead of doubling recognized or shared costs", async () => {
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO evidence_objects
           (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key)
         VALUES ('ev_fin_rev_0000000000001', 'payment_receipt', 'owner', 'akbarshoh', 'image/webp', 120, ?, 'evidence/rev-1.webp', 'op_ev_rev_00000001')`,
      )
      .bind("b".repeat(64))
      .run();

    const posted = await postLedgerEntry(db, owner, {
      key: nextKey(),
      direction: "shared_unallocated",
      sourceKind: "operating_expense",
      sourceRef: "inv_mistake_1",
      category: "operating_expense",
      signedAmountMinor: 4500,
      currency: "TJS",
      evidenceRef: "ev_fin_rev_0000000000001",
      effectiveAt: nowIso,
    });
    expect(posted.outcome).toBe("applied");
    if (posted.outcome !== "applied") return;

    const reversed = await correctLedgerEntry(db, owner, {
      key: nextKey(),
      originalEntryId: posted.entryId,
      kind: "reversal",
      reason: "Duplicate invoice entry",
      evidenceRef: "ev_fin_rev_0000000000001",
      effectiveAt: nowIso,
    });
    expect(reversed.outcome).toBe("applied");

    const env = testEnvBindings({ SHOP_DB: db, SHOP_ORIGIN });
    const res = await app.request(
      "/api/v1/owner/finance/shop-summary?days=30&channel=all&currency=TJS",
      { headers: { Cookie: `${OWNER_COOKIE}=${ownerToken}` } },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      shared_unallocated_cost_minor: number | null;
      report: { recognizedCostMinor: number | null; netProfitMinor: number | null };
    };
    expect(body.shared_unallocated_cost_minor).toBe(0);
    expect(body.report.recognizedCostMinor).toBe(0);
    expect(body.report.netProfitMinor).toBe(0);
  });
});
