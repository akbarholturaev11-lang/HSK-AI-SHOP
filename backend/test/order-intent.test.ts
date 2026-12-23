// Step 9.1: Guarded single-item order & custom inquiry intent command
// against real local D1 (Miniflare).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { applyMigrations, localD1 } from "./helpers";
import {
  registerAccountObligation,
  requestAccountDeletion,
} from "../src/account/deletion";
import {
  revokeNotificationBinding,
  stagePendingNotificationBinding,
  verifyAndSwitchNotificationDestination,
} from "../src/notifications/channels";
import {
  getOrderIntentForCustomer,
  listOrderIntentsForCustomer,
  listOrderMaterialEventsForCustomer,
  submitOrderIntent,
} from "../src/orders/intent";

let mf: Miniflare;
let db: D1Database;

const NOW = new Date("2026-12-19T08:00:00.000Z");

async function seedCustomer(customerId: string): Promise<void> {
  const nowIso = NOW.toISOString();
  await db
    .prepare(
      `INSERT INTO customers (
         id, status, terms_version, privacy_version, acknowledged_at,
         min_revocation_epoch, created_at, updated_at
       ) VALUES (?, 'active', 'terms-v1', 'privacy-v1', ?, 0, ?, ?)`,
    )
    .bind(customerId, nowIso, nowIso, nowIso)
    .run();
}

async function activateChannel(
  customerId: string,
  channel: "telegram" | "web",
  destinationKey: string,
  expectedRevision = 0,
): Promise<number> {
  const staged = await stagePendingNotificationBinding(
    db,
    {
      customerId,
      channel,
      destinationKey,
      evidenceRef: `ev_${destinationKey}`,
      evidenceProof: `proof_${destinationKey}`,
    },
    NOW,
  );
  if (!staged.staged) throw new Error(`stage failed: ${staged.errorCode}`);
  const verified = await verifyAndSwitchNotificationDestination(
    db,
    {
      customerId,
      pendingBindingId: staged.bindingId,
      expectedRevision,
      verificationEvidenceRef: `ver_${destinationKey}`,
      verificationProof: `vproof_${destinationKey}`,
    },
    NOW,
  );
  if (!verified.switched) throw new Error(`verify failed: ${verified.errorCode}`);
  return verified.bindingRevision;
}

async function seedPublishedCatalog(): Promise<{
  chinaSkuId: string;
  laklakOnlySkuId: string;
}> {
  const nowIso = NOW.toISOString();
  const productId = "prd_hsk1_workbook";
  const chinaSkuId = "sku_hsk1_wb_pack1";
  const laklakOnlySkuId = "sku_hsk1_wb_laklak";
  const chinaOfferId = "ofr_hsk1_china_01";
  const laklakOfferId = "ofr_hsk1_laklak_01";

  await db.batch([
    db
      .prepare(
        `INSERT INTO products (
           id, slug, title_tj, title_ru, scope, category_ids, tags, status,
           created_by, created_at, updated_at, revision, last_operation_key
         ) VALUES (?, 'hsk1-workbook', 'Дафтари HSK 1', 'Рабочая тетрадь HSK 1',
                   'educational', '["cat_books"]', '["hsk1"]', 'PUBLISHED',
                   'owner-1', ?, ?, 1, 'op_seed_prod_0001')`,
      )
      .bind(productId, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO skus (
           id, product_id, variant_key, variant_attributes, pack_qty, status,
           created_by, created_at, updated_at, revision, last_operation_key
         ) VALUES (?, ?, 'pack=1', '{"edition":"standard"}', 1, 'ACTIVE',
                   'owner-1', ?, ?, 1, 'op_seed_sku_0001')`,
      )
      .bind(chinaSkuId, productId, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO skus (
           id, product_id, variant_key, variant_attributes, pack_qty, status,
           created_by, created_at, updated_at, revision, last_operation_key
         ) VALUES (?, ?, 'pack=2', '{"edition":"local"}', 2, 'ACTIVE',
                   'owner-1', ?, ?, 1, 'op_seed_sku_0002')`,
      )
      .bind(laklakOnlySkuId, productId, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO offers (
           id, sku_id, channel, status, price_tjs_minor, availability_state,
           available_qty, observed_at, eta_min_days, eta_max_days,
           created_by, created_at, updated_at, revision, last_operation_key
         ) VALUES (?, ?, 'china', 'PUBLISHED', 12500, 'in_stock', 20, ?, 25, 35,
                   'owner-1', ?, ?, 1, 'op_seed_ofr_0001')`,
      )
      .bind(chinaOfferId, chinaSkuId, nowIso, nowIso, nowIso),
    db
      .prepare(
        `INSERT INTO offers (
           id, sku_id, channel, status, price_tjs_minor, availability_state,
           available_qty, observed_at, eta_min_days, eta_max_days,
           created_by, created_at, updated_at, revision, last_operation_key
         ) VALUES (?, ?, 'laklak', 'PUBLISHED', 14000, 'in_stock', 5, ?, 1, 2,
                   'owner-1', ?, ?, 1, 'op_seed_ofr_0002')`,
      )
      .bind(laklakOfferId, laklakOnlySkuId, nowIso, nowIso, nowIso),
  ]);

  return { chinaSkuId, laklakOnlySkuId };
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
});

afterEach(async () => {
  await mf?.dispose();
});

describe("9.1 Guarded single-item order & inquiry intent command", () => {
  it("concurrently submits the same logical intent from browser and Mini App and keeps exactly one intent and item", async () => {
    await seedCustomer("cust_dual_host_01");
    const rev = await activateChannel("cust_dual_host_01", "telegram", "tg_chat_dual_01");
    const { chinaSkuId } = await seedPublishedCatalog();

    const clientBrowser = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const clientMiniApp = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;

    const [resBrowser, resMiniApp] = await Promise.all([
      submitOrderIntent(
        clientBrowser,
        {
          customerId: "cust_dual_host_01",
          intentKey: "intent_dual_host_0001",
          originHost: "browser",
          expectedNotificationRevision: rev,
          items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 3 }],
        },
        NOW,
      ),
      submitOrderIntent(
        clientMiniApp,
        {
          customerId: "cust_dual_host_01",
          intentKey: "intent_dual_host_0001",
          originHost: "miniapp",
          expectedNotificationRevision: rev,
          items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 3 }],
        },
        NOW,
      ),
    ]);

    expect(resBrowser.ok).toBe(true);
    expect(resMiniApp.ok).toBe(true);
    if (!resBrowser.ok || !resMiniApp.ok) return;

    expect([resBrowser.outcome, resMiniApp.outcome].sort()).toEqual(["created", "replayed"]);
    expect(resBrowser.order.id).toBe(resMiniApp.order.id);
    expect(resBrowser.order.orderRef).toBe(resMiniApp.order.orderRef);
    expect(resBrowser.item.id).toBe(resMiniApp.item.id);
    expect(resBrowser.order.contractModel).toBe("salam_forward");
    expect(resBrowser.order.quotedTotalTjsMinor).toBe(37500);
    expect(resBrowser.item.quantity).toBe(3);
    expect(resBrowser.item.unitPriceTjsMinor).toBe(12500);
    expect(resBrowser.item.lineTotalTjsMinor).toBe(37500);
    expect(resBrowser.order.paymentState).toBe("not_started");
    expect(resBrowser.order.procurementState).toBe("not_started");
    expect(resBrowser.order.logisticsState).toBe("not_started");

    const orderCount = await db
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?")
      .bind("cust_dual_host_01")
      .first<{ n: number }>();
    const itemCount = await db
      .prepare("SELECT COUNT(*) AS n FROM order_items WHERE customer_id = ?")
      .bind("cust_dual_host_01")
      .first<{ n: number }>();
    const eventCount = await db
      .prepare("SELECT COUNT(*) AS n FROM order_material_events WHERE order_id = ?")
      .bind(resBrowser.order.id)
      .first<{ n: number }>();

    expect(orderCount?.n).toBe(1);
    expect(itemCount?.n).toBe(1);
    expect(eventCount?.n).toBe(1);

    // Reusing the same intentKey with a changed quantity conflicts without mutating the order.
    const conflicting = await submitOrderIntent(
      db,
      {
        customerId: "cust_dual_host_01",
        intentKey: "intent_dual_host_0001",
        originHost: "browser",
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 4 }],
      },
      NOW,
    );
    expect(conflicting.ok).toBe(false);
    expect(conflicting.errorCode).toBe("intent_conflict");
  });

  it("rejects a new request when the notification channel is stale or revoked, while never blocking access to an existing order", async () => {
    await seedCustomer("cust_reach_01");
    await seedCustomer("cust_other_02");
    const rev1 = await activateChannel("cust_reach_01", "web", "wp_dev_01");
    const { chinaSkuId } = await seedPublishedCatalog();

    // 1. Existing order succeeds while channel rev 1 is active.
    const first = await submitOrderIntent(
      db,
      {
        customerId: "cust_reach_01",
        intentKey: "intent_existing_0001",
        originHost: "browser",
        expectedNotificationRevision: rev1,
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 1 }],
      },
      NOW,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // 2. Switch channel to Telegram (rev 2); a submission pinned to stale rev 1 fails with zero writes.
    const rev2 = await activateChannel("cust_reach_01", "telegram", "tg_chat_02", rev1);
    expect(rev2).toBe(2);

    const staleSwitch = await submitOrderIntent(
      db,
      {
        customerId: "cust_reach_01",
        intentKey: "intent_stale_rev_0001",
        originHost: "browser",
        expectedNotificationRevision: rev1,
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 1 }],
      },
      NOW,
    );
    expect(staleSwitch.ok).toBe(false);
    expect(staleSwitch.errorCode).toBe("stale_notification_channel");

    // 3. Revoke the last active channel; fresh submission is rejected with zero rows.
    const revoked = await revokeNotificationBinding(
      db,
      { customerId: "cust_reach_01", reason: "user_revoked" },
      NOW,
    );
    expect(revoked.revoked).toBe(true);

    const freshAfterRevoke = await submitOrderIntent(
      db,
      {
        customerId: "cust_reach_01",
        intentKey: "intent_after_revoke_01",
        originHost: "miniapp",
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 2 }],
      },
      NOW,
    );
    expect(freshAfterRevoke.ok).toBe(false);
    expect(freshAfterRevoke.errorCode).toBe("reachability_required");

    // Only the original order exists in D1.
    const allOrders = await db
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ?")
      .bind("cust_reach_01")
      .first<{ n: number }>();
    expect(allOrders?.n).toBe(1);

    // 4. Existing order remains fully accessible to its owner despite revoked channel!
    const existingRead = await getOrderIntentForCustomer(db, "cust_reach_01", first.order.id);
    expect(existingRead).not.toBeNull();
    expect(existingRead?.order.id).toBe(first.order.id);
    expect(existingRead?.items).toHaveLength(1);

    const existingList = await listOrderIntentsForCustomer(db, "cust_reach_01");
    expect(existingList).toHaveLength(1);

    const existingEvents = await listOrderMaterialEventsForCustomer(
      db,
      "cust_reach_01",
      first.order.id,
    );
    expect(existingEvents).toHaveLength(1);
    expect(existingEvents[0]?.eventType).toBe("order_intent_created");

    // Replaying the already-committed intentKey still returns the canonical order.
    const replayAfterRevoke = await submitOrderIntent(
      db,
      {
        customerId: "cust_reach_01",
        intentKey: "intent_existing_0001",
        originHost: "miniapp",
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 1 }],
      },
      NOW,
    );
    expect(replayAfterRevoke.ok).toBe(true);
    if (replayAfterRevoke.ok) {
      expect(replayAfterRevoke.outcome).toBe("replayed");
      expect(replayAfterRevoke.order.id).toBe(first.order.id);
    }

    // 5. Another customer cannot access the order.
    const foreignRead = await getOrderIntentForCustomer(db, "cust_other_02", first.order.id);
    expect(foreignRead).toBeNull();
  });

  it("enforces single-item boundary, blocks LakLak checkout in Shop, supports custom inquiry without invented SKU, and respects pending account deletion", async () => {
    await seedCustomer("cust_rules_01");
    await activateChannel("cust_rules_01", "telegram", "tg_chat_rules_01");
    const { chinaSkuId, laklakOnlySkuId } = await seedPublishedCatalog();

    // Mixed multi-SKU basket rejected before touching D1.
    const multiItem = await submitOrderIntent(
      db,
      {
        customerId: "cust_rules_01",
        intentKey: "intent_multi_item_01",
        originHost: "browser",
        items: [
          { kind: "china_catalog", skuId: chinaSkuId, quantity: 1 },
          { kind: "china_catalog", skuId: laklakOnlySkuId, quantity: 1 },
        ],
      },
      NOW,
    );
    expect(multiItem.ok).toBe(false);
    expect(multiItem.errorCode).toBe("multi_item_not_supported");

    // Invalid quantity rejected.
    const badQty = await submitOrderIntent(
      db,
      {
        customerId: "cust_rules_01",
        intentKey: "intent_bad_qty_0001",
        originHost: "browser",
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 0 }],
      },
      NOW,
    );
    expect(badQty.ok).toBe(false);
    expect(badQty.errorCode).toBe("invalid_quantity");

    // LakLak-only SKU cannot be ordered inside Shop checkout.
    const laklakAttempt = await submitOrderIntent(
      db,
      {
        customerId: "cust_rules_01",
        intentKey: "intent_laklak_0001",
        originHost: "browser",
        items: [{ kind: "china_catalog", skuId: laklakOnlySkuId, quantity: 1 }],
      },
      NOW,
    );
    expect(laklakAttempt.ok).toBe(false);
    expect(laklakAttempt.errorCode).toBe("offer_not_orderable");

    // The reference is already an owned, private and exact-intent image.
    await db.prepare(`INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type,
      byte_size, sha256, object_key, created_at, last_operation_key, custom_reference_intent_key, custom_reference_expires_at)
      VALUES ('ev_photo_001','listing_capture','customer','cust_rules_01','image/png',32,?,
        'evidence/order-intent-fixture',?,'seed_photo_001','intent_custom_0001',?)`)
      .bind("a".repeat(64), NOW.toISOString(), new Date(NOW.getTime() + 600000).toISOString()).run();
    // Custom inquiry succeeds without invented SKU, price, address, phone, or payment.
    const custom = await submitOrderIntent(
      db,
      {
        customerId: "cust_rules_01",
        intentKey: "intent_custom_0001",
        originHost: "miniapp",
        items: [
          {
            kind: "custom_inquiry",
            description: "Қалами хушнависии чинӣ, ранги сиёҳ",
            quantity: 2,
            preferences: "0.5mm",
            attachmentEvidenceIds: ["ev_photo_001"],
          },
        ],
      },
      NOW,
    );
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    expect(custom.order.orderKind).toBe("custom_inquiry");
    expect(custom.order.contractModel).toBe("wakalah_agency");
    expect(custom.order.quotedTotalTjsMinor).toBeNull();
    expect(custom.order.procurementState).toBe("sourcing");
    expect(custom.item.skuId).toBeNull();
    expect(custom.item.inquiryDescription).toBe("Қалами хушнависии чинӣ, ранги сиёҳ");
    expect(custom.item.attachmentEvidenceIds).toEqual(["ev_photo_001"]);

    // Pending account deletion blocks NEW submissions, while preserving read access to existing inquiry.
    await registerAccountObligation(
      db,
      { customerId: "cust_rules_01", kind: "active_order", refId: custom.order.id },
      NOW,
    );
    const del = await requestAccountDeletion(db, { customerId: "cust_rules_01" }, NOW);
    expect(del.status).toBe("pending_obligations");

    const blockedNew = await submitOrderIntent(
      db,
      {
        customerId: "cust_rules_01",
        intentKey: "intent_during_del_01",
        originHost: "browser",
        items: [{ kind: "china_catalog", skuId: chinaSkuId, quantity: 1 }],
      },
      NOW,
    );
    expect(blockedNew.ok).toBe(false);
    expect(blockedNew.errorCode).toBe("account_deletion_pending");

    const stillReadable = await getOrderIntentForCustomer(db, "cust_rules_01", custom.order.id);
    expect(stillReadable?.order.id).toBe(custom.order.id);

    // Append-only triggers prevent hard deletion of orders and tampering with material events.
    await expect(
      db.prepare("DELETE FROM orders WHERE id = ?").bind(custom.order.id).run(),
    ).rejects.toThrow(/orders cannot be hard-deleted/);
    await expect(
      db
        .prepare("UPDATE order_material_events SET reason = 'tampered' WHERE order_id = ?")
        .bind(custom.order.id)
        .run(),
    ).rejects.toThrow(/order_material_events is append-only/);
  });
});
