// Step 10.4. Shared pre-contract margin guard, verified FX, route/tariff
// costing, Salam fixed delivered total, separated Custom components, and
// post-formation exposure reconciliation tests (PLAN S01.04, S09.02b).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { assignLocalityCoverage, createCarrierService, createLocality } from "../src/carriers";
import { updateFinanceSettings } from "../src/finance/capacity";
import { postLedgerEntry } from "../src/finance/ledger";
import {
  concludeSalamQuote,
  evaluateCustomQuote,
  evaluateSalamQuote,
  reconcileConcludedSalamExposure,
  reconcileCustomActualExpense,
  recordVerifiedFxRate,
} from "../src/pricing/quote";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const NOW = new Date("2026-12-19T10:00:00.000Z");
const OBSERVED_AT = "2026-12-19T08:00:00.000Z";
const EXPIRES_AT = "2026-12-20T08:00:00.000Z";

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind(id, "d".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

async function seedOwnerBudgetAndFx(): Promise<{
  dushanbeId: string;
  uncoveredId: string;
  carrierId: string;
  evFx: string;
  evSource: string;
}> {
  const evFx = await seedEvidence("fx");
  const evCarrier = await seedEvidence("carrier");
  const evSource = await seedEvidence("src");
  const evCap = await seedEvidence("cap");

  // Seed owner discretionary liquidity (B = 100,000 TJS minor)
  const capRes = await postLedgerEntry(db, owner, {
    key: key("cap_in"),
    direction: "shared_unallocated",
    sourceKind: "bank_receipt",
    sourceRef: "bank_seed_001",
    category: "cash",
    signedAmountMinor: 100_000,
    currency: "TJS",
    isCashMovement: true,
    effectiveAt: OBSERVED_AT,
    evidenceRef: evCap,
  });
  expect(capRes.outcome).toBe("applied");

  const settingsRes = await updateFinanceSettings(db, owner, {
    key: key("fin"),
    expectedVersion: 0,
    budgetTjsMinor: 100_000,
    protectedReserveTjsMinor: 20_000,
    minMarginBps: 2000,
    targetMarginBps: 3000,
    effectiveAt: OBSERVED_AT,
  });
  expect(settingsRes.outcome).toBe("applied");

  const fxRes = await recordVerifiedFxRate(db, owner, {
    requestId: key("fx_cny"),
    baseCurrency: "CNY",
    rateMicros: 1_500_000, // 1.50 TJS per 1 CNY
    sourceName: "nbt_official",
    evidenceRef: evFx,
    observedAt: OBSERVED_AT,
    expiresAt: EXPIRES_AT,
  });
  expect(fxRes.outcome).toBe("ok");

  const locD = await createLocality(db, owner, {
    key: key("loc_d"),
    code: "dushanbe",
    nameTj: "Душанбе",
    nameRu: "Душанбе",
    regionType: "city",
  });
  expect(locD.outcome).toBe("applied");
  if (locD.outcome !== "applied") throw new Error("expected locality");
  const dushanbeId = locD.id;

  const locU = await createLocality(db, owner, {
    key: key("loc_u"),
    code: "khorog",
    nameTj: "Хоруғ",
    nameRu: "Хорог",
    regionType: "city",
  });
  expect(locU.outcome).toBe("applied");
  if (locU.outcome !== "applied") throw new Error("expected uncovered locality");
  const uncoveredId = locU.id;

  const car = await createCarrierService(db, owner, {
    key: key("car1"),
    providerCode: "silk_cargo",
    providerName: "Silk Cargo",
    serviceMode: "ordinary",
    priority: 10,
    status: "active",
    billingBasis: "weight_kg",
    tariffRateMinor: 2000, // 20.00 TJS per kg
    tariffCurrency: "TJS",
    minChargeMinor: 1500, // 15.00 TJS minimum
    etaMinDays: 10,
    etaMaxDays: 14,
    pickupWarehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    pickupContact: "+992900000001",
    supportsLastMile: true,
    freeStorageDays: 5,
    paidStorageDays: 14,
    evidenceRef: evCarrier,
  });
  expect(car.outcome).toBe("applied");
  if (car.outcome !== "applied") throw new Error("expected carrier");
  const carrierId = car.id;

  const cov = await assignLocalityCoverage(db, owner, {
    key: key("cov1"),
    carrierServiceId: carrierId,
    localityId: dushanbeId,
    pickupPointName: "Анбори Душанбе",
    pickupPointAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    active: true,
  });
  expect(cov.outcome).toBe("applied");

  return { dushanbeId, uncoveredId, carrierId, evFx, evSource };
}

beforeEach(async () => {
  seq = 0;
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  const ownerTok = await issueCredential(db, {
    kind: "owner",
    ref: "akbarshoh",
    ttlSeconds: 3600 * 24,
    scopes: [],
  });
  const agentTok = await issueCredential(db, {
    kind: "agent",
    ref: "ops_bot",
    ttlSeconds: 3600 * 24,
    scopes: ["catalog.write"],
  });
  const resolvedOwner = await resolveCredential(db, ownerTok.token);
  const resolvedAgent = await resolveCredential(db, agentTok.token);
  if (!resolvedOwner || !resolvedAgent) throw new Error("Failed to resolve test credentials");
  owner = resolvedOwner;
  agent = resolvedAgent;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 10.4 shared pre-contract margin guard and post-formation reconciliation", () => {
  it("quotes Salam fixed delivered total using normally payable 12 CNY (ignoring 11 CNY coupon) and enforces margin floor", async () => {
    const { dushanbeId, evSource } = await seedOwnerBudgetAndFx();

    const quote = await evaluateSalamQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_001",
        unitCostMinor: 1200, // 12.00 CNY normal payable -> 1800 diram (18.00 TJS) at 1.50
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
        observedCouponUnitMinor: 1100, // 11.00 CNY temporary coupon — informational only
      },
      localityId: dushanbeId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 }, // 2000 diram (20.00 TJS)
      packagingTjsMinor: 200,
      paymentAndPlatformFeesTjsMinor: 300,
      now: NOW,
    });

    expect(quote.outcome).toBe("quoted");
    if (quote.outcome !== "quoted") return;

    // Cost: 1800 (12 CNY * 1.50) + 2000 (freight) + 200 (pack) + 300 (fees) = 4300 diram
    expect(quote.breakdown.source_cost_original_minor).toBe(1200);
    expect(quote.breakdown.source_cost_tjs_minor).toBe(1800);
    expect(quote.breakdown.observed_coupon_price_minor).toBe(1100);
    expect(quote.breakdown.mandatory_freight_tjs_minor).toBe(2000);
    expect(quote.breakdown.total_cost_tjs_minor).toBe(4300);
    // At 30% target margin: ceil(4300 * 10000 / 7000) = 6143 -> rounded up to 6200 diram (62.00 TJS)
    expect(quote.fixed_delivered_total_tjs_minor).toBe(6200);
    expect(quote.breakdown.margin_bps).toBeGreaterThanOrEqual(3000);
    expect(quote.optional_last_mile_policy).toBe("carrier_direct_excluded_from_fixed_total");

    // Proposing a price below 20% min margin (e.g., 5000 -> (5000-4300)/5000 = 1400 bps < 2000) blocks
    const belowFloor = await evaluateSalamQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_001",
        unitCostMinor: 1200,
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
      },
      localityId: dushanbeId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 },
      packagingTjsMinor: 200,
      paymentAndPlatformFeesTjsMinor: 300,
      proposedDeliveredTotalTjsMinor: 5000,
      now: NOW,
    });
    expect(belowFloor.outcome).toBe("blocked");
    if (belowFloor.outcome === "blocked") {
      expect(belowFloor.reasons).toContain("below_min_margin");
      expect(belowFloor.computed_margin_bps).toBe(1400);
    }
  });

  it("blocks a fixed Salam offer on missing tariff, expired FX, discounted-only cost, or non-owner FX write", async () => {
    const { dushanbeId, uncoveredId, evSource, evFx } = await seedOwnerBudgetAndFx();

    // Non-owner cannot record FX rates
    const deniedFx = await recordVerifiedFxRate(db, agent, {
      requestId: key("fx_denied"),
      baseCurrency: "USD",
      rateMicros: 10_900_000,
      sourceName: "nbt_official",
      evidenceRef: evFx,
      observedAt: OBSERVED_AT,
      expiresAt: EXPIRES_AT,
    });
    expect(deniedFx).toEqual({ outcome: "denied", reason: "owner_only" });

    // Missing tariff / uncovered locality blocks fixed offer
    const noTariff = await evaluateSalamQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_002",
        unitCostMinor: 1200,
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
      },
      localityId: uncoveredId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 },
      now: NOW,
    });
    expect(noTariff.outcome).toBe("blocked");
    if (noTariff.outcome === "blocked") {
      expect(noTariff.reasons).toContain("missing_route_or_tariff");
    }

    // Expired FX blocks
    const expiredFx = await evaluateSalamQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_002",
        unitCostMinor: 1200,
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: "2026-12-25T08:00:00.000Z",
      },
      localityId: dushanbeId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 },
      now: new Date("2026-12-21T10:00:00.000Z"), // past FX expiresAt
    });
    expect(expiredFx.outcome).toBe("blocked");
    if (expiredFx.outcome === "blocked") {
      expect(expiredFx.reasons).toContain("missing_or_expired_fx");
    }

    // Discounted-only price basis blocks
    const discountedOnly = await evaluateSalamQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_002",
        unitCostMinor: 1100,
        quantity: 1,
        currency: "CNY",
        priceBasis: "discounted_only",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
      },
      localityId: dushanbeId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 },
      now: NOW,
    });
    expect(discountedOnly.outcome).toBe("blocked");
    if (discountedOnly.outcome === "blocked") {
      expect(discountedOnly.reasons).toContain("unverified_or_discounted_source_cost");
    }
  });

  it("keeps concluded Salam price immutable when FX/freight rise — changes seller exposure only, never issues revised debt", async () => {
    const { dushanbeId, evSource } = await seedOwnerBudgetAndFx();

    const quote = await evaluateSalamQuote(db, {
      quantity: 2,
      explicitSourceCost: {
        sourceRef: "src_1688_exact_003",
        unitCostMinor: 1200, // 2 * 12 CNY = 24 CNY -> 3600 diram at 1.50
        quantity: 2,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
      },
      localityId: dushanbeId,
      serviceMode: "ordinary",
      parcel: { weightKg: 1.0 }, // 2000 diram
      packagingTjsMinor: 200,
      paymentAndPlatformFeesTjsMinor: 200,
      now: NOW,
    });
    expect(quote.outcome).toBe("quoted");
    if (quote.outcome !== "quoted") return;

    const concluded = await concludeSalamQuote(db, owner, {
      requestId: key("conclude_1"),
      orderRef: "ord_salam_001",
      skuId: "sku_test_0000000000000000000001",
      quantity: 2,
      quote,
      concludedAt: NOW.toISOString(),
    });
    expect(concluded.outcome).toBe("ok");

    // DB trigger prevents repricing or deleting a concluded Salam order
    await expect(
      db
        .prepare("UPDATE concluded_salam_quotes SET fixed_delivered_total_tjs_minor = 99999 WHERE order_ref = 'ord_salam_001'")
        .run(),
    ).rejects.toThrow(/immutable/i);

    // Post-formation severe FX rise (1.50 -> 2.80) + freight rise (2000 -> 3000)
    // Actual source = 2400 * 2.80 = 6720; total actual = 6720 + 3000 + 200 + 200 = 10120 > fixed total (8600)
    const rise = await reconcileConcludedSalamExposure(db, {
      orderRef: "ord_salam_001",
      actualSourceCostOriginalMinor: 2400,
      actualSourceCurrency: "CNY",
      actualFxRateMicros: 2_800_000,
      actualMandatoryFreightTjsMinor: 3000,
      actualPackagingTjsMinor: 200,
      actualFeesTjsMinor: 200,
    });
    expect(rise.outcome).toBe("ok");
    if (rise.outcome !== "ok") return;

    expect(rise.customer_fixed_total_tjs_minor).toBe(quote.fixed_delivered_total_tjs_minor);
    expect(rise.revised_debt_tjs_minor).toBe(0);
    expect(rise.repriced).toBe(false);
    expect(rise.auto_cancelled).toBe(false);
    expect(rise.negative_margin).toBe(true);
    expect(rise.actual_contribution_tjs_minor).toBeLessThan(0);
    expect(rise.seller_exposure_delta_tjs_minor).toBeGreaterThan(0);

    // Cheaper actual purchase (11 CNY/unit = 2200 fen at 1.50 = 3300 diram) reflects seller saving without repricing
    const cheaper = await reconcileConcludedSalamExposure(db, {
      orderRef: "ord_salam_001",
      actualSourceCostOriginalMinor: 2200,
      actualSourceCurrency: "CNY",
      actualFxRateMicros: 1_500_000,
      actualMandatoryFreightTjsMinor: 2000,
      actualPackagingTjsMinor: 200,
      actualFeesTjsMinor: 200,
    });
    expect(cheaper.outcome).toBe("ok");
    if (cheaper.outcome !== "ok") return;

    expect(cheaper.customer_fixed_total_tjs_minor).toBe(quote.fixed_delivered_total_tjs_minor);
    expect(cheaper.revised_debt_tjs_minor).toBe(0);
    expect(cheaper.actual_contribution_tjs_minor).toBeGreaterThan(quote.breakdown.contribution_tjs_minor);
  });

  it("separates authorized Custom components with zero hidden spread, allows zero owner capacity when pre-funded, and returns unused principal", async () => {
    // Do NOT configure owner budget/reserve -> owner available discretionary capacity is 0
    const evFx = await seedEvidence("fx_custom");
    const evSource = await seedEvidence("src_custom");

    await recordVerifiedFxRate(db, owner, {
      requestId: key("fx_cny_custom"),
      baseCurrency: "CNY",
      rateMicros: 1_500_000,
      sourceName: "nbt_official",
      evidenceRef: evFx,
      observedAt: OBSERVED_AT,
      expiresAt: EXPIRES_AT,
    });

    // Required: 12 CNY * 1.50 = 1800 principal + 0 carrier_direct freight + 500 agency fee = 2300 TJS minor
    const insufficient = await evaluateCustomQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_custom_001",
        unitCostMinor: 1200,
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
        observedCouponUnitMinor: 1100,
      },
      freightPaymentMode: "carrier_direct",
      agreedAgencyFeeTjsMinor: 500,
      customerPreFundedTjsMinor: 1500, // short by 800
      now: NOW,
    });
    expect(insufficient.outcome).toBe("blocked");
    if (insufficient.outcome === "blocked") {
      expect(insufficient.reasons).toContain("no_shop_advance_for_custom");
    }

    // Fully pre-funded Custom succeeds even though owner capacity = 0
    const customOk = await evaluateCustomQuote(db, {
      quantity: 1,
      explicitSourceCost: {
        sourceRef: "src_custom_001",
        unitCostMinor: 1200,
        quantity: 1,
        currency: "CNY",
        priceBasis: "normal_payable",
        evidenceRef: evSource,
        observedAt: OBSERVED_AT,
        expiresAt: EXPIRES_AT,
        observedCouponUnitMinor: 1100,
      },
      freightPaymentMode: "carrier_direct",
      agreedAgencyFeeTjsMinor: 500,
      customerPreFundedTjsMinor: 2300,
      now: NOW,
    });
    expect(customOk.outcome).toBe("quoted");
    if (customOk.outcome !== "quoted") return;

    expect(customOk.components.authorized_purchase_principal_tjs_minor).toBe(1800);
    expect(customOk.components.authorized_freight_deposit_tjs_minor).toBe(0);
    expect(customOk.components.agreed_agency_fee_tjs_minor).toBe(500);
    expect(customOk.components.agency_fee_milestone).toBe("verified_purchase");
    expect(customOk.funding.shop_advance_allowed).toBe(false);
    expect(customOk.funding.unused_principal_policy).toBe("return_to_customer_zero_hidden_spread");

    // Actual purchase was 11 CNY (1650 diram) vs 1800 authorized -> return 150 diram unused principal, 0 hidden spread
    const settled = reconcileCustomActualExpense({
      authorizedPrincipalTjsMinor: 1800,
      actualAuthorizedExpenseTjsMinor: 1650,
      agreedAgencyFeeTjsMinor: 500,
      purchaseVerified: true,
    });
    expect(settled.outcome).toBe("settled_within_authorization");
    if (settled.outcome === "settled_within_authorization") {
      expect(settled.unused_principal_to_return_tjs_minor).toBe(150);
      expect(settled.hidden_spread_tjs_minor).toBe(0);
      expect(settled.agency_fee_earned_tjs_minor).toBe(500);
    }

    // Actual expense exceeding authorized principal blocks & requires renewed consent/funding
    const exceeded = reconcileCustomActualExpense({
      authorizedPrincipalTjsMinor: 1800,
      actualAuthorizedExpenseTjsMinor: 2100,
      agreedAgencyFeeTjsMinor: 500,
      purchaseVerified: false,
    });
    expect(exceeded).toEqual({
      outcome: "blocked_exceeds_authorization",
      authorized_principal_tjs_minor: 1800,
      actual_authorized_expense_tjs_minor: 2100,
      shortfall_tjs_minor: 300,
      shop_advance_allowed: false,
      requires_renewed_consent_and_funding: true,
    });
  });
});
