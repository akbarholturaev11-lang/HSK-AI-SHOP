// Step 11.2. A04.2 Cargo batch & parcel custody/quantity, kit completeness,
// and verified tracking vs schematic ETA tests (PLAN S09.03a, S09.03b, S07.01a).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createCarrierService, createLocality } from "../src/carriers";
import {
  attachParcelToBatch,
  computeTrackingDisplay,
  createCargoBatch,
  defineKitComponents,
  getOrderKitStatus,
  recordParcelMilestone,
} from "../src/logistics/batches";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../src/notifications/sources";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let carrierId: string;
let seq = 0;
const key = (tag: string) => `k_${tag}_${String(++seq).padStart(16, "0")}`;

const T_BOOK = "2026-12-19T08:00:00.000Z";
const T_ACCEPT = "2026-12-19T12:00:00.000Z";
const T_DISPATCH = "2026-12-20T09:00:00.000Z";
const T_ETA = "2026-12-27T18:00:00.000Z";
const T_AFTER_ETA = "2026-12-28T12:00:00.000Z";
const T_ARRIVE = "2026-12-29T10:00:00.000Z";
const T_RELEASE = "2026-12-29T15:00:00.000Z";

beforeEach(async () => {
  seq = 0;
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh", "codex-ops"]);

  const ownerCred = await issueCredential(db, { kind: "owner", ref: "akbarshoh", ttlSeconds: 3600 });
  const agentCred = await issueCredential(db, { kind: "agent", ref: "codex-ops", ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
  const a = await resolveCredential(db, agentCred.token);
  if (!o || !a) throw new Error("failed to resolve credentials");
  owner = o;
  agent = a;

  const loc = await createLocality(db, owner, {
    key: key("loc_dsh"),
    code: "dushanbe",
    nameTj: "Душанбе",
    nameRu: "Душанбе",
    regionType: "city",
  });
  if (loc.outcome !== "applied") throw new Error("locality seed failed");

  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'owner', 'akbarshoh', 'image/png', 100, ?, ?, 'seed')",
    )
    .bind("ev_carrier_seed_000001", "a".repeat(64), "evidence/ev_carrier_seed_000001")
    .run();

  const car = await createCarrierService(db, owner, {
    key: key("car_yiwu"),
    providerCode: "yiwu_express",
    providerName: "Yiwu Express Cargo",
    serviceMode: "ordinary",
    priority: 1,
    status: "active",
    billingBasis: "weight_kg",
    tariffRateMinor: 3500,
    tariffCurrency: "TJS",
    etaMinDays: 10,
    etaMaxDays: 15,
    pickupWarehouseAddress: "Yiwu Warehouse 4B",
    pickupContact: "+992000000001",
    freeStorageDays: 5,
    evidenceRef: "ev_carrier_seed_000001",
  });
  if (car.outcome !== "applied") throw new Error("carrier seed failed");
  carrierId = car.id;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 11.2 A04.2 Cargo batch, parcel custody/quantity, kit completeness & tracking", () => {
  it("keeps a 2-parcel kit pending when only 1 of 2 required parcels arrives & releases, and distinguishes booking/acceptance/arrival/release", async () => {
    const batch = await createCargoBatch(db, agent, {
      key: key("batch_kit"),
      carrierId,
      batchCode: "YW-2026-001",
      destinationLocalityId: "dushanbe",
      transportMode: "land",
      bookedAt: T_BOOK,
      etaAt: T_ETA,
      billableCostMinor: 40_00,
    });
    expect(batch.outcome).toBe("applied");
    if (batch.outcome !== "applied") throw new Error("batch failed");

    await defineKitComponents(db, agent, {
      orderRef: "ORD-KIT-1",
      itemRef: "ITEM-DRILL-SET",
      components: [
        { componentCode: "drill_body", requiredQty: 1 },
        { componentCode: "battery_pack", requiredQty: 1 },
      ],
    });

    const p1 = await attachParcelToBatch(db, agent, {
      key: key("p1_attach"),
      batchId: batch.batchId,
      orderRef: "ORD-KIT-1",
      itemRef: "ITEM-DRILL-SET",
      componentCode: "drill_body",
      requiredQty: 1,
      affectedQty: 1,
      parcelCode: "PCL-001-A",
      bookedAt: T_BOOK,
      attributableCostMinor: 25_00,
    });
    const p2 = await attachParcelToBatch(db, agent, {
      key: key("p2_attach"),
      batchId: batch.batchId,
      orderRef: "ORD-KIT-1",
      itemRef: "ITEM-DRILL-SET",
      componentCode: "battery_pack",
      requiredQty: 1,
      affectedQty: 1,
      parcelCode: "PCL-001-B",
      bookedAt: T_BOOK,
      attributableCostMinor: 15_00,
    });
    expect(p1.outcome).toBe("applied");
    expect(p2.outcome).toBe("applied");
    if (p1.outcome !== "applied" || p2.outcome !== "applied") throw new Error("attach failed");

    // Carrier booking is NOT acceptance
    const atBook = await getOrderKitStatus(db, "ORD-KIT-1", "ITEM-DRILL-SET", T_BOOK);
    expect(atBook.parcels[0]?.tracking.isBookedOnly).toBe(true);
    expect(atBook.parcels[0]?.tracking.isAccepted).toBe(false);
    expect(atBook.kitStatus).toBe("pending");

    // Parcel 1 progresses all the way through acceptance -> arrival -> release
    const p1Acc = await recordParcelMilestone(db, agent, {
      key: key("p1_acc"),
      parcelId: p1.parcelId,
      expectedRevision: 1,
      kind: "carrier_acceptance",
      occurredAt: T_ACCEPT,
      trackingCode: "TRK-A-1",
    });
    expect(p1Acc.outcome).toBe("applied");

    const p1Arr = await recordParcelMilestone(db, agent, {
      key: key("p1_arr"),
      parcelId: p1.parcelId,
      expectedRevision: 2,
      kind: "arrival",
      occurredAt: T_ARRIVE,
      evidenceRef: "ev_carrier_manifest_a",
    });
    expect(p1Arr.outcome).toBe("applied");
    if (p1Arr.outcome !== "applied") throw new Error("p1 arrival failed");
    expect(p1Arr.custodyState).toBe("arrived_unreleased");

    const p1Rel = await recordParcelMilestone(db, owner, {
      key: key("p1_rel"),
      parcelId: p1.parcelId,
      expectedRevision: 3,
      kind: "release",
      occurredAt: T_RELEASE,
    });
    expect(p1Rel.outcome).toBe("applied");

    // 1 of 2 required parcels arrived & released -> complete kit MUST stay pending!
    const halfKit = await getOrderKitStatus(db, "ORD-KIT-1", "ITEM-DRILL-SET", T_RELEASE);
    expect(halfKit.kitStatus).toBe("pending");
    expect(halfKit.kitReadyAndSellable).toBe(false);
    expect(halfKit.allComponentsArrived).toBe(false);

    // Parcel 2 arrives (NOT yet released) -> kit is arrived_pending_release, STILL NOT ready/sellable
    await recordParcelMilestone(db, agent, {
      key: key("p2_arr"),
      parcelId: p2.parcelId,
      expectedRevision: 1,
      kind: "arrival",
      occurredAt: T_ARRIVE,
      evidenceRef: "ev_carrier_manifest_b",
    });
    const arrivedNotReleased = await getOrderKitStatus(db, "ORD-KIT-1", "ITEM-DRILL-SET", T_ARRIVE);
    expect(arrivedNotReleased.allComponentsArrived).toBe(true);
    expect(arrivedNotReleased.kitStatus).toBe("arrived_pending_release");
    expect(arrivedNotReleased.kitReadyAndSellable).toBe(false);

    // Parcel 2 released -> complete kit now becomes ready_for_handover
    await recordParcelMilestone(db, owner, {
      key: key("p2_rel"),
      parcelId: p2.parcelId,
      expectedRevision: 2,
      kind: "release",
      occurredAt: T_RELEASE,
    });
    const fullKit = await getOrderKitStatus(db, "ORD-KIT-1", "ITEM-DRILL-SET", T_RELEASE);
    expect(fullKit.kitStatus).toBe("ready_for_handover");
    expect(fullKit.kitReadyAndSellable).toBe(true);
    expect(fullKit.totalAttributableCostMinor).toBe(40_00);
  }, 15_000);

  it("caps schematic ETA below 100% and shows uncertainty when ETA passes without verified carrier arrival (never GPS)", async () => {
    const batch = await createCargoBatch(db, owner, {
      key: key("batch_eta"),
      carrierId,
      batchCode: "YW-2026-002",
      destinationLocalityId: "dushanbe",
      transportMode: "air",
      bookedAt: T_BOOK,
      etaAt: T_ETA,
    });
    if (batch.outcome !== "applied") throw new Error("batch failed");

    const p = await attachParcelToBatch(db, owner, {
      key: key("p_eta"),
      batchId: batch.batchId,
      orderRef: "ORD-ETA-1",
      itemRef: "ITEM-WATCH",
      requiredQty: 1,
      affectedQty: 1,
      parcelCode: "PCL-ETA-1",
      bookedAt: T_BOOK,
      etaAt: T_ETA,
    });
    if (p.outcome !== "applied") throw new Error("attach failed");

    await recordParcelMilestone(db, owner, {
      key: key("p_eta_disp"),
      parcelId: p.parcelId,
      expectedRevision: 1,
      kind: "dispatch",
      occurredAt: T_DISPATCH,
      trackingCode: "AIR-999",
    });

    // Tracking update cannot mark arrival or release
    const trk = await recordParcelMilestone(db, agent, {
      key: key("p_eta_trk"),
      parcelId: p.parcelId,
      expectedRevision: 2,
      kind: "tracking_update",
      occurredAt: T_AFTER_ETA,
    });
    expect(trk.outcome).toBe("applied");
    if (trk.outcome !== "applied") throw new Error("tracking update failed");
    expect(trk.custodyState).toBe("in_transit");
    const candidates = await db.prepare("SELECT json_extract(payload, '$.kind') AS kind FROM outbox_events WHERE event_type = ?")
      .bind(SHOP_CUSTOMER_NOTICE_SOURCE).all<{ kind: string }>();
    expect(candidates.results).toEqual([{ kind: "parcel_dispatched" }]); // ordinary tracking update is not a delay.

    // Past ETA without verified arrival -> indeterminate, < 100%, never arrived/completed
    const status = await getOrderKitStatus(db, "ORD-ETA-1", "ITEM-WATCH", T_AFTER_ETA);
    const display = status.parcels[0]?.tracking;
    expect(display).toBeDefined();
    expect(display?.schematic.isSchematic).toBe(true);
    expect(display?.schematic.isGps).toBe(false);
    expect(display?.schematic.progressPct).toBeLessThan(100);
    expect(display?.schematic.indeterminate).toBe(true);
    expect(display?.schematic.uncertaintyReason).toBe("eta_passed_without_verified_arrival");
    expect(display?.isArrived).toBe(false);
    expect(status.kitReadyAndSellable).toBe(false);

    // Release before arrival is rejected
    const badRel = await recordParcelMilestone(db, owner, {
      key: key("p_eta_bad_rel"),
      parcelId: p.parcelId,
      expectedRevision: 3,
      kind: "release",
      occurredAt: T_AFTER_ETA,
    });
    expect(badRel.outcome).toBe("invalid");

    // Contradiction check on pure helper: ETA before dispatch freezes estimate
    const contradicted = computeTrackingDisplay(
      {
        custody_state: "in_transit",
        booked_at: T_BOOK,
        accepted_at: T_ACCEPT,
        dispatched_at: T_AFTER_ETA,
        arrived_at: null,
        released_at: null,
        eta_at: T_ETA,
        estimate_frozen: 0,
      },
      T_AFTER_ETA,
    );
    expect(contradicted.schematic.frozen).toBe(true);
    expect(contradicted.schematic.indeterminate).toBe(true);
    expect(contradicted.schematic.uncertaintyReason).toBe("eta_contradicts_milestone");
  }, 15_000);

  it("supports multiple orders sharing one batch and manual split arrival across two batches with exact qty and zero duplicate cost", async () => {
    const b1 = await createCargoBatch(db, agent, {
      key: key("b_split_1"),
      carrierId,
      batchCode: "YW-2026-010",
      destinationLocalityId: "dushanbe",
      transportMode: "land",
      bookedAt: T_BOOK,
      etaAt: T_ETA,
    });
    const b2 = await createCargoBatch(db, agent, {
      key: key("b_split_2"),
      carrierId,
      batchCode: "YW-2026-011",
      destinationLocalityId: "dushanbe",
      transportMode: "land",
      bookedAt: T_ACCEPT,
      etaAt: T_AFTER_ETA,
    });
    if (b1.outcome !== "applied" || b2.outcome !== "applied") throw new Error("batches failed");

    // Two different orders share batch 1
    const otherOrder = await attachParcelToBatch(db, agent, {
      key: key("ord_other"),
      batchId: b1.batchId,
      orderRef: "ORD-OTHER-2",
      itemRef: "ITEM-CUP",
      requiredQty: 1,
      affectedQty: 1,
      parcelCode: "PCL-OTHER-1",
      bookedAt: T_BOOK,
      attributableCostMinor: 10_00,
    });
    expect(otherOrder.outcome).toBe("applied");

    // ORD-SPLIT-1 needs 5 units: 3 units arrive in batch 1, 2 units in batch 2
    const split1 = await attachParcelToBatch(db, agent, {
      key: key("split_p1"),
      batchId: b1.batchId,
      orderRef: "ORD-SPLIT-1",
      itemRef: "ITEM-TILES",
      requiredQty: 5,
      affectedQty: 3,
      parcelCode: "PCL-SPLIT-A",
      bookedAt: T_BOOK,
      attributableCostMinor: 30_00,
    });
    const split2 = await attachParcelToBatch(db, agent, {
      key: key("split_p2"),
      batchId: b2.batchId,
      orderRef: "ORD-SPLIT-1",
      itemRef: "ITEM-TILES",
      requiredQty: 5,
      affectedQty: 2,
      parcelCode: "PCL-SPLIT-B",
      bookedAt: T_ACCEPT,
      attributableCostMinor: 20_00,
    });
    if (split1.outcome !== "applied" || split2.outcome !== "applied") throw new Error("split attach failed");

    // First 3 units arrive & release -> 3 received, 2 outstanding, NOT full receipt
    await recordParcelMilestone(db, agent, {
      key: key("sp1_arr"),
      parcelId: split1.parcelId,
      expectedRevision: 1,
      kind: "arrival",
      occurredAt: T_ARRIVE,
      evidenceRef: "ev_b1_manifest",
    });
    await recordParcelMilestone(db, owner, {
      key: key("sp1_rel"),
      parcelId: split1.parcelId,
      expectedRevision: 2,
      kind: "release",
      occurredAt: T_RELEASE,
    });

    const partial = await getOrderKitStatus(db, "ORD-SPLIT-1", "ITEM-TILES", T_RELEASE);
    expect(partial.kitStatus).toBe("pending");
    expect(partial.kitReadyAndSellable).toBe(false);
    expect(partial.components[0]?.releasedQty).toBe(3);
    expect(partial.components[0]?.outstandingQty).toBe(2);
    expect(partial.totalAttributableCostMinor).toBe(50_00);
  }, 15_000);
});
