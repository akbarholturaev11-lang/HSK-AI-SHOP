// Step 13.2. Atomic component-to-kit packing, cost conservation, component version binding,
// missing-component atomic invariance, and potential-vs-physical separation tests (S06.01c).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  computePotentialKits,
  getStockPositionForA024,
  packPhysicalKits,
  parseKitPackEvidenceRef,
  postStockLot,
} from "../src/stock";
import { applyMigrations, localD1, seedOperators } from "./helpers";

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
});
