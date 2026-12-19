import type { Miniflare } from "miniflare";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordCanonicalEvent } from "../../src/analytics";
import { evaluateApprovedRevisionExperiment } from "../../src/reports";
import { applyMigrations, localD1, seedOperators } from "../helpers";

let mf: Miniflare;
let db: D1Database;

const NOW = new Date("2026-12-19T12:00:00.000Z");
const BASE_START = "2026-12-01T00:00:00.000Z";
const BASE_END = "2026-12-08T00:00:00.000Z";
const VAR_START = "2026-12-08T00:00:00.000Z";
const VAR_END = "2026-12-15T00:00:00.000Z";

async function seedApprovedMaterial(materialId: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO marketing_materials (
        id, creative_key, version, locale, headline, body_copy, media_refs,
        state, created_by, created_at, updated_at, revision
      ) VALUES (
        ?, 'hsk1_kit_post', 2, 'tg',
        'Маҷмӯи омӯзишии HSK 1',
        'Китоби дарсӣ ва дафтари машқ барои оғози омӯзиши забони чинӣ.',
        '[]', 'READY', 'owner:op_owner', ?, ?, 2
      )`,
    )
    .bind(materialId, BASE_START, BASE_START)
    .run();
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
      materialId: matId,
      observedAt: "2026-12-02T10:00:00.000Z",
    });
    await recordCanonicalEvent(db, {
      eventKind: "valid_contract_sale",
      cohortDomain: "shop_commerce",
      surface: "web",
      direction: "educational_books",
      dedupeScope: "actual_sale",
      dedupeKey: "sale_mat2_base_01",
      materialId: matId,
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
      expect(viewsUpContribDown.experiment.variant.netContributionTjsMinor).toBeLessThan(
        viewsUpContribDown.experiment.baseline.netContributionTjsMinor,
      );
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
      materialId: matId,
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
