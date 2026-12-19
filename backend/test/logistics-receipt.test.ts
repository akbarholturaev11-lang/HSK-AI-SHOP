// Step 11.5. C09.3 Common per-unit receipt authority, 24h/72h/storage notices
// and direct-to-carrier storage responsibility tests.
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
import { prepareWarehouseRelease } from "../src/logistics/release";
import {
  evaluateReceiptNotices,
  openReceiptTracker,
  recordHandoverReceipt,
  reportStorageIssue,
  type HandoverReceiptRow,
} from "../src/logistics/receipt";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let owner: Principal;
let agent: Principal;
let customer: Principal;
let otherCustomer: Principal;
let carrierId: string;

let seq = 0;
const key = (p: string): string => `k_${p}_${String(++seq).padStart(16, "0")}`;

const T_BOOK = "2026-11-25T08:00:00.000Z";
const T_ARRIVE = "2026-12-01T08:00:00.000Z";
const T0 = "2026-12-01T10:00:00.000Z";
const T_24H = "2026-12-02T10:00:00.000Z";
const T_72H = "2026-12-04T10:00:00.000Z";
const T_120H = "2026-12-06T10:00:00.000Z";

async function seedReadyRelease(orderRef: string): Promise<string> {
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
    itemRef: "ITEM-1",
    requiredQty: 2,
    affectedQty: 2,
    parcelCode: `PCL-${orderRef}`,
    bookedAt: T_BOOK,
  });
  if (p.outcome !== "applied") throw new Error("parcel seed failed");
  await recordParcelMilestone(db, agent, {
    key: key(`arr_${orderRef}`),
    parcelId: p.parcelId,
    expectedRevision: 1,
    kind: "arrival",
    occurredAt: T_ARRIVE,
    evidenceRef: "ev_arr_115",
  });
  await recordParcelMilestone(db, owner, {
    key: key(`rel_${orderRef}`),
    parcelId: p.parcelId,
    expectedRevision: 2,
    kind: "release",
    occurredAt: T0,
  });
  const prep = await prepareWarehouseRelease(db, agent, {
    key: key(`wr_${orderRef}`),
    orderRef,
    itemRef: "ITEM-1",
    contractKind: "salam",
    authorizedCustomerRef: customer.ref,
    warehouseName: "Yiwu Express Dushanbe",
    warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    warehouseContact: "+992000000001",
    requiredIdMode: "phone_only",
    recipientPhone: "+992900112233",
    salamFreightPaidBySeller: true,
    nowIso: T0,
  });
  if (prep.outcome !== "applied") throw new Error(`seed release failed: ${prep.outcome}`);
  return prep.releaseId;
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
  const custCred = await issueCredential(db, { kind: "customer", ref: "cust_ali_01", ttlSeconds: 3600 });
  const otherCred = await issueCredential(db, { kind: "customer", ref: "cust_other_02", ttlSeconds: 3600 });
  const o = await resolveCredential(db, ownerCred.token);
  const a = await resolveCredential(db, agentCred.token);
  const c = await resolveCredential(db, custCred.token);
  const oc = await resolveCredential(db, otherCred.token);
  if (!o || !a || !c || !oc) throw new Error("failed to resolve credentials");
  owner = o;
  agent = a;
  customer = c;
  otherCustomer = oc;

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
    .bind("ev_carrier_seed_115", "a".repeat(64), "evidence/ev_carrier_seed_115")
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
    evidenceRef: "ev_carrier_seed_115",
  });
  if (car.outcome !== "applied") throw new Error("carrier seed failed");
  carrierId = car.id;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 11.5 C09.3 Per-unit receipt authority, 24h/72h/storage notices & storage responsibility", () => {
  it("completes only evidenced units on partial handover, ignores duplicate confirmation, and allows authenticated customer receipt", async () => {
    const releaseId = await seedReadyRelease("ORD-REC-1");
    const open = await openReceiptTracker(db, agent, {
      key: key("open_rec"),
      releaseId,
      totalUnits: 2,
      milestoneAt: T0,
    });
    expect(open.outcome).toBe("applied");
    if (open.outcome !== "applied") return;
    expect(open.receivedUnits).toBe(0);
    expect(open.remainingUnits).toBe(2);
    expect(open.status).toBe("open");

    // Partial carrier handover: 1 of 2 parcels
    const part1 = await recordHandoverReceipt(db, agent, {
      key: key("part1"),
      receiptId: open.receiptId,
      expectedRevision: open.revision,
      source: "carrier_handover",
      quantityReceived: 1,
      evidenceRef: "ev_carrier_parcel_1",
      occurredAt: "2026-12-01T12:00:00.000Z",
    });
    expect(part1.outcome).toBe("applied");
    if (part1.outcome !== "applied") return;
    expect(part1.receivedUnits).toBe(1);
    expect(part1.remainingUnits).toBe(1);
    expect(part1.status).toBe("partially_received");
    expect(part1.inferredCarrierFeePaid).toBe(false);

    // Duplicate confirmation with same evidenceRef MUST NOT reduce quantity twice
    const dup = await recordHandoverReceipt(db, agent, {
      key: key("part1_dup"),
      receiptId: open.receiptId,
      expectedRevision: part1.revision,
      source: "carrier_handover",
      quantityReceived: 1,
      evidenceRef: "ev_carrier_parcel_1",
      occurredAt: "2026-12-01T12:05:00.000Z",
    });
    expect(dup.outcome).toBe("duplicate_evidence");
    if (dup.outcome !== "duplicate_evidence") return;
    expect(dup.receivedUnits).toBe(1);
    expect(dup.remainingUnits).toBe(1);

    // Unauthorized customer cannot confirm receipt
    const unauth = await recordHandoverReceipt(db, otherCustomer, {
      key: key("unauth_cust"),
      receiptId: open.receiptId,
      expectedRevision: part1.revision,
      source: "customer_receipt",
      quantityReceived: 1,
      evidenceRef: "ev_unauth_cust",
      occurredAt: "2026-12-01T13:00:00.000Z",
    });
    expect(unauth.outcome).toBe("forbidden");

    // Authorized customer confirms remaining 1 unit when carrier confirmation unavailable
    const part2 = await recordHandoverReceipt(db, customer, {
      key: key("part2_cust"),
      receiptId: open.receiptId,
      expectedRevision: part1.revision,
      source: "customer_receipt",
      quantityReceived: 1,
      evidenceRef: "ev_customer_parcel_2",
      occurredAt: "2026-12-01T14:00:00.000Z",
    });
    expect(part2.outcome).toBe("applied");
    if (part2.outcome !== "applied") return;
    expect(part2.receivedUnits).toBe(2);
    expect(part2.remainingUnits).toBe(0);
    expect(part2.status).toBe("received");
  });

  it("sends 24h reminder and 72h attention + paid-storage notice combined when coincident, never completes by timer, and suppresses after receipt", async () => {
    const releaseId = await seedReadyRelease("ORD-NOT-2");
    const open = await openReceiptTracker(db, agent, {
      key: key("open_not"),
      releaseId,
      totalUnits: 1,
      milestoneAt: T0,
      paidStorageStartAt: T_72H,
    });
    if (open.outcome !== "applied") throw new Error("open failed");

    // At 24h: sends single 24h reminder, never marks received or forfeited
    const n24 = await evaluateReceiptNotices(db, agent, {
      key: key("eval_24"),
      receiptId: open.receiptId,
      expectedRevision: open.revision,
      nowIso: T_24H,
    });
    expect(n24.outcome).toBe("applied");
    if (n24.outcome !== "applied") return;
    expect(n24.sentNotices).toEqual(["reminder_24h"]);
    expect(n24.completedByTimer).toBe(false);
    expect(n24.forfeitedByTimer).toBe(false);
    expect(n24.status).toBe("open");
    expect(n24.remainingUnits).toBe(1);

    // Repeat at 24h: noop (no duplicate reminder)
    const n24Dup = await evaluateReceiptNotices(db, agent, {
      key: key("eval_24_dup"),
      receiptId: open.receiptId,
      expectedRevision: n24.revision,
      nowIso: T_24H,
    });
    expect(n24Dup.outcome).toBe("noop");

    // At 72h (coincident with paidStorageStartAt): combines attention_72h + paid_storage_started
    const n72 = await evaluateReceiptNotices(db, agent, {
      key: key("eval_72"),
      receiptId: open.receiptId,
      expectedRevision: n24.revision,
      nowIso: T_72H,
    });
    expect(n72.outcome).toBe("applied");
    if (n72.outcome !== "applied") return;
    expect(n72.sentNotices).toEqual(["attention_72h", "paid_storage_started"]);
    expect(n72.combined).toBe(true);
    expect(n72.completedByTimer).toBe(false);
    expect(n72.forfeitedByTimer).toBe(false);

    // Even at 120h without handover, DB row is STILL open (never completed/forfeited by timer)
    const rowBefore = await db
      .prepare("SELECT * FROM handover_receipts WHERE id = ?")
      .bind(open.receiptId)
      .first<HandoverReceiptRow>();
    expect(rowBefore?.status).toBe("open");
    expect(rowBefore?.received_units).toBe(0);

    // After genuine handover, notices are suppressed
    const rec = await recordHandoverReceipt(db, owner, {
      key: key("rec_full"),
      receiptId: open.receiptId,
      expectedRevision: n72.revision,
      source: "carrier_handover",
      quantityReceived: 1,
      evidenceRef: "ev_handover_full_2",
      occurredAt: T_120H,
    });
    if (rec.outcome !== "applied") throw new Error("rec failed");

    const suppressed = await evaluateReceiptNotices(db, agent, {
      key: key("eval_after_rec"),
      receiptId: open.receiptId,
      expectedRevision: rec.revision,
      nowIso: T_120H,
    });
    expect(suppressed.outcome).toBe("noop");
    if (suppressed.outcome !== "noop") return;
    expect(suppressed.suppressed).toBe(true);
    expect(suppressed.sentNotices).toEqual([]);
  });

  it("routes expired/disputed carrier storage to existing admin exception while preserving lawful pickup rights and zero Shop charge", async () => {
    const releaseId = await seedReadyRelease("ORD-STR-3");
    const open = await openReceiptTracker(db, agent, {
      key: key("open_str"),
      releaseId,
      totalUnits: 1,
      milestoneAt: T0,
      paidStorageStartAt: T_72H,
    });
    if (open.outcome !== "applied") throw new Error("open failed");

    const issue = await reportStorageIssue(db, agent, {
      key: key("str_issue"),
      receiptId: open.receiptId,
      expectedRevision: open.revision,
      occurredAt: T_120H,
    });
    expect(issue.outcome).toBe("applied");
    if (issue.outcome !== "applied") return;
    expect(issue.storageExceptionOpen).toBe(true);
    expect(issue.storageCollectedDirectlyByCarrier).toBe(true);
    expect(issue.isShopCharge).toBe(false);
    expect(issue.lawfulPickupRightsPreserved).toBe(true);
    expect(issue.titleTransferred).toBe(false);
  });
});
