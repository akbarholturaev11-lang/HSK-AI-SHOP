import {readFunnelSources} from "../../src/analytics/funnel-sources";
import { app } from "../../src/index";
import { OWNER_COOKIE } from "../../src/routes/operator-auth";
import { issueCredential } from "../../src/auth/credentials";
import { resolvePublicLink } from "../../src/links/service";
import { testEnvBindings } from "../helpers";
import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bindOrderAcquisition, recordCanonicalEvent, rebuildPeriodAggregate, type ShopCommerceMetrics } from "../../src/analytics";
import { queryWindowMetrics } from "../../src/reports/experiments";
import { evaluateApprovedRevisionExperiment, shopCampaignOutcomes } from "../../src/reports";
import { applyMigrations, localD1, seedOperators } from "../helpers";

let mf: Miniflare;
let db: D1Database;

const NOW = new Date("2026-12-19T12:00:00.000Z");
const BASE_START = "2026-12-01T00:00:00.000Z";
const BASE_END = "2026-12-08T00:00:00.000Z";
const VAR_START = "2026-12-08T00:00:00.000Z";
const VAR_END = "2026-12-15T00:00:00.000Z";

async function seedApprovedMaterial(materialId: string): Promise<void> {
  for (const version of [1, 2]) {
    await db
      .prepare(
        `INSERT INTO marketing_materials (
          id, creative_key, version, locale, headline, body_copy, media_refs,
          state, created_by, created_at, updated_at, revision
        ) VALUES (
          ?, 'hsk1_kit_post', ?, 'tg',
          'Маҷмӯи омӯзишии HSK 1',
          'Китоби дарсӣ ва дафтари машқ барои оғози омӯзиши забони чинӣ.',
          '[]', 'READY', 'owner:op_owner', ?, ?, 2
        )`,
      )
      .bind(version === 1 ? materialId + "_a" : materialId, version, BASE_START, BASE_START)
      .run();
  }
}

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
});

afterEach(async () => {
  await mf.dispose();
});

describe("16.8 Evidence-led marketing iteration & phased growth experiments (S17.03d, S17.03i)", () => {
  it("rejects standalone free lead magnets, B2B education outreach, automatic spend, and unapproved cost", async () => {
    await seedApprovedMaterial("mat_hsk1_approved_01");

    const leadMagnet = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "standalone_lead_magnet",
      materialId: "mat_hsk1_approved_01",
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Launch a free standalone PDF lead magnet funnel.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(leadMagnet).toEqual({ ok: false, reason: "prohibited_standalone_lead_magnet" });

    const b2b = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "b2b_education_outreach",
      materialId: "mat_hsk1_approved_01",
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Start B2B outreach to local language schools.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(b2b).toEqual({ ok: false, reason: "deferred_b2b_outreach" });

    const autoSpend = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "approved_copy_revision",
      materialId: "mat_hsk1_approved_01",
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Auto-boost post spend when views grow.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      autoSpendRequested: true,
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(autoSpend).toEqual({ ok: false, reason: "automatic_spend_forbidden" });

    const unapprovedCost = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "approved_copy_revision",
      materialId: "mat_hsk1_approved_01",
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Test revised TJ headline with small print spend.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      baselineCostTjsMinor: 0,
      variantCostTjsMinor: 5000,
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(unapprovedCost).toEqual({ ok: false, reason: "owner_approval_required_for_cost" });
  });

  it("never lets unsupported reach or external clicks justify a sale, and reverts when views rise while contribution falls", async () => {
    const matId = "mat_hsk1_approved_02";
    await seedApprovedMaterial(matId);

    // Scenario A: Only views and external clicks, zero verified sales -> unknown_insufficient_evidence
    await recordCanonicalEvent(db, {
      eventKind: "product_view",
      cohortDomain: "shop_commerce",
      surface: "instagram",
      direction: "educational_books",
      dedupeScope: "campaign",
      dedupeKey: "cmp_mat2_view_01",
      materialId: matId,
      observedAt: "2026-12-09T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "external_click",
      cohortDomain: "shop_commerce",
      surface: "laklak_external",
      direction: "laklak_local",
      dedupeScope: "campaign",
      dedupeKey: "cmp_mat2_ext_01",
      materialId: matId,
      observedAt: "2026-12-09T10:05:00.000Z",
    });

    const clicksOnly = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "approved_copy_revision",
      materialId: matId,
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Clarify HSK 1 workbook inclusion in TJ copy.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(clicksOnly.ok).toBe(true);
    if (clicksOnly.ok) {
      expect(clicksOnly.experiment.outcomeStatus).toBe("unknown_insufficient_evidence");
      expect(clicksOnly.experiment.variant.externalClicks).toBe(1);
      expect(clicksOnly.experiment.variant.verifiedSales).toBe(0);
      expect(clicksOnly.experiment.autoSpendApplied).toBe(false);
    }

    // Scenario B: Baseline has 1 verified sale (150 TJS), variant has MORE views (2) but LOWER net contribution after bounded cost -> revert
    await recordCanonicalEvent(db, {
      eventKind: "product_view",
      cohortDomain: "shop_commerce",
      surface: "instagram",
      direction: "educational_books",
      dedupeScope: "campaign",
      dedupeKey: "cmp_mat2_base_view_01",
      materialId: matId + "_a",
      observedAt: "2026-12-02T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat2_base_01",
      orderRef: "order_sale_mat2_base_01",
      materialId: matId + "_a",
      amountTjsMinor: 15000,
      observedAt: "2026-12-02T11:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "product_view",
      cohortDomain: "shop_commerce",
      surface: "instagram",
      direction: "educational_books",
      dedupeScope: "campaign",
      dedupeKey: "cmp_mat2_view_02",
      materialId: matId,
      observedAt: "2026-12-10T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat2_var_01",
      orderRef: "order_sale_mat2_var_01",
      materialId: matId,
      amountTjsMinor: 15000,
      observedAt: "2026-12-10T11:00:00.000Z",
    });

    const viewsUpContribDown = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "approved_copy_revision",
      materialId: matId,
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Test paid print card variant with approved 40 TJS budget.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      baselineCostTjsMinor: 0,
      variantCostTjsMinor: 4000,
      ownerApprovalRef: "approval_owner_2026_12_08",
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(viewsUpContribDown.ok).toBe(true);
    if (viewsUpContribDown.ok) {
      expect(viewsUpContribDown.experiment.variant.views).toBeGreaterThan(
        viewsUpContribDown.experiment.baseline.views,
      );
      const baseline = viewsUpContribDown.experiment.baseline.netContributionTjsMinor;
      expect(baseline).toBe(15000);
      if (baseline === null) throw new Error("Missing baseline");
      expect(viewsUpContribDown.experiment.variant.netContributionTjsMinor).toBeLessThan(baseline);
      expect(viewsUpContribDown.experiment.outcomeStatus).toBe("revert");
      expect(viewsUpContribDown.experiment.autoSpendApplied).toBe(false);
    }
  });

  it("retains an approved revision when verified contract sales and bounded net contribution genuinely improve", async () => {
    const matId = "mat_hsk1_approved_03";
    await seedApprovedMaterial(matId);

    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat3_base_01",
      orderRef: "order_sale_mat3_base_01",
      materialId: matId + "_a",
      amountTjsMinor: 12000,
      observedAt: "2026-12-03T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat3_var_01",
      orderRef: "order_sale_mat3_var_01",
      materialId: matId,
      amountTjsMinor: 12000,
      observedAt: "2026-12-10T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat3_var_02",
      orderRef: "order_sale_mat3_var_02",
      materialId: matId,
      amountTjsMinor: 12000,
      observedAt: "2026-12-11T10:00:00.000Z",
    });

    const improved = await evaluateApprovedRevisionExperiment(db, {
      experimentKind: "relevant_kit_offer",
      materialId: matId,
      baselineRevision: 1,
      variantRevision: 2,
      hypothesis: "Bundle HSK 1 textbook with workbook in approved TJ/RU copy.",
      baselineStart: BASE_START,
      baselineEnd: BASE_END,
      variantStart: VAR_START,
      variantEnd: VAR_END,
      baselineCostTjsMinor: 0,
      variantCostTjsMinor: 2000,
      ownerApprovalRef: "approval_owner_2026_12_08_b",
      actor: "owner:op_owner",
      now: NOW,
    });
    expect(improved.ok).toBe(true);
    if (improved.ok) {
      expect(improved.experiment.outcomeStatus).toBe("retain");
      expect(improved.experiment.variant.verifiedSales).toBe(2);
      expect(improved.experiment.variant.netContributionTjsMinor).toBe(22000);
      expect(improved.experiment.baseline.netContributionTjsMinor).toBe(12000);
      expect(improved.experiment.nextAdjustment.length).toBeGreaterThan(10);
    }
  });
});

it("separates concurrent versions and recognizes agency fees, partial returns and late corrections", async () => {
  const id = "mat_fee_review";
  await seedApprovedMaterial(id);
  const base = {
    cohortDomain: "shop_commerce", surface: "web", direction: "china_agency",
    dedupeScope: "actual_sale", materialId: id, orderRef: "agency_contract_one",
    observedAt: "2026-12-09T12:00:00.000Z",
  } as const;
  const sale = { ...base, eventKind: "valid_contract_sale", dedupeKey: "agency_sale_one",
    amountTjsMinor: 50000, agencyFeeTjsMinor: 3500 } as const;
  const writes = await Promise.all([recordCanonicalEvent(db, sale), recordCanonicalEvent(db, sale)]);
  expect(writes.filter(w => w.outcome === "duplicate")).toHaveLength(1);
  await recordCanonicalEvent(db, { ...sale, materialId: id + "_a", orderRef: "local_contract_two",
    direction: "laklak_local", dedupeKey: "local_sale_two", amountTjsMinor: 8700, agencyFeeTjsMinor: null });
  for (const eventKind of ["visit", "product_view", "request_created", "quote_issued", "funds_received", "fulfilled"] as const) {
    await recordCanonicalEvent(db, { ...base, eventKind, dedupeScope: "source", dedupeKey: "agency_step_" + eventKind });
  }
  const refund = { ...base, eventKind: "refunded", dedupeKey: "agency_refund_one", amountTjsMinor: 20000,
    agencyFeeTjsMinor: 0, observedAt: "2026-12-10T12:00:00.000Z" } as const;
  await recordCanonicalEvent(db, refund);
  const read = (asOf: string, cost: number | null) => queryWindowMetrics(db, id, VAR_START, VAR_END, cost, asOf);
  expect(await read(VAR_END, 4000)).toMatchObject({
    visits: 1, views: 1, requests: 1, verifiedSales: 1, refunds: 1, verifiedRevenueTjsMinor: 3500,
    returnedTjsMinor: 0, netContributionTjsMinor: -500,
  });
  expect((await read(VAR_END, null)).netContributionTjsMinor).toBeNull();
  expect((await queryWindowMetrics(db, id + "_a", VAR_START, VAR_END, 0, VAR_END)).verifiedRevenueTjsMinor).toBe(8700);
  await recordCanonicalEvent(db, { ...refund, dedupeKey: "agency_refund_two", amountTjsMinor: 2500,
    agencyFeeTjsMinor: 500, observedAt: "2026-12-16T00:00:00.000Z" });
  expect((await read(NOW.toISOString(), 4000)).netContributionTjsMinor).toBe(-1000);
  expect((await read(VAR_END, 4000)).netContributionTjsMinor).toBe(-500);
  const total = await rebuildPeriodAggregate(db, { grain: "weekly", periodKey: "2026-W50",
    periodStart: VAR_START, periodEnd: NOW.toISOString(), cohortDomain: "shop_commerce", now: NOW });
  const metrics = total.metrics as ShopCommerceMetrics;
  expect(metrics.netRecognizedRevenueTjsMinor).toBe(11700);
  expect(metrics.netVerifiedSalesCount).toBe(2);
  await recordCanonicalEvent(db, { ...refund, dedupeKey: "agency_refund_unknown", agencyFeeTjsMinor: null });
  expect((await read(NOW.toISOString(), 4000)).netContributionTjsMinor).toBeNull();
});

it("attributes simultaneous campaigns by immutable published link, never by shared link or conflicting material", async () => {
  const id = "mat_ab_link";
  await seedApprovedMaterial(id);
  for (const [material, link] of [[id, "lnk_new"], [id + "_a", "lnk_old"]] as const) {
    await db.prepare("INSERT INTO public_links(id,slug,target_kind,destination,created_by) VALUES(?,?,'catalog','/catalog','test')")
      .bind(link, link.slice(4)).run();
    await db.prepare("UPDATE marketing_materials SET state='PUBLISHED', public_link_id=? WHERE id=?")
      .bind(link, material).run();
  }
  const fact = { cohortDomain: "shop_commerce", surface: "web", eventKind: "product_view",
    dedupeScope: "source", publicLinkId: "lnk_new", observedAt: "2026-12-10T12:00:00.000Z" } as const;
  await recordCanonicalEvent(db, { ...fact, dedupeKey: "attributed_view" });
  await recordCanonicalEvent(db, { ...fact, dedupeKey: "conflicting_view", materialId: id + "_a" });
  const read = (material: string) => queryWindowMetrics(db, material, VAR_START, VAR_END, 0, VAR_END);
  expect((await read(id)).views).toBe(1);
  expect((await read(id + "_a")).views).toBe(0);
  await db.prepare(`INSERT INTO marketing_materials
      (id, creative_key, version, locale, headline, body_copy, public_link_id, state, created_by, created_at, updated_at)
      VALUES ('mat_shared', 'other', 1, 'tg', 'Shared', 'Test', 'lnk_new', 'PUBLISHED', 'test', ?, ?)`)
    .bind(BASE_START, BASE_START).run();
  expect((await read(id)).views).toBe(0);
});

it("exports only reconciled campaign totals from the existing approved variant and never exposes order data", async () => {
  const id = "mat_campaign";
  await seedApprovedMaterial(id);
  await db.prepare(`INSERT INTO public_links(id,slug,target_kind,destination,campaign_ref,created_by,created_at)
    VALUES('lnk_fixture','fixture','catalog','/catalog','recall-a','test',?)`).bind(BASE_START).run();
  await db.prepare("UPDATE marketing_materials SET state='PUBLISHED', public_link_id='lnk_fixture' WHERE id=?").bind(id).run();
  await db.prepare(`INSERT INTO social_destinations(id,platform,provider,handle,external_account_ref,created_by)
    VALUES('dst_fixture','instagram','zernio','test','synthetic-account','test')`).run();
  const event = { cohortDomain: "shop_commerce", surface: "web", direction: "china_agency",
    dedupeScope: "actual_sale", materialId: id, orderRef: "protected_order", observedAt: "2026-12-10T11:00:00.000Z" } as const;
  await recordCanonicalEvent(db, { ...event, eventKind: "request_created", dedupeKey: "fixture_request" });
  await recordCanonicalEvent(db, { ...event, eventKind: "valid_contract_sale", dedupeKey: "fixture_sale",
    amountTjsMinor: 90000, agencyFeeTjsMinor: 4000 });
  await recordCanonicalEvent(db, { ...event, eventKind: "refunded", dedupeKey: "fixture_refund",
    observedAt: "2026-12-16T12:00:00.000Z", amountTjsMinor: 4000, agencyFeeTjsMinor: 500 });
  const evaluation = await evaluateApprovedRevisionExperiment(db, {
    experimentKind: "approved_copy_revision", materialId: id, baselineRevision: 1, variantRevision: 2,
    hypothesis: "Fixture for approved variant and late refund", baselineStart: BASE_START, baselineEnd: BASE_END,
    variantStart: VAR_START, variantEnd: VAR_END, ownerApprovalRef: "test-bound", variantCostTjsMinor: 4000,
    actor: "owner:op_owner", now: NOW,
  });
  if (!evaluation.ok) throw Error(evaluation.reason);
  const read = () => shopCampaignOutcomes(db, evaluation.experiment.id);
  expect(await read()).toBeNull();
  await db.prepare(`INSERT INTO marketing_publications(id,material_id,destination_id,channel,state,zernio_receipt_ref,
    published_at,created_by,created_at,updated_at,last_operation_key)
    VALUES('mpub_fixture',?,'dst_fixture','instagram','PUBLISHED','protected_receipt',?,'test',?,?,'fixture_key')`)
    .bind(id, VAR_START, VAR_START, VAR_START).run();
  expect(await read()).toMatchObject({ complete: false, counts: { sales: null, costMinor: null } });
  await rebuildPeriodAggregate(db, { grain: "weekly", periodKey: "2026-W50", periodStart: VAR_START, periodEnd: VAR_END,
    cohortDomain: "shop_commerce", now: NOW, sourceCoverage: { shopCanonicalEventsAvailable: true, laklakVerifiedSalesAvailable: true } });
  const output = await read();
  const token = await issueCredential(db,{kind:"owner",ref:"op_owner",ttlSeconds:3600});
  const url="/api/v1/owner/reports/campaign-outcomes/"+evaluation.experiment.id;
  const env=testEnvBindings({SHOP_DB:db});
  expect((await app.request(url,{},env)).status).toBe(401);
  const http=await app.request(url,{headers:{Cookie:OWNER_COOKIE+"="+token.token}},env);
  expect(http.status).toBe(200);
  expect(http.headers.get("Cache-Control")).toBe("no-store");
  expect(await http.json()).toEqual(output);
  expect(output).toEqual({ version: 1, product: "shop", revision: 2, level: "campaign", campaign: "recall-a", source: null,
    from: VAR_START, until: VAR_END, asOf: NOW.toISOString(), complete: true,
    counts: { requests: 1, convertedRequests: null, sales: 1, refunds: 1, revenueMinor: 4000, returnedMinor: 500, costMinor: 4000 } });
  expect(JSON.stringify(output)).not.toMatch(/protected|mat_campaign|lnk_fixture|owner/);
  await recordCanonicalEvent(db, { ...event, eventKind: "refunded", dedupeKey: "other_refund", agencyFeeTjsMinor: 100 });
  expect(await read()).toMatchObject({ complete: false, counts: { revenueMinor: null } });
  await db.prepare("UPDATE public_links SET revision=2 WHERE id='lnk_fixture'").run();
  expect(await read()).toBeNull();
});


it("projects real short-link and QR visits once through the existing resolver without granting a sale", async () => {
  const id="mat_source_resolver";
  await seedApprovedMaterial(id);
  await db.prepare(`INSERT INTO public_links(id,slug,target_kind,destination,campaign_ref,created_by,created_at)
    VALUES('lnk_realsource','source-fixture','catalog','/catalog','recall-a','test',?)`).bind(BASE_START).run();
  await db.prepare("UPDATE marketing_materials SET state='PUBLISHED',public_link_id='lnk_realsource' WHERE id=?").bind(id).run();
  const now=new Date("2026-12-10T12:00:00.000Z");
  await Promise.all([1,2].map(()=>resolvePublicLink(db,"source-fixture",{eventKind:"short_visit",dedupeInput:"synthetic-visitor",now})));
  await resolvePublicLink(db,"source-fixture",{eventKind:"qr_scan",dedupeInput:"synthetic-visitor",now});
  await recordCanonicalEvent(db,{eventKind:"valid_contract_sale",cohortDomain:"shop_commerce",surface:"web",dedupeScope:"actual_sale",
    dedupeKey:"manual_fact_is_not_source",observedAt:now.toISOString()});
  const actual=await readFunnelSources(db,VAR_START,VAR_END);
  expect(await readFunnelSources(db,VAR_START.replace(".000Z","Z"),VAR_END.replace(".000Z","Z"))).toEqual(actual);
  expect(actual).toMatchObject({level:"product",counts:{visits:1,qrScans:1,productViews:0,requests:0,quotes:0,checkouts:0,fundsReceipts:0,sales:0,fulfilled:0,refundTransfers:0},campaignConversion:null,missing:["visit-to-order-binding"]});
  const credential=await issueCredential(db,{kind:"owner",ref:"op_owner",ttlSeconds:3600});
  const endpoint="/api/v1/owner/analytics/funnel-sources?from="+VAR_START+"&until="+VAR_END;
  expect((await app.request(endpoint,{},testEnvBindings({SHOP_DB:db}))).status).toBe(401);
  const http=await app.request(endpoint,{headers:{Cookie:OWNER_COOKIE+"="+credential.token}},testEnvBindings({SHOP_DB:db}));
  expect(http.status).toBe(200);expect(await http.json()).toEqual(actual);
  const metrics=await queryWindowMetrics(db,id,VAR_START,VAR_END,null,VAR_END);
  expect(metrics).toMatchObject({visits:1,qrScans:1,requests:0,verifiedSales:0,netContributionTjsMinor:null});
  expect((await db.prepare("SELECT COUNT(*) n FROM public_link_events").first<{n:number}>())?.n).toBe(2);
  await db.prepare("UPDATE public_links SET state='PAUSED' WHERE id='lnk_realsource'").run();
  await resolvePublicLink(db,"source-fixture",{eventKind:"short_visit",dedupeInput:"another-visitor",now});
  expect((await queryWindowMetrics(db,id,VAR_START,VAR_END,null,VAR_END)).visits).toBe(1);
});

it("records verified deduplicated non-bot product views from the public product route without storing raw PII", async () => {
  const productId = "prd_pview_book_00000000001";
  const skuId = "sku_pview_book_00000000001";
  const nowIso = new Date().toISOString();
  await db.batch([
    db.prepare(
      `INSERT INTO products (
        id, slug, title_tj, title_ru, scope, category_ids, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, 'hsk-2-pack', 'Китоби HSK 2', 'Учебник HSK 2', 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, 'seed-prd-pview')`,
    ).bind(productId, nowIso, nowIso),
    db.prepare(
      `INSERT INTO skus (
        id, product_id, variant_key, variant_attributes, pack_qty, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, 'pack=1', '{}', 1, 'ACTIVE', 'owner:op_owner', ?, ?, 1, 'seed-sku-pview')`,
    ).bind(skuId, productId, nowIso, nowIso),
  ]);
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(p: Promise<unknown>) { pending.push(p); },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  const env = testEnvBindings({ SHOP_DB: db });
  const browser = {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    "CF-Connecting-IP": "198.51.100.42",
    "Accept-Language": "tg,ru;q=0.8",
  };
  const getProduct = async (headers: Record<string, string>, query = "") => {
    const res = await app.request(`http://localhost:5173/api/v1/catalog/products/hsk-2-pack${query}`, { headers }, env, ctx);
    await Promise.all(pending.splice(0));
    return res;
  };

  // Bots, prefetch, missing User-Agent and parent surface never record storefront product views.
  expect((await getProduct({})).status).toBe(200);
  expect((await getProduct({ ...browser, "User-Agent": "Googlebot/2.1" })).status).toBe(200);
  expect((await getProduct({ ...browser, "Sec-Purpose": "prefetch" })).status).toBe(200);
  expect((await getProduct(browser, "?surface=parent")).status).toBe(200);

  // Real browser open records once; same visitor reloading the same day deduplicates to 1.
  expect((await getProduct(browser)).status).toBe(200);
  expect((await getProduct(browser)).status).toBe(200);
  // Second distinct visitor on the same day increments to 2.
  expect((await getProduct({ ...browser, "CF-Connecting-IP": "198.51.100.99" })).status).toBe(200);

  // Manual analytics events cannot forge reserved product-view: keys or inflate source productViews.
  const owner = await issueCredential(db, { kind: "owner", ref: "op_owner", ttlSeconds: 3600 });
  const forged = await app.request("http://localhost:5173/api/v1/owner/analytics/events", {
    method: "POST",
    headers: { Cookie: `${OWNER_COOKIE}=${owner.token}`, Origin: "http://localhost:5173", "Content-Type": "application/json" },
    body: JSON.stringify({
      event_kind: "product_view",
      cohort_domain: "shop_commerce",
      surface: "web",
      dedupe_scope: "source",
      dedupe_key: "product-view:forged_manual_key",
      product_id: productId,
    }),
  }, env);
  expect(forged.status).toBe(400);

  await recordCanonicalEvent(db, {
    eventKind: "product_view",
    cohortDomain: "shop_commerce",
    surface: "web",
    dedupeScope: "first_entry",
    dedupeKey: "manual_non_source_view_01",
    productId,
  });

  const windowStart = new Date(Date.now() - 60_000).toISOString();
  const windowEnd = new Date(Date.now() + 60_000).toISOString();
  const sources = await readFunnelSources(db, windowStart, windowEnd);
  expect(sources.counts.productViews).toBe(2);
  expect(sources.missing).toEqual(["visit-to-order-binding"]);

  // Zero raw IP or User-Agent stored in analytics_canonical_events.
  const rows = await db.prepare("SELECT dedupe_key, actor_hash FROM analytics_canonical_events WHERE event_kind = 'product_view'").all();
  const dumped = JSON.stringify(rows.results);
  expect(dumped).not.toContain("198.51.100.42");
  expect(dumped).not.toContain("Mozilla");
});

it("binds authenticated orders to active first-party public links and reports verified convertedRequests in campaign-outcomes", async () => {
  const matId = "mat_bound_conv";
  await seedApprovedMaterial(matId);
  await db
    .prepare(
      `INSERT INTO public_links (id, slug, target_kind, destination, source, medium, campaign_ref, created_by, created_at)
       VALUES ('lnk_bound_conv_0001', 'hsk-campaign-bind', 'catalog', '/catalog', 'instagram', 'bio_link', 'spring-bind', 'owner:op_owner', ?)`,
    )
    .bind(BASE_START)
    .run();
  await db
    .prepare("UPDATE marketing_materials SET state = 'PUBLISHED', public_link_id = 'lnk_bound_conv_0001' WHERE id = ?")
    .bind(matId)
    .run();
  await db
    .prepare(
      `INSERT INTO social_destinations (id, platform, provider, handle, external_account_ref, created_by)
       VALUES ('dst_bound_conv', 'instagram', 'zernio', '@hskai.shop', 'acc_bound', 'owner:op_owner')`,
    )
    .run();
  await db
    .prepare(
      `INSERT INTO marketing_publications
         (id, material_id, destination_id, channel, state, zernio_receipt_ref, published_at, created_by, created_at, updated_at, last_operation_key)
       VALUES ('mpub_bound_conv', ?, 'dst_bound_conv', 'instagram', 'PUBLISHED', 'zernio:rcpt_bound_1', ?, 'owner:op_owner', ?, ?, 'op_mpub_bound_1')`,
    )
    .bind(matId, VAR_START, VAR_START, VAR_START)
    .run();

  const orderAt = "2026-12-10T10:00:00.000Z";
  await db
    .prepare(
      `INSERT INTO customers (id, status)
       VALUES ('cust_bound_000000000001', 'active')`,
    )
    .run();
  await db
    .prepare(
      `INSERT INTO customer_notification_bindings
         (id, customer_id, channel, destination_key, evidence_kind, evidence_ref, evidence_hash, status, binding_revision, verified_at)
       VALUES ('nb_bound_000000000001', 'cust_bound_000000000001', 'telegram', 'tg:bound-1', 'telegram_private_chat', 'pair_bound_1', ?, 'active', 1, ?)`,
    )
    .bind("d".repeat(64), orderAt)
    .run();
  await db
    .prepare(
      `INSERT INTO orders
         (id, order_ref, customer_id, intent_key, intent_payload_hash, order_kind, contract_model,
          origin_host, notification_binding_id, notification_binding_revision, order_status,
          payment_state, procurement_state, logistics_state, currency, created_at, updated_at, revision, last_operation_key)
       VALUES ('ord_bound_0000000000001', 'HSK-BOUND-0001', 'cust_bound_000000000001', 'intent_bound_0001', ?,
               'custom_inquiry', 'wakalah_agency', 'browser', 'nb_bound_000000000001', 1, 'active',
               'verified_paid', 'purchased', 'received', 'TJS', ?, ?, 1, 'op_ord_bound_0001')`,
    )
    .bind("c".repeat(64), orderAt, orderAt)
    .run();

  const bound = await bindOrderAcquisition(db, {
    orderId: "ord_bound_0000000000001",
    orderRef: "HSK-BOUND-0001",
    linkSlug: "hsk-campaign-bind",
    observedAt: orderAt,
  });
  expect(bound).toMatchObject({
    outcome: "bound",
    publicLinkId: "lnk_bound_conv_0001",
    campaignRef: "spring-bind",
  });

  const repeat = await bindOrderAcquisition(db, {
    orderId: "ord_bound_0000000000001",
    orderRef: "HSK-BOUND-0001",
    linkSlug: "hsk-campaign-bind",
    observedAt: orderAt,
  });
  expect(repeat.outcome).toBe("already_bound");

  expect(
    await bindOrderAcquisition(db, {
      orderId: "ord_nonexistent_99999",
      orderRef: "HSK-NONE-9999",
      linkSlug: "does-not-exist",
      observedAt: orderAt,
    }),
  ).toEqual({ outcome: "ignored", reason: "link_not_eligible" });

  await recordCanonicalEvent(db, {
    eventKind: "valid_contract_sale",
    cohortDomain: "shop_commerce",
    surface: "web",
    direction: "china_agency",
    dedupeScope: "actual_sale",
    dedupeKey: "sale_bound_0001",
    orderRef: "HSK-BOUND-0001",
    materialId: matId,
    publicLinkId: "lnk_bound_conv_0001",
    campaignRef: "spring-bind",
    amountTjsMinor: 50000,
    agencyFeeTjsMinor: 5000,
    observedAt: "2026-12-11T10:00:00.000Z",
  });

  const evaluation = await evaluateApprovedRevisionExperiment(db, {
    experimentKind: "approved_copy_revision",
    materialId: matId,
    baselineRevision: 1,
    variantRevision: 2,
    hypothesis: "Bound first-party link tracks real order conversion.",
    baselineStart: BASE_START,
    baselineEnd: BASE_END,
    variantStart: VAR_START,
    variantEnd: VAR_END,
    ownerApprovalRef: "owner-bound-test",
    variantCostTjsMinor: 0,
    actor: "owner:op_owner",
    now: NOW,
  });
  if (!evaluation.ok) throw new Error(evaluation.reason);

  await rebuildPeriodAggregate(db, {
    grain: "weekly",
    periodKey: "2026-W50",
    periodStart: VAR_START,
    periodEnd: VAR_END,
    cohortDomain: "shop_commerce",
    now: NOW,
    sourceCoverage: { shopCanonicalEventsAvailable: true, laklakVerifiedSalesAvailable: true },
  });

  const outcomes = await shopCampaignOutcomes(db, evaluation.experiment.id);
  expect(outcomes).toMatchObject({
    complete: true,
    campaign: "spring-bind",
    counts: {
      requests: 1,
      convertedRequests: 1,
      sales: 1,
      revenueMinor: 5000,
    },
  });

  const sources = await readFunnelSources(db, VAR_START, VAR_END);
  expect(sources.counts.boundOrders).toBe(1);
  expect(sources.missing).toEqual([]);
});
