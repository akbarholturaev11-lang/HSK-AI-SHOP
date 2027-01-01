// Step 5.3. Verified non-discounted source costing and 12/24h periodic checks
// (PLAN S06.04a, S01.04).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createProduct, resolveSku } from "../src/catalog";
import { attachSource, observeSource, sourceHistory } from "../src/catalog/sources";
import {
  configureSourceMonitoring,
  scheduleDueSourceChecks,
  scheduleSystemDueSourceChecks,
  selectVerifiedSourceCost,
} from "../src/pricing/source";
import { applyMigrations, localD1, seedOperators } from "./helpers";

const NOW = new Date("2026-12-18T08:00:00.000Z");

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

async function issueOwner(ref = "akbarshoh"): Promise<Principal> {
  const { token } = await issueCredential(db, { kind: "owner", ref, ttlSeconds: 3600 * 24 * 30, scopes: [] });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no owner principal");
  return p;
}

async function seedSku(slug = "hsk-flashcards") {
  const p = await createProduct(db, owner, {
    key: key("prod"),
    slug,
    titleTj: "Кортҳои HSK",
    titleRu: "Карточки HSK",
    scope: "educational",
    categories: ["writing"],
    now: NOW,
  });
  if (p.outcome !== "applied") throw new Error(`product failed: ${p.outcome}`);
  const s = await resolveSku(db, owner, {
    key: key("sku"),
    productId: p.productId,
    packQty: 1,
    attributes: { edition: "v1" },
    now: NOW,
  });
  if (s.outcome !== "created") throw new Error(`sku failed: ${s.outcome}`);
  return s.skuId;
}

async function seedEvidence(tag: string): Promise<string> {
  const id = `ev_${tag.padEnd(22, "0").slice(0, 22)}`;
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 10, ?, ?, 'seed')",
    )
    .bind(id, "a".repeat(64), `evidence/${id}`)
    .run();
  return id;
}

describe("step 5.3 — verified non-discounted source costing and 12/24h checks", () => {
  beforeEach(async () => {
    ({ mf, db } = await localD1());
    await applyMigrations(db);
    await seedOperators(db, ["akbarshoh"]);
    owner = await issueOwner();
    seq = 0;
  });

  afterEach(async () => {
    await mf?.dispose();
  });

  it("queues one exact expired published LakLak offer with no monitored supplier row; never touches the offer", async () => {
    const sku = await seedSku("retail-notebooks");
    const offer = "ofr_LaklakRetailCheck000001";
    const timestamp = NOW.toISOString();
    await db.prepare("UPDATE products SET status='PUBLISHED' WHERE id=(SELECT product_id FROM skus WHERE id=?)").bind(sku).run();
    await db.prepare(`INSERT INTO offers (id,sku_id,channel,status,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'laklak','PUBLISHED','https://laklak.tj/ru/products/78901',?,?, 'owner:fixture',?,?,'fixture')`)
      .bind(offer,sku,"2026-12-14T08:00:00.000Z","2026-12-17T08:00:00.000Z",timestamp,timestamp).run();
    const first = await scheduleDueSourceChecks(db, owner, { keyPrefix: key("laklak"), skuId: sku, now: NOW });
    expect(first).toMatchObject({ outcome: "ok", scheduled: [], laklak_checks: [{ outcome: "scheduled", sku_id: sku, offer_id: offer }] });
    const second = await scheduleSystemDueSourceChecks(db, NOW);
    expect(second.laklak_checks).toEqual([{ ...first.laklak_checks[0], outcome: "deduplicated" }]);
    expect(await db.prepare("SELECT status,revision FROM offers WHERE id=?").bind(offer).first()).toEqual({status:"PUBLISHED",revision:1});
    expect(await db.prepare("SELECT kind,target_ref,agent_scope FROM agent_jobs WHERE id=?").bind(first.laklak_checks[0]?.job_id).first()).toEqual({
      kind:"catalog.laklak_check", target_ref:offer, agent_scope:"routine.work",
    });
    await db.prepare("UPDATE offers SET expires_at='2027-01-01T00:00:00.000Z' WHERE id=?").bind(offer).run();
    expect((await scheduleDueSourceChecks(db, owner, {keyPrefix:key("laklak"),skuId:sku,now:NOW})).laklak_checks).toEqual([]);
    // Production shape: public product shell but offer intentionally withdrawn.
    await db.prepare("UPDATE offers SET status='UNPUBLISHED',expires_at='2026-12-17T08:00:00.000Z' WHERE id=?").bind(offer).run();
    expect((await scheduleDueSourceChecks(db, owner, {keyPrefix:key("held"),skuId:sku,now:NOW})).laklak_checks)
      .toEqual([{offer_id:offer,sku_id:sku,job_id:null,outcome:"held_for_owner"}]);
    expect((await scheduleSystemDueSourceChecks(db, NOW)).laklak_checks).toEqual([]);
    expect(await db.prepare("SELECT status FROM offers WHERE id=?").bind(offer).first()).toEqual({status:"UNPUBLISHED"});
  });

  it("uses normal payable CNY 12 (1200) instead of temporary coupon CNY 11 (1100) and keeps material_revision stable on coupon-only changes", async () => {
    const skuId = await seedSku();
    const ev1 = await seedEvidence("costing01");

    const attached = await attachSource(db, owner, {
      key: key("att"),
      skuId,
      provider: "1688",
      listingRef: "offer-1200",
      exactVariantRef: "var-v1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://supplier.example/offer/1200",
        originCountry: "CN",
        priceMinor: 1200,
        priceBasis: "normal_payable",
        temporaryCouponPriceMinor: 1100,
        currency: "CNY",
        moq: 2,
        availability: "in_stock",
        qty: 50,
      },
      observation: {
        evidenceRef: ev1,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 48 * 3600_000),
      },
      now: NOW,
    });
    expect(attached.outcome).toBe("applied");
    if (attached.outcome !== "applied") return;

    // Quantity 3 meets MOQ 2: must cost at 1200 (not 1100), total 3600.
    const res = await selectVerifiedSourceCost(db, {
      skuId,
      quantity: 3,
      currency: "CNY",
      now: NOW,
    });
    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    expect(res.selection.status).toBe("verified");
    expect(res.selection.selected).toMatchObject({
      source_id: attached.sourceId,
      provider: "1688",
      unit_cost_minor: 1200,
      total_cost_minor: 3600,
      currency: "CNY",
      quantity: 3,
      moq: 2,
      observed_coupon_price_minor: 1100,
      material_revision: 1,
    });

    // Changing only temporaryCouponPriceMinor (1100 -> 1050) must NOT bump material_revision.
    const later = new Date(NOW.getTime() + 2 * 3600_000);
    const ev2 = await seedEvidence("costing02");
    const obs = await observeSource(db, owner, {
      key: key("obs"),
      sourceId: attached.sourceId,
      expectedRevision: 1,
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://supplier.example/offer/1200",
        originCountry: "CN",
        priceMinor: 1200,
        priceBasis: "normal_payable",
        temporaryCouponPriceMinor: 1050,
        currency: "CNY",
        moq: 2,
        availability: "in_stock",
        qty: 50,
      },
      observation: {
        evidenceRef: ev2,
        observedAt: later,
        expiresAt: new Date(later.getTime() + 48 * 3600_000),
      },
      now: later,
    });
    expect(obs.outcome).toBe("applied");
    if (obs.outcome !== "applied") return;
    expect(obs.changed).toBe(0);
    expect(obs.materialRevision).toBe(1);

    const history = await sourceHistory(db, attached.sourceId);
    expect(history).toHaveLength(1);

    // Costing still uses 1200, while informational coupon reflects 1050.
    const afterObs = await selectVerifiedSourceCost(db, {
      skuId,
      quantity: 3,
      currency: "CNY",
      now: later,
    });
    expect(afterObs.outcome).toBe("ok");
    if (afterObs.outcome !== "ok") return;
    expect(afterObs.selection.selected?.unit_cost_minor).toBe(1200);
    expect(afterObs.selection.selected?.observed_coupon_price_minor).toBe(1050);

    // Quantity 1 is below MOQ 2 -> pending with below_moq.
    const belowMoq = await selectVerifiedSourceCost(db, {
      skuId,
      quantity: 1,
      currency: "CNY",
      now: later,
    });
    expect(belowMoq.outcome).toBe("ok");
    if (belowMoq.outcome !== "ok") return;
    expect(belowMoq.selection.status).toBe("pending");
    expect(belowMoq.selection.reasons).toContain("below_moq");
  });

  it("yields pending for listing_minimum, discounted_only, reference_unverified, expired evidence, and unsupported providers", async () => {
    const skuId = await seedSku("hsk-workbook");
    const ev = await seedEvidence("pending01");

    const cases: {
      provider: string;
      listingRef: string;
      priceBasis: "normal_payable" | "listing_minimum" | "discounted_only" | "reference_unverified";
      expiresOffsetHours: number;
    }[] = [
      { provider: "1688", listingRef: "min-only", priceBasis: "listing_minimum", expiresOffsetHours: 24 },
      { provider: "taobao", listingRef: "disc-only", priceBasis: "discounted_only", expiresOffsetHours: 24 },
      { provider: "tmall", listingRef: "ref-unv", priceBasis: "reference_unverified", expiresOffsetHours: 24 },
      { provider: "unknown-mall", listingRef: "unsup", priceBasis: "normal_payable", expiresOffsetHours: 24 },
      { provider: "jd", listingRef: "exp-soon", priceBasis: "normal_payable", expiresOffsetHours: 1 },
    ];

    for (const c of cases) {
      const r = await attachSource(db, owner, {
        key: key(c.listingRef),
        skuId,
        provider: c.provider,
        listingRef: c.listingRef,
        exactVariantRef: "v1",
        packQty: 1,
        attributes: { edition: "v1" },
        terms: {
          verifiedUrl: `https://supplier.example/${c.listingRef}`,
          originCountry: "CN",
          priceMinor: 900,
          priceBasis: c.priceBasis,
          currency: "CNY",
          moq: 1,
          availability: "in_stock",
          qty: 10,
        },
        observation: {
          evidenceRef: ev,
          observedAt: NOW,
          expiresAt: new Date(NOW.getTime() + c.expiresOffsetHours * 3600_000),
        },
        now: NOW,
      });
      expect(r.outcome).toBe("applied");
    }

    // Check at NOW + 2h so the `jd` source is expired too.
    const checkAt = new Date(NOW.getTime() + 2 * 3600_000);
    const res = await selectVerifiedSourceCost(db, {
      skuId,
      quantity: 1,
      currency: "CNY",
      now: checkAt,
    });
    expect(res.outcome).toBe("ok");
    if (res.outcome !== "ok") return;
    expect(res.selection.status).toBe("pending");
    expect(res.selection.selected).toBeNull();
    expect(res.selection.reasons).toEqual(
      expect.arrayContaining([
        "listing_minimum_only",
        "discounted_only",
        "unverified_price",
        "unsupported_source",
        "expired_evidence",
      ]),
    );
  });

  it("schedules deduped 12/24h checks, refuses monitoring unsupported sources, and skips redundant checks when a fresh sibling exists", async () => {
    const sku1 = await seedSku("sku-due-solo");
    const sku2 = await seedSku("sku-covered-sibling");
    const ev = await seedEvidence("sched01");

    // 1. Supported source on sku1 (12h monitoring).
    const s1 = await attachSource(db, owner, {
      key: key("s1"),
      skuId: sku1,
      provider: "1688",
      listingRef: "l1",
      exactVariantRef: "v1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://supplier.example/offer/1",
        originCountry: "CN",
        priceMinor: 1500,
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 20,
      },
      observation: {
        evidenceRef: ev,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 24 * 3600_000),
      },
      now: NOW,
    });
    if (s1.outcome !== "applied") throw new Error("s1 failed");

    // 2. Unsupported source on sku1: enabling monitoring must be refused.
    const unsup = await attachSource(db, owner, {
      key: key("unsup"),
      skuId: sku1,
      provider: "random-site",
      listingRef: "l-unsup",
      exactVariantRef: "v1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://random.example/1",
        originCountry: "CN",
        priceMinor: 1400,
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 20,
      },
      observation: {
        evidenceRef: ev,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 24 * 3600_000),
      },
      now: NOW,
    });
    if (unsup.outcome !== "applied") throw new Error("unsup failed");

    const badMon = await configureSourceMonitoring(db, owner, {
      key: key("mon-bad"),
      sourceId: unsup.sourceId,
      expectedRevision: 1,
      monitorIntervalHours: 12,
      now: NOW,
    });
    expect(badMon.outcome).toBe("unsupported_source");

    const mon1 = await configureSourceMonitoring(db, owner, {
      key: key("mon1"),
      sourceId: s1.sourceId,
      expectedRevision: 1,
      monitorIntervalHours: 12,
      now: NOW,
    });
    expect(mon1.outcome).toBe("applied");

    // 3. On sku2: one 12h-monitored source that becomes due at +13h, and a fresh sibling observed at +12h.
    const s2Old = await attachSource(db, owner, {
      key: key("s2old"),
      skuId: sku2,
      provider: "taobao",
      listingRef: "l2-old",
      exactVariantRef: "v1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://supplier.example/item/2",
        originCountry: "CN",
        priceMinor: 1600,
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 10,
      },
      observation: {
        evidenceRef: ev,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 24 * 3600_000),
      },
      now: NOW,
    });
    if (s2Old.outcome !== "applied") throw new Error("s2Old failed");

    const mon2 = await configureSourceMonitoring(db, owner, {
      key: key("mon2"),
      sourceId: s2Old.sourceId,
      expectedRevision: 1,
      monitorIntervalHours: 12,
      now: NOW,
    });
    expect(mon2.outcome).toBe("applied");

    const at12h = new Date(NOW.getTime() + 12 * 3600_000);
    const evFresh = await seedEvidence("sched02");
    const s2Fresh = await attachSource(db, owner, {
      key: key("s2fresh"),
      skuId: sku2,
      provider: "tmall",
      listingRef: "l2-fresh",
      exactVariantRef: "v1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://supplier.example/item/3",
        originCountry: "CN",
        priceMinor: 1550,
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 10,
      },
      observation: {
        evidenceRef: evFresh,
        observedAt: at12h,
        expiresAt: new Date(at12h.getTime() + 48 * 3600_000),
      },
      now: at12h,
    });
    if (s2Fresh.outcome !== "applied") throw new Error("s2Fresh failed");

    // At +6h: neither source is due yet.
    const at6h = new Date(NOW.getTime() + 6 * 3600_000);
    const earlyRun = await scheduleDueSourceChecks(db, owner, {
      keyPrefix: key("sched-early"),
      now: at6h,
    });
    expect(earlyRun.outcome).toBe("ok");
    expect(earlyRun.scheduled).toHaveLength(0);
    expect(earlyRun.skipped_fresh).toEqual(expect.arrayContaining([s1.sourceId, s2Old.sourceId]));

    // At +13h: s1 is scheduled, s2Old is skipped because s2Fresh already covers sku2.
    const at13h = new Date(NOW.getTime() + 13 * 3600_000);
    const dueRun = await scheduleDueSourceChecks(db, owner, {
      keyPrefix: key("sched-due"),
      onlyWhenNeeded: true,
      now: at13h,
    });
    expect(dueRun.outcome).toBe("ok");
    expect(dueRun.scheduled).toHaveLength(1);
    expect(dueRun.scheduled[0]).toMatchObject({
      source_id: s1.sourceId,
      sku_id: sku1,
      interval_hours: 12,
    });
    expect(dueRun.skipped_covered).toEqual([s2Old.sourceId]);

    // Running again in the same 12h window with a new key deduplicates s1 via active target / businessKey.
    const dupRun = await scheduleDueSourceChecks(db, owner, {
      keyPrefix: key("sched-dup"),
      onlyWhenNeeded: true,
      now: at13h,
    });
    expect(dupRun.outcome).toBe("ok");
    expect(dupRun.scheduled).toHaveLength(0);
    expect(dupRun.deduplicated).toHaveLength(1);
    expect(dupRun.deduplicated[0]?.job_id).toBe(dueRun.scheduled[0]?.job_id);
  });

  it("auto-schedules overdue monitored source checks in cron turns without a caller credential and stops under automation pause", async () => {
    const skuId = await seedSku("hsk-cron-monitored");
    const ev = await seedEvidence("cron-src");

    const src = await attachSource(db, owner, {
      key: key("cron-src"),
      skuId,
      provider: "1688",
      listingRef: "9900112233",
      exactVariantRef: "std-1",
      packQty: 1,
      attributes: { edition: "v1" },
      terms: {
        verifiedUrl: "https://detail.1688.com/offer/9900112233.html",
        originCountry: "CN",
        priceMinor: 1200,
        currency: "CNY",
        moq: 1,
        availability: "in_stock",
        qty: 50,
      },
      observation: {
        evidenceRef: ev,
        observedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 48 * 3600_000),
      },
      now: NOW,
    });
    if (src.outcome !== "applied") throw new Error("attach failed");

    const mon = await configureSourceMonitoring(db, owner, {
      key: key("cron-mon"),
      sourceId: src.sourceId,
      expectedRevision: 1,
      monitorIntervalHours: 12,
      now: NOW,
    });
    expect(mon.outcome).toBe("applied");

    const at13h = new Date(NOW.getTime() + 13 * 3600_000);

    // Automation pause stops scheduled system source checks with 0 jobs created.
    await db.prepare("UPDATE shop_pauses SET active = 1, reason = 'test_pause' WHERE id = 'automation'").run();
    const paused = await scheduleSystemDueSourceChecks(db, at13h);
    expect(paused.outcome).toBe("paused");
    expect(paused.scheduled).toHaveLength(0);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM agent_jobs WHERE kind = 'catalog.source_check'").first("n")).toBe(0);

    // Once unpaused, cron schedules one catalog.source_check job and deduplicates repeats in the same window.
    await db.prepare("UPDATE shop_pauses SET active = 0, reason = NULL WHERE id = 'automation'").run();
    const first = await scheduleSystemDueSourceChecks(db, at13h);
    expect(first.outcome).toBe("ok");
    expect(first.scheduled).toHaveLength(1);
    expect(first.scheduled[0]?.source_id).toBe(src.sourceId);

    const repeatSameHour = await scheduleSystemDueSourceChecks(db, new Date(at13h.getTime() + 10 * 60_000));
    expect(repeatSameHour.outcome).toBe("ok");
    expect(repeatSameHour.scheduled).toHaveLength(1);
    expect(repeatSameHour.scheduled[0]?.job_id).toBe(first.scheduled[0]?.job_id);

    const repeatNextHour = await scheduleSystemDueSourceChecks(db, new Date(at13h.getTime() + 2 * 3600_000));
    expect(repeatNextHour.outcome).toBe("ok");
    expect(repeatNextHour.scheduled).toHaveLength(0);
    expect(repeatNextHour.deduplicated).toHaveLength(1);
    expect(repeatNextHour.deduplicated[0]?.job_id).toBe(first.scheduled[0]?.job_id);
  });
});
