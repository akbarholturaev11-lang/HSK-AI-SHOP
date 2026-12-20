// Step 11.3. C09.1 & A04.3 Warehouse release readiness, genuine carrier identification,
// private recipient access, Salam seller-paid freight, and handover guard tests.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createCarrierService, createLocality } from "../src/carriers";
import {
  attachParcelToBatch,
  createCargoBatch,
  recordParcelMilestone,
} from "../src/logistics/batches";
import {
  confirmPhysicalHandover,
  getCustomerPickupView,
  markDeliveryOutcomeUnknown,
  prepareWarehouseRelease,
  recordReceiptReminder,
  requestCarrierDelivery,
} from "../src/logistics/release";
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
const T_ARRIVE = "2026-12-28T10:00:00.000Z";
const T_RELEASE = "2026-12-28T14:00:00.000Z";
const T_HANDOVER = "2026-12-29T11:00:00.000Z";

async function seedParcel(orderRef: string, itemRef: string, releaseToWarehouse: boolean): Promise<string> {
  const b = await createCargoBatch(db, agent, {
    key: key(`b_${orderRef}`),
    carrierId,
    batchCode: `YW-${orderRef}`,
    destinationLocalityId: "dushanbe",
    transportMode: "land",
    bookedAt: T_BOOK,
  });
  if (b.outcome !== "applied") throw new Error("batch seed failed");
  const p = await attachParcelToBatch(db, agent, {
    key: key(`p_${orderRef}`),
    batchId: b.batchId,
    orderRef,
    itemRef,
    requiredQty: 1,
    affectedQty: 1,
    parcelCode: `PCL-${orderRef}`,
    bookedAt: T_BOOK,
  });
  if (p.outcome !== "applied") throw new Error("parcel seed failed");
  if (releaseToWarehouse) {
    await recordParcelMilestone(db, agent, {
      key: key(`arr_${orderRef}`),
      parcelId: p.parcelId,
      expectedRevision: 1,
      kind: "arrival",
      occurredAt: T_ARRIVE,
      evidenceRef: "ev_carrier_arrival_01",
    });
    await recordParcelMilestone(db, owner, {
      key: key(`rel_${orderRef}`),
      parcelId: p.parcelId,
      expectedRevision: 2,
      kind: "release",
      occurredAt: T_RELEASE,
    });
  }
  return p.parcelId;
}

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
    .bind("ev_carrier_seed_000002", "a".repeat(64), "evidence/ev_carrier_seed_000002")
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
    pickupWarehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    pickupContact: "+992000000001",
    freeStorageDays: 5,
    evidenceRef: "ev_carrier_seed_000002",
  });
  if (car.outcome !== "applied") throw new Error("carrier seed failed");
  carrierId = car.id;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 11.3 C09.1 & A04.3 Warehouse release, carrier ID privacy & handover", () => {
  it("requires actual warehouse readiness, shows pickup details privately to authorized customer only, and preserves seller-paid Salam freight", async () => {
    // 1. Before warehouse release -> stays pending_readiness
    const parcelId = await seedParcel("ORD-REL-1", "ITEM-1", false);
    const beforeReady = await prepareWarehouseRelease(db, agent, {
      key: key("prep_early"),
      orderRef: "ORD-REL-1",
      itemRef: "ITEM-1",
      contractKind: "salam",
      authorizedCustomerRef: "cust_ali",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "name_and_phone",
      recipientName: "Али",
      recipientPhone: "+992900112233",
      salamFreightPaidBySeller: true,
      nowIso: T_BOOK,
    });
    expect(beforeReady.outcome).toBe("applied");
    if (beforeReady.outcome !== "applied") throw new Error("prep failed");
    expect(beforeReady.status).toBe("pending_readiness");
    expect(beforeReady.releaseInstructionsVisible).toBe(false);
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ?").bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(0);

    const aliEarly = await getCustomerPickupView(db, "cust_ali", "ORD-REL-1", "ITEM-1");
    expect(aliEarly.outcome).toBe("pending");

    // Rejects mandatory Salam self-pickup fee or shifting Salam freight off seller
    const badSalamFee = await prepareWarehouseRelease(db, agent, {
      key: key("prep_bad_salam"),
      orderRef: "ORD-REL-1",
      itemRef: "ITEM-1",
      contractKind: "salam",
      authorizedCustomerRef: "cust_ali",
      handoverMode: "self_pickup",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "phone_only",
      recipientPhone: "+992900112233",
      salamFreightPaidBySeller: true,
      optionalLastMileFeeMinor: 15_00,
      nowIso: T_RELEASE,
    });
    expect(badSalamFee.outcome).toBe("invalid");

    // 2. Now parcel actually arrives AND releases to warehouse
    await recordParcelMilestone(db, agent, {
      key: key("arr_rel1"),
      parcelId,
      expectedRevision: 1,
      kind: "arrival",
      occurredAt: T_ARRIVE,
      evidenceRef: "ev_carrier_arrival_rel1",
    });
    await recordParcelMilestone(db, owner, {
      key: key("rel_rel1"),
      parcelId,
      expectedRevision: 2,
      kind: "release",
      occurredAt: T_RELEASE,
    });

    const ready = await prepareWarehouseRelease(db, agent, {
      key: key("prep_ready"),
      orderRef: "ORD-REL-1",
      itemRef: "ITEM-1",
      contractKind: "salam",
      authorizedCustomerRef: "cust_ali",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "name_and_phone",
      recipientName: "Али",
      recipientPhone: "+992900112233",
      salamFreightPaidBySeller: true,
      nowIso: T_RELEASE,
      expectedRevision: 1,
    });
    expect(ready.outcome).toBe("applied");
    if (ready.outcome !== "applied") throw new Error("ready failed");
    expect(ready.status).toBe("ready_for_pickup");
    expect(await db.prepare("SELECT count(*) n FROM outbox_events WHERE event_type = ? AND json_extract(payload, '$.kind') = 'ready_for_pickup'")
      .bind(SHOP_CUSTOMER_NOTICE_SOURCE).first("n")).toBe(1);

    // Authorized customer sees pickup details
    const aliView = await getCustomerPickupView(db, "cust_ali", "ORD-REL-1", "ITEM-1");
    expect(aliView.outcome).toBe("ready");
    if (aliView.outcome !== "ready") throw new Error("expected ready view");
    expect(aliView.recipientName).toBe("Али");
    expect(aliView.recipientPhone).toBe("+992900112233");
    expect(aliView.salamFreightPaidBySeller).toBe(true);
    expect(aliView.hasSubstituteShopCode).toBe(false);

    // Another customer sees ZERO pickup details!
    const strangerView = await getCustomerPickupView(db, "cust_other", "ORD-REL-1", "ITEM-1");
    expect(strangerView.outcome).toBe("forbidden");
  }, 15_000);

  it("holds release when carrier QR is missing, refuses Shop substitute QR, and unlocks with genuine carrier QR", async () => {
    await seedParcel("ORD-QR-2", "ITEM-2", true);

    // Rejects Shop substitute QR
    const fakeShopQr = await prepareWarehouseRelease(db, agent, {
      key: key("prep_fake_qr"),
      orderRef: "ORD-QR-2",
      itemRef: "ITEM-2",
      contractKind: "custom_agency",
      authorizedCustomerRef: "cust_zarina",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "carrier_qr",
      carrierQrRef: "SHOP-QR-9999",
      salamFreightPaidBySeller: false,
      nowIso: T_RELEASE,
    });
    expect(fakeShopQr.outcome).toBe("invalid");

    // Missing carrier QR -> held_missing_carrier_id (no substitute code generated)
    const held = await prepareWarehouseRelease(db, agent, {
      key: key("prep_missing_qr"),
      orderRef: "ORD-QR-2",
      itemRef: "ITEM-2",
      contractKind: "custom_agency",
      authorizedCustomerRef: "cust_zarina",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "carrier_qr",
      carrierQrRef: null,
      salamFreightPaidBySeller: false,
      nowIso: T_RELEASE,
    });
    expect(held.outcome).toBe("applied");
    if (held.outcome !== "applied") throw new Error("held failed");
    expect(held.status).toBe("held_missing_carrier_id");

    const zarinaHeld = await getCustomerPickupView(db, "cust_zarina", "ORD-QR-2", "ITEM-2");
    expect(zarinaHeld.outcome).toBe("held_missing_carrier_id");
    if (zarinaHeld.outcome !== "held_missing_carrier_id") throw new Error("expected held");
    expect(zarinaHeld.hasSubstituteShopCode).toBe(false);

    // Genuine carrier-issued QR arrives -> unlocks privately for Zarina
    const unlocked = await prepareWarehouseRelease(db, agent, {
      key: key("prep_real_qr"),
      orderRef: "ORD-QR-2",
      itemRef: "ITEM-2",
      contractKind: "custom_agency",
      authorizedCustomerRef: "cust_zarina",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "carrier_qr",
      carrierQrRef: "YIWU-CARRIER-QR-88421",
      salamFreightPaidBySeller: false,
      nowIso: T_RELEASE,
      expectedRevision: 1,
    });
    expect(unlocked.outcome).toBe("applied");
    if (unlocked.outcome !== "applied") throw new Error("unlock failed");
    expect(unlocked.status).toBe("ready_for_pickup");

    const zarinaReady = await getCustomerPickupView(db, "cust_zarina", "ORD-QR-2", "ITEM-2");
    expect(zarinaReady.outcome).toBe("ready");
    if (zarinaReady.outcome !== "ready") throw new Error("expected ready");
    expect(zarinaReady.carrierQrRef).toBe("YIWU-CARRIER-QR-88421");
  }, 15_000);

  it("blocks competing dispatch on unknown delivery outcome, never marks receipt on reminder, and completes only on genuine handover evidence", async () => {
    await seedParcel("ORD-DEL-3", "ITEM-3", true);

    const prep = await prepareWarehouseRelease(db, agent, {
      key: key("prep_del3"),
      orderRef: "ORD-DEL-3",
      itemRef: "ITEM-3",
      contractKind: "salam",
      authorizedCustomerRef: "cust_farid",
      warehouseName: "Yiwu Express Dushanbe",
      warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
      warehouseContact: "+992000000001",
      requiredIdMode: "phone_only",
      recipientPhone: "+992911223344",
      salamFreightPaidBySeller: true,
      nowIso: T_RELEASE,
    });
    if (prep.outcome !== "applied") throw new Error("prep failed");

    // Request optional carrier-direct last-mile delivery (distinct from seller-paid Salam freight)
    const reqDel = await requestCarrierDelivery(db, agent, {
      key: key("req_del3"),
      releaseId: prep.releaseId,
      expectedRevision: 1,
      optionalLastMileFeeMinor: 25_00,
      occurredAt: T_RELEASE,
    });
    expect(reqDel.outcome).toBe("applied");
    if (reqDel.outcome !== "applied") throw new Error("reqDel failed");
    expect(reqDel.status).toBe("delivery_requested");

    // Delivery outcome becomes unknown -> competing dispatch MUST be blocked
    const unk = await markDeliveryOutcomeUnknown(db, agent, {
      key: key("unk_del3"),
      releaseId: prep.releaseId,
      expectedRevision: 2,
      occurredAt: T_RELEASE,
    });
    expect(unk.outcome).toBe("applied");

    const competing = await requestCarrierDelivery(db, agent, {
      key: key("competing_del3"),
      releaseId: prep.releaseId,
      expectedRevision: 3,
      optionalLastMileFeeMinor: 25_00,
      occurredAt: T_RELEASE,
    });
    expect(competing.outcome).toBe("blocked");

    // Receipt reminder fires -> NEVER marks handed_over!
    const rem = await recordReceiptReminder(db, agent, {
      key: key("rem_del3"),
      releaseId: prep.releaseId,
      expectedRevision: 3,
      sentAt: T_HANDOVER,
    });
    expect(rem.outcome).toBe("applied");
    if (rem.outcome !== "applied") throw new Error("rem failed");
    expect(rem.status).toBe("delivery_outcome_unknown");

    // Genuine physical handover evidence completes handover cleanly
    const done = await confirmPhysicalHandover(db, owner, {
      key: key("done_del3"),
      releaseId: prep.releaseId,
      expectedRevision: 4,
      handoverEvidenceRef: "ev_signed_carrier_handover_03",
      handedOverAt: T_HANDOVER,
    });
    expect(done.outcome).toBe("applied");
    if (done.outcome !== "applied") throw new Error("done failed");
    expect(done.status).toBe("handed_over");
  }, 15_000);
});
