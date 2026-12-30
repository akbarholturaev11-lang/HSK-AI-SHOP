// Step 13.2. Atomic component-to-kit packing, cost conservation, component version binding,
// missing-component atomic invariance, and potential-vs-physical separation tests (S06.01c).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createProduct, resolveSku } from "../src/catalog";
import { app } from "../src/index";
import {
  computePotentialKits,
  getStockPositionForA024,
  packPhysicalKits,
  parseKitPackEvidenceRef,
  postStockLot,
} from "../src/stock";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
  if (!o) throw new Error("failed to resolve owner credential");
  owner = o;
});

afterEach(async () => {
  await mf?.dispose();
});

describe("Step 13.2 — Atomic component-to-kit packing & cost conservation", () => {
  it("computes potential kits without counting them as physical stock, and packs 2A+1B once with exact cost conservation & version binding", async () => {
    await postStockLot(db, owner, {
      key: "k_pk_a_00000000000000001",
      sku: "COMP-A",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 10,
      unitCostMinor: 1500,
      intakeAt: "2026-12-01T08:00:00.000Z",
      evidenceRef: "ev-comp-a-10",
    });
    await postStockLot(db, owner, {
      key: "k_pk_b_00000000000000002",
      sku: "COMP-B",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 3,
      unitCostMinor: 2500,
      intakeAt: "2026-12-01T08:00:00.000Z",
      evidenceRef: "ev-comp-b-3",
    });

    // Potential kits: A free 10 / 2 = 5, B free 3 / 1 = 3 => potential 3 (NOT physical stock!)
    const pot = await computePotentialKits(
      db,
      {
        kitSku: "KIT-2A1B",
        componentVersion: 1,
        components: [
          { sku: "COMP-A", qtyPerKit: 2 },
          { sku: "COMP-B", qtyPerKit: 1 },
        ],
      },
      "2026-12-10T10:00:00.000Z",
      "dushanbe_warehouse",
    );
    expect(pot.potentialAssemblyKits).toBe(3);
    expect(pot.isPhysicalStock).toBe(false);
    expect(pot.sellableAsMarketplaceKit).toBe(false);

    // Physical kit stock is still 0 before packing
    const beforeKit = await getStockPositionForA024(db, "KIT-2A1B");
    expect(beforeKit.sellableQty).toBe(0);

    // Pack 1 kit (2A + 1B): consumes exactly 2A (3000) + 1B (2500) => 5500 total cost
    const packed = await packPhysicalKits(db, owner, {
      key: "k_pk_kit_000000000000003",
      packKey: "pack-2026-001",
      kitSku: "KIT-2A1B",
      componentVersion: 1,
      kitQty: 1,
      location: "dushanbe_warehouse",
      components: [
        { sku: "COMP-A", qtyPerKit: 2 },
        { sku: "COMP-B", qtyPerKit: 1 },
      ],
      occurredAt: "2026-12-10T10:05:00.000Z",
    });
    expect(packed.outcome).toBe("applied");
    if (packed.outcome !== "applied") return;
    expect(packed.provenance.totalComponentCostMinor).toBe(5500);
    expect(packed.provenance.kitUnitCostMinor).toBe(5500);
    expect(packed.provenance.costRemainderMinor).toBe(0);
    expect(packed.provenance.componentVersion).toBe(1);
    expect(packed.provenance.laklakStockMutated).toBe(false);
    expect(parseKitPackEvidenceRef(packed.kitLot.evidence_ref)).toEqual({
      packKey: "pack-2026-001",
      componentVersion: 1,
    });

    // Idempotent replay does NOT consume A or B a second time
    const replay = await packPhysicalKits(db, owner, {
      key: "k_pk_kit_rep_00000000004",
      packKey: "pack-2026-001",
      kitSku: "KIT-2A1B",
      componentVersion: 1,
      kitQty: 1,
      location: "dushanbe_warehouse",
      components: [
        { sku: "COMP-A", qtyPerKit: 2 },
        { sku: "COMP-B", qtyPerKit: 1 },
      ],
      occurredAt: "2026-12-10T10:06:00.000Z",
    });
    expect(replay.outcome).toBe("replayed");

    // Verify exact post-pack counts: A = 8, B = 2, KIT-2A1B = 1
    expect((await getStockPositionForA024(db, "COMP-A")).sellableQty).toBe(8);
    expect((await getStockPositionForA024(db, "COMP-B")).sellableQty).toBe(2);
    expect((await getStockPositionForA024(db, "KIT-2A1B")).sellableQty).toBe(1);
  });

  it("leaves ALL component counts completely unchanged when component B is missing", async () => {
    await postStockLot(db, owner, {
      key: "k_pk_onlya_0000000000001",
      sku: "COMP-A-ONLY",
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 6,
      unitCostMinor: 1000,
      intakeAt: "2026-12-01T08:00:00.000Z",
      evidenceRef: "ev-only-a-6",
    });

    const res = await packPhysicalKits(db, owner, {
      key: "k_pk_missb_0000000000002",
      packKey: "pack-missing-b",
      kitSku: "KIT-MISS-B",
      componentVersion: 2,
      kitQty: 1,
      location: "dushanbe_warehouse",
      components: [
        { sku: "COMP-A-ONLY", qtyPerKit: 2 },
        { sku: "COMP-B-MISSING", qtyPerKit: 1 },
      ],
      occurredAt: "2026-12-10T10:00:00.000Z",
    });

    expect(res).toEqual({
      outcome: "insufficient_component",
      missingSku: "COMP-B-MISSING",
      requiredQty: 1,
      availableQty: 0,
    });
    // COMP-A-ONLY count is completely untouched (still 6) and KIT-MISS-B is 0
    expect((await getStockPositionForA024(db, "COMP-A-ONLY")).sellableQty).toBe(6);
    expect((await getStockPositionForA024(db, "KIT-MISS-B")).sellableQty).toBe(0);
  });

  it("exposes owner HTTP routes for bundle composition, physical kit packing, and advisory replenishment", async () => {
    const { token: ownerToken } = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
    const env = testEnvBindings({ SHOP_DB: db });
    const headers = (key?: string) => ({
      Cookie: `__Host-hsk_shop_owner=${ownerToken}`,
      Origin: "http://localhost:5173",
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    });

    // Seed three real SKUs: 2 components + 1 kit
    const mkSku = async (slug: string, tag: string) => {
      const p = await createProduct(db, owner, {
        key: `k_p_${tag}_0000000000001`,
        slug,
        titleTj: slug,
        titleRu: slug,
        scope: "educational",
        categories: ["books"],
      });
      if (p.outcome !== "applied") throw new Error("product failed");
      const s = await resolveSku(db, owner, {
        key: `k_s_${tag}_0000000000001`,
        productId: p.productId,
        packQty: 1,
        attributes: {},
      });
      if (s.outcome !== "created") throw new Error("sku failed");
      return s.skuId;
    };
    const skuA = await mkSku("kit-http-comp-a", "ca");
    const skuB = await mkSku("kit-http-comp-b", "cb");
    const skuKit = await mkSku("kit-http-bundle", "kb");

    // 1. Before composition: GET /bundle returns composition: null, potential: null; POST /pack returns 409.
    const emptyBundle = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/bundle`, { headers: headers() }, env);
    expect(emptyBundle.status).toBe(200);
    expect(await emptyBundle.json()).toMatchObject({ sku_id: skuKit, composition: null, potential: null, pack_history: [] });

    const packBefore = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/stock-ledger/pack`, {
      method: "POST",
      headers: headers("op_pack_before_bundle_01"),
      body: JSON.stringify({ pack_key: "pk_before", kit_qty: 1, location: "dushanbe_warehouse", occurred_at: "2026-12-20T10:00:00.000Z" }),
    }, env);
    expect(packBefore.status).toBe(409);

    // 2. Define bundle composition 2*A + 1*B via HTTP
    const setComp = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/bundle`, {
      method: "POST",
      headers: headers("op_set_bundle_comp_0001"),
      body: JSON.stringify({
        expected_revision: 1,
        components: [
          { sku_id: skuA, quantity: 2 },
          { sku_id: skuB, quantity: 1 },
        ],
      }),
    }, env);
    expect(setComp.status).toBe(200);
    expect(await setComp.json()).toEqual({ revision: 2, version: 1 });

    // Seed component stock lots (15 days ago so replenishment has verified in-stock days too!)
    const intakeAt = new Date(Date.now() - 15 * 86_400_000).toISOString();
    await postStockLot(db, owner, {
      key: "k_http_lot_a_0000000001",
      sku: skuA,
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 5,
      unitCostMinor: 1000,
      intakeAt,
      evidenceRef: "ev_http_a_lot",
    });
    await postStockLot(db, owner, {
      key: "k_http_lot_b_0000000001",
      sku: skuB,
      location: "dushanbe_warehouse",
      ownershipKind: "shop_owned",
      custodyState: "sellable",
      titleVerified: true,
      qty: 10,
      unitCostMinor: 3000,
      intakeAt,
      evidenceRef: "ev_http_b_lot",
    });

    // GET /bundle reports potentialAssemblyKits = min(floor(5/2), floor(10/1)) = 2 (not physical stock).
    const readBundle = await (await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/bundle`, { headers: headers() }, env)).json() as {
      potential: { potentialAssemblyKits: number; isPhysicalStock: boolean; sellableAsMarketplaceKit: boolean };
    };
    expect(readBundle.potential).toMatchObject({
      potentialAssemblyKits: 2,
      isPhysicalStock: false,
      sellableAsMarketplaceKit: false,
    });

    // Packing 3 kits fails with 409 insufficient_component without touching component counts.
    const tooMany = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/stock-ledger/pack`, {
      method: "POST",
      headers: headers("op_pack_too_many_000001"),
      body: JSON.stringify({ pack_key: "pk_too_many", kit_qty: 3, location: "dushanbe_warehouse", occurred_at: new Date().toISOString() }),
    }, env);
    expect(tooMany.status).toBe(409);
    expect(await tooMany.json()).toMatchObject({ missing_sku: skuA, required_qty: 6, available_qty: 5 });

    // Packing 2 kits succeeds atomically (unit cost = (2*1000 + 1*3000) = 5000 minor).
    const packed = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/stock-ledger/pack`, {
      method: "POST",
      headers: headers("op_pack_two_kits_000001"),
      body: JSON.stringify({ pack_key: "pk_two_kits", kit_qty: 2, location: "dushanbe_warehouse", occurred_at: new Date().toISOString() }),
    }, env);
    expect(packed.status).toBe(200);
    expect(await packed.json()).toMatchObject({
      kit_qty: 2,
      unit_cost_minor: 5000,
      cost_remainder_minor: 0,
      component_version: 1,
      evidence_ref: "pack:pk_two_kits:v1",
    });

    // 3. Replenishment advisory:
    // - skuA had 15 in-stock days and 4 consumed units -> status: "ok", autoBuyTriggered: false, principalGoodsExcluded: true.
    const repA = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuA}/replenishment?lead_days=30&safety_days=7&review_days=7`, { headers: headers() }, env);
    expect(repA.status).toBe(200);
    expect(await repA.json()).toMatchObject({
      sku_id: skuA,
      observed_window_days: 30,
      suggestion: {
        status: "ok",
        positionUnits: 1,
        principalGoodsExcluded: true,
        autoBuyTriggered: false,
      },
    });

    // - Brand-new skuKit lot (< 1 in-stock day) -> honestly returns status: "unknown" (never invents demand).
    const repKit = await app.request(`http://localhost:5173/api/v1/owner/skus/${skuKit}/replenishment`, { headers: headers() }, env);
    expect(repKit.status).toBe(200);
    expect(await repKit.json()).toMatchObject({
      sku_id: skuKit,
      suggestion: {
        status: "unknown",
        reason: "zero_or_unknown_in_stock_days",
        rawSuggestionQty: null,
        boundedSuggestionQty: null,
        autoBuyTriggered: false,
      },
    });

    // Anonymous callers are refused.
    expect((await app.request(`http://localhost:5173/api/v1/owner/skus/${skuA}/replenishment`, {}, env)).status).toBe(401);
  });
});
