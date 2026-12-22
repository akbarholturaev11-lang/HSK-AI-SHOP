// Step 11.4. C09.2 Single handover intent (pickup vs optional carrier delivery),
// race protection, direct-to-carrier fee consent, and unknown-dispatch guard tests.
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
  dispatchCarrierDelivery,
  openHandoverIntent,
  recordCarrierDeliveryWithdrawal,
  switchIntentToPickup,
  updateDeliveryFeeOrConsent,
} from "../src/logistics/delivery";
import { prepareWarehouseRelease } from "../src/logistics/release";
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
const T_DISPATCH = "2026-12-28T16:00:00.000Z";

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
    requiredQty: 1,
    affectedQty: 1,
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
    evidenceRef: "ev_arr_114",
  });
  await recordParcelMilestone(db, owner, {
    key: key(`rel_${orderRef}`),
    parcelId: p.parcelId,
    expectedRevision: 2,
    kind: "release",
    occurredAt: T_RELEASE,
  });
  const rel = await prepareWarehouseRelease(db, agent, {
    key: key(`wr_${orderRef}`),
    orderRef,
    itemRef: "ITEM-1",
    contractKind: "salam",
    authorizedCustomerRef: "cust_ali",
    warehouseName: "Yiwu Express Dushanbe",
    warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
    warehouseContact: "+992000000001",
    requiredIdMode: "phone_only",
    recipientPhone: "+992900112233",
    salamFreightPaidBySeller: true,
    nowIso: T_RELEASE,
  });
  if (rel.outcome !== "applied") throw new Error("release seed failed");
  return rel.releaseId;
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
    .bind("ev_carrier_seed_000003", "a".repeat(64), "evidence/ev_carrier_seed_000003")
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
    evidenceRef: "ev_carrier_seed_000003",
  });
  if (car.outcome !== "applied") throw new Error("carrier seed failed");
  carrierId = car.id;
});

afterEach(async () => {
  await mf.dispose();
});

describe("Step 11.4 C09.2 Single handover intent, direct last-mile fee consent & dispatch guard", () => {
  it("races carrier_delivery and self_pickup on the same release so only ONE proceeds, and marks fee as direct-to-carrier (never Shop revenue)", async () => {
    const releaseId = await seedReadyRelease("ORD-RACE-1");

    const [r1, r2] = await Promise.all([
      openHandoverIntent(db, agent, {
        key: key("race_del"),
        releaseId,
        carrierId,
        mode: "carrier_delivery",
        carrierCoversDestination: true,
        quotedFeeTjsMinor: 25_00,
        explicitConsent: true,
        occurredAt: T_RELEASE,
      }),
      openHandoverIntent(db, owner, {
        key: key("race_pick"),
        releaseId,
        carrierId,
        mode: "self_pickup",
        carrierCoversDestination: true,
        occurredAt: T_RELEASE,
      }),
    ]);

    const winners = [r1, r2].filter((r) => r.outcome === "applied");
    const losers = [r1, r2].filter((r) => r.outcome === "conflict");
    expect(winners.length).toBe(1);
    expect(losers.length).toBe(1);

    const winner = winners[0];
    if (winner?.outcome === "applied") {
      expect(winner.isShopRevenue).toBe(false);
      expect(winner.paidDirectlyToCarrierOnReceipt).toBe(true);
    }
  }, 15_000);

  it("blocks delivery on unknown fee or uncovered destination, and requires renewed explicit consent when carrier fee changes", async () => {
    const releaseId = await seedReadyRelease("ORD-FEE-2");

    // Uncovered destination -> blocked (use warehouse pickup)
    const uncovered = await openHandoverIntent(db, agent, {
      key: key("uncovered"),
      releaseId,
      carrierId,
      mode: "carrier_delivery",
      carrierCoversDestination: false,
      quotedFeeTjsMinor: 20_00,
      explicitConsent: true,
      occurredAt: T_RELEASE,
    });
    expect(uncovered.outcome).toBe("blocked");

    // Unknown fee -> blocked
    const unknownFee = await openHandoverIntent(db, agent, {
      key: key("unk_fee"),
      releaseId,
      carrierId,
      mode: "carrier_delivery",
      carrierCoversDestination: true,
      quotedFeeTjsMinor: null,
      explicitConsent: true,
      occurredAt: T_RELEASE,
    });
    expect(unknownFee.outcome).toBe("blocked");

    // Open with verified 20 TJS consented fee
    const opened = await openHandoverIntent(db, agent, {
      key: key("open_20"),
      releaseId,
      carrierId,
      mode: "carrier_delivery",
      carrierCoversDestination: true,
      quotedFeeTjsMinor: 20_00,
      explicitConsent: true,
      occurredAt: T_RELEASE,
    });
    expect(opened.outcome).toBe("applied");
    if (opened.outcome !== "applied") throw new Error("open failed");
    expect(opened.state).toBe("delivery_consented");

    // Carrier quotes different fee (30 TJS) without renewed consent -> resets to pending consent & blocks dispatch!
    const changed = await updateDeliveryFeeOrConsent(db, agent, {
      key: key("fee_30_no_consent"),
      intentId: opened.intentId,
      expectedRevision: 1,
      quotedFeeTjsMinor: 30_00,
      explicitConsent: false,
      occurredAt: T_RELEASE,
    });
    expect(changed.outcome).toBe("applied");
    if (changed.outcome !== "applied") throw new Error("fee change failed");
    expect(changed.state).toBe("delivery_quote_pending_consent");
    expect(changed.isShopRevenue).toBe(false);

    const blockedDispatch = await dispatchCarrierDelivery(db, agent, {
      key: key("disp_no_consent"),
      intentId: opened.intentId,
      expectedRevision: 2,
      dispatchEvidenceRef: "ev_disp_01",
      occurredAt: T_DISPATCH,
    });
    expect(blockedDispatch.outcome).toBe("blocked");

    // Customer gives renewed consent to 30 TJS -> dispatch succeeds
    const reconsented = await updateDeliveryFeeOrConsent(db, agent, {
      key: key("fee_30_consented"),
      intentId: opened.intentId,
      expectedRevision: 2,
      quotedFeeTjsMinor: 30_00,
      explicitConsent: true,
      occurredAt: T_DISPATCH,
    });
    expect(reconsented.outcome).toBe("applied");

    const dispatched = await dispatchCarrierDelivery(db, agent, {
      key: key("disp_ok"),
      intentId: opened.intentId,
      expectedRevision: 3,
      dispatchEvidenceRef: "ev_carrier_dispatch_30",
      occurredAt: T_DISPATCH,
    });
    expect(dispatched.outcome).toBe("applied");
    if (dispatched.outcome !== "applied") throw new Error("dispatch failed");
    expect(dispatched.state).toBe("delivery_dispatched");
  }, 15_000);

  it.each([false, true])("keeps carrier withdrawal unresolved after an ordinary fee update (explicit consent: %s)", async (explicitConsent) => {
    const releaseId = await seedReadyRelease("ORD-WITHDRAWAL-4");
    const opened = await openHandoverIntent(db, agent, {
      key: key("open_withdrawal"), releaseId, carrierId, mode: "carrier_delivery",
      carrierCoversDestination: true, quotedFeeTjsMinor: 25_00, explicitConsent: true, occurredAt: T_RELEASE,
    });
    if (opened.outcome !== "applied") throw new Error("open failed");
    const withdrawn = await recordCarrierDeliveryWithdrawal(db, agent, {
      key: key("withdraw_carrier"), intentId: opened.intentId, expectedRevision: 1, notifiedAt: T_DISPATCH,
    });
    if (withdrawn.outcome !== "applied") throw new Error("withdraw failed");
    expect(withdrawn.state).toBe("carrier_withdrawn_needs_resolution");

    const readIntent = () => db.prepare("SELECT * FROM handover_intents WHERE id = ?").bind(opened.intentId).first();
    const readEntries = async () => ({
      journal: (await db.prepare("SELECT action FROM operation_journal WHERE resource_id = ? ORDER BY result_revision").bind(opened.intentId).all()).results,
      audit: (await db.prepare("SELECT action FROM audit_events WHERE resource_id = ? ORDER BY id").bind(opened.intentId).all()).results,
      ledger: await db.prepare("SELECT COUNT(*) AS entries FROM ledger_entries").first(),
    });
    const held = await readIntent();
    const before = await readEntries();
    expect(held).toMatchObject({
      mode: "carrier_delivery", state: "carrier_withdrawn_needs_resolution", quoted_fee_tjs_minor: 2500,
      consented_fee_tjs_minor: 2500, fee_consented_at: T_RELEASE, customer_notified_at: T_DISPATCH,
      cancellation_verified_at: null, dispatch_evidence_ref: null, revision: 2,
    });

    const occurredAt = "2026-12-28T16:05:00.000Z";
    const feeUpdate = await updateDeliveryFeeOrConsent(db, agent, {
      key: key("change_after_withdrawal"), intentId: opened.intentId, expectedRevision: withdrawn.revision,
      quotedFeeTjsMinor: 40_00, explicitConsent, occurredAt,
    });
    // Read the actual current revision so a stale revision cannot mask a restored dispatch state.
    const afterFee = await readIntent();
    if (typeof afterFee?.revision !== "number") throw new Error("intent read failed");
    const secondDispatch = await dispatchCarrierDelivery(db, agent, {
      key: key("dispatch_after_withdrawal"), intentId: opened.intentId, expectedRevision: afterFee.revision,
      dispatchEvidenceRef: "synthetic_dispatch_not_performed", occurredAt,
    });
    expect({ feeUpdate: feeUpdate.outcome, dispatch: secondDispatch.outcome }).toEqual({
      feeUpdate: "blocked", dispatch: "blocked",
    });
    expect(await readIntent()).toEqual(held);
    expect(await readEntries()).toEqual(before);

    const verifiedPickup = await switchIntentToPickup(db, owner, {
      key: key("verified_pickup_after_withdrawal"), intentId: opened.intentId, expectedRevision: withdrawn.revision,
      verifiedCarrierCancellation: true, occurredAt,
    });
    expect(verifiedPickup).toMatchObject({ outcome: "applied", mode: "self_pickup", state: "pickup_active", revision: 3 });
    expect(await readIntent()).toMatchObject({
      mode: "self_pickup", state: "pickup_active", cancellation_verified_at: occurredAt,
      dispatch_evidence_ref: null, quoted_fee_tjs_minor: 2500, consented_fee_tjs_minor: 2500, direct_to_carrier_only: 1,
    });
  }, 15_000);

  it("blocks duplicate dispatch and unverified pickup switch on dispatch_outcome_unknown, and reconciles carrier withdrawal explicitly", async () => {
    const releaseId = await seedReadyRelease("ORD-UNK-3");

    const opened = await openHandoverIntent(db, agent, {
      key: key("open_unk3"),
      releaseId,
      carrierId,
      mode: "carrier_delivery",
      carrierCoversDestination: true,
      quotedFeeTjsMinor: 25_00,
      explicitConsent: true,
      occurredAt: T_RELEASE,
    });
    if (opened.outcome !== "applied") throw new Error("open failed");

    // Dispatch outcome unknown
    const unk = await dispatchCarrierDelivery(db, agent, {
      key: key("disp_unk3"),
      intentId: opened.intentId,
      expectedRevision: 1,
      outcomeUnknown: true,
      occurredAt: T_DISPATCH,
    });
    expect(unk.outcome).toBe("applied");
    if (unk.outcome !== "applied") throw new Error("unk failed");
    expect(unk.state).toBe("dispatch_outcome_unknown");

    // Duplicate dispatch MUST be blocked
    const dup = await dispatchCarrierDelivery(db, agent, {
      key: key("disp_dup3"),
      intentId: opened.intentId,
      expectedRevision: 2,
      dispatchEvidenceRef: "ev_dup",
      occurredAt: T_DISPATCH,
    });
    expect(dup.outcome).toBe("blocked");

    // Switching to pickup WITHOUT verified carrier cancellation MUST be blocked
    const unsafeSwitch = await switchIntentToPickup(db, agent, {
      key: key("sw_unsafe3"),
      intentId: opened.intentId,
      expectedRevision: 2,
      verifiedCarrierCancellation: false,
      occurredAt: T_DISPATCH,
    });
    expect(unsafeSwitch.outcome).toBe("blocked");

    // Carrier withdraws service -> explicit resolution state (not silent downgrade/completion)
    const withdrawn = await recordCarrierDeliveryWithdrawal(db, agent, {
      key: key("wd_3"),
      intentId: opened.intentId,
      expectedRevision: 2,
      notifiedAt: T_DISPATCH,
    });
    expect(withdrawn.outcome).toBe("applied");
    if (withdrawn.outcome !== "applied") throw new Error("withdraw failed");
    expect(withdrawn.state).toBe("carrier_withdrawn_needs_resolution");

    const unresolved = await switchIntentToPickup(db, agent, {
      key: key("sw_unreconciled_withdrawal"),
      intentId: opened.intentId,
      expectedRevision: 3,
      verifiedCarrierCancellation: false,
      occurredAt: T_DISPATCH,
    });
    expect(unresolved).toEqual({ outcome: "blocked", reason: "must_verify_no_competing_delivery_before_pickup" });
    expect(await db.prepare(`SELECT mode,state,consented_fee_tjs_minor,cancellation_verified_at,revision
      FROM handover_intents WHERE id=?`).bind(opened.intentId).first()).toEqual({
      mode: "carrier_delivery", state: "carrier_withdrawn_needs_resolution", consented_fee_tjs_minor: 2500,
      cancellation_verified_at: null, revision: 3,
    });

    // After verified cancellation/withdrawal, customer can cleanly switch to warehouse pickup
    const safeSwitch = await switchIntentToPickup(db, agent, {
      key: key("sw_safe3"),
      intentId: opened.intentId,
      expectedRevision: 3,
      verifiedCarrierCancellation: true,
      occurredAt: T_DISPATCH,
    });
    expect(safeSwitch.outcome).toBe("applied");
    if (safeSwitch.outcome !== "applied") throw new Error("safe switch failed");
    expect(safeSwitch.mode).toBe("self_pickup");
    expect(safeSwitch.state).toBe("pickup_active");
  }, 15_000);
});
