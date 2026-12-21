// Step 13.2. Atomic component-to-kit packing, cost conservation, component version binding,
// missing-component atomic invariance, and potential-vs-physical separation tests (S06.01c).
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  allocateStockFifo,
  computePotentialKits,
  getStockPositionForA024,
  packPhysicalKits,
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

it.each(["kit-first", "single-first", "concurrent"] as const)("S06.01c conserves components across two-kit and single-item commitments (%s)", async (order) => {
  const location = "dushanbe_warehouse" as const;
  const occurredAt = "2026-12-10T10:00:00.000Z";
  const recipe = { kitSku: "KIT-A2B1", componentVersion: 1, components: [
    { sku: "COMP-A", qtyPerKit: 2 }, { sku: "COMP-B", qtyPerKit: 1 },
  ] };
  for (const [sku, qty, unitCostMinor] of [["COMP-A", 10, 1500], ["COMP-B", 3, 2500]] as const) {
    expect((await postStockLot(db, owner, {
      key: `scenario43-lot-${sku}`, sku, location, ownershipKind: "shop_owned", custodyState: "sellable",
      titleVerified: true, qty, unitCostMinor, intakeAt: "2026-12-01T08:00:00.000Z", evidenceRef: `scenario43-evidence-${sku}`,
    })).outcome).toBe("applied");
  }
  expect(await computePotentialKits(db, recipe, occurredAt, location)).toMatchObject({
    potentialAssemblyKits: 3, isPhysicalStock: false, sellableAsMarketplaceKit: false,
  });
  expect((await getStockPositionForA024(db, recipe.kitSku)).sellableQty).toBe(0);
  const pack = () => packPhysicalKits(db, owner, { ...recipe, key: "scenario43-pack-key",
    packKey: "scenario43-pack", kitQty: 2, occurredAt, location });
  const consume = () => allocateStockFifo(db, owner, { sku: "COMP-B", qty: 2, mode: "consume", location,
    movementKey: "scenario43-single", sourcePath: "a02_4", referenceId: "scenario43-orders", occurredAt });
  const result = await (order === "kit-first" ? (async () => [await pack(), await consume()] as const)()
    : order === "single-first" ? (async () => { const consumed = await consume(); return [await pack(), consumed] as const; })()
    : Promise.all([pack(), consume()]));
  const [packed, consumed] = result;
  expect([packed.outcome, consumed.outcome].filter((v) => v === "applied")).toHaveLength(1);
  if (order === "kit-first") expect(packed.outcome).toBe("applied");
  if (order === "single-first") expect(consumed.outcome).toBe("applied");
  if (packed.outcome === "applied") {
    expect(packed.provenance).toMatchObject({ totalComponentCostMinor: 11000, kitUnitCostMinor: 5500, costRemainderMinor: 0, laklakStockMutated: false });
    expect((await getStockPositionForA024(db, "COMP-A")).sellableQty).toBe(6);
    expect((await getStockPositionForA024(db, recipe.kitSku)).sellableQty).toBe(2);
  } else {
    expect((await getStockPositionForA024(db, "COMP-A")).sellableQty).toBe(10);
    expect((await getStockPositionForA024(db, recipe.kitSku)).sellableQty).toBe(0);
  }
  expect((await getStockPositionForA024(db, "COMP-B")).sellableQty).toBe(1);
});

it("S06.01c does not receive two complete kits when only their two notebooks arrive", async () => {
  const location = "dushanbe_warehouse" as const;
  const occurredAt = "2026-12-10T10:00:00.000Z";
  const notebookReceipt = { sku: "NOTEBOOK", location, ownershipKind: "shop_owned", custodyState: "sellable",
    titleVerified: true, qty: 2, unitCostMinor: 125, intakeAt: "2026-12-01T08:00:00.000Z",
    evidenceRef: "scenario45-notebook-intake" } as const;
  const receipt = await postStockLot(db, owner, { ...notebookReceipt, key: "scenario45-notebook-receipt" });
  if (receipt.outcome !== "applied") throw new Error("notebook receipt fixture failed");
  expect(await postStockLot(db, owner, { ...notebookReceipt, key: "scenario45-notebook-replay" }))
    .toEqual({ outcome: "duplicate_evidence", existingLotId: receipt.lot.id });
  const result = await packPhysicalKits(db, owner, { key: "scenario45-missing-cards", packKey: "scenario45-pack",
    kitSku: "NOTEBOOK-CARD-KIT", componentVersion: 1, kitQty: 2, location, occurredAt,
    components: [{ sku: "NOTEBOOK", qtyPerKit: 1 }, { sku: "CARD-PACK", qtyPerKit: 2 }],
  });
  expect(result).toEqual({ outcome: "insufficient_component", missingSku: "CARD-PACK", requiredQty: 4, availableQty: 0 });
  expect((await getStockPositionForA024(db, "NOTEBOOK-CARD-KIT")).sellableQty).toBe(0);
  expect((await getStockPositionForA024(db, "CARD-PACK")).sellableQty).toBe(0);
  const position = await getStockPositionForA024(db, "NOTEBOOK");
  expect(position.sellableQty).toBe(2);
  expect(position.lots).toEqual([expect.objectContaining({ id: receipt.lot.id, qty_consumed: 0, unit_cost_minor: 125 })]);
});

it("does not compensate later: rejected kit posting rolls back all physical component slices and evidence",async()=>{
  const location="dushanbe_warehouse" as const,occurredAt="2026-12-10T10:00:00.000Z";
  for(const sku of ["PACK-FAIL-A","PACK-FAIL-B"]){
    expect((await postStockLot(db,owner,{key:`atomic-packing-${sku}`,sku,location,ownershipKind:"shop_owned",custodyState:"sellable",
      titleVerified:true,qty:3,unitCostMinor:25,intakeAt:"2026-12-01T00:00:00.000Z",evidenceRef:`atomic-pack-proof-${sku}`})).outcome).toBe("applied");
  }
  const input={key:"atomic-packing-failure",packKey:"atomic-packing-race",kitSku:"PACK-FAIL-OUT",componentVersion:1,kitQty:2,location,occurredAt,
    components:[{sku:"PACK-FAIL-A",qtyPerKit:1},{sku:"PACK-FAIL-B",qtyPerKit:1}]};
  await db.prepare(`CREATE TRIGGER fixture_pack_late_failure BEFORE INSERT ON stock_exact_pack_provenance
    BEGIN SELECT RAISE(ABORT,'stock_fifo_slice_conflict'); END`).run();
  expect(await packPhysicalKits(db,owner,input)).toEqual({outcome:"conflict"});
  expect((await getStockPositionForA024(db,"PACK-FAIL-A")).sellableQty).toBe(3);
  expect((await getStockPositionForA024(db,"PACK-FAIL-B")).sellableQty).toBe(3);
  expect((await getStockPositionForA024(db,"PACK-FAIL-OUT")).sellableQty).toBe(0);
  expect(await db.prepare("SELECT count(*) n FROM stock_movements WHERE kind='consume'").first("n")).toBe(0);
  await db.prepare("DROP TRIGGER fixture_pack_late_failure").run();
  const results=await Promise.all([packPhysicalKits(db,owner,input),packPhysicalKits(db,owner,{...input,key:"atomic-packing-a-second-key"})]);
  expect(results.map(x=>x.outcome).sort()).toEqual(["applied","replayed"]);
  const made=results.find(x=>x.outcome==="applied");
  expect(results.find(x=>x.outcome==="replayed")).toEqual({...made,outcome:"replayed"});
  expect((await getStockPositionForA024(db,"PACK-FAIL-A")).sellableQty).toBe(1);
});
