// Step 8.1: Owner-scoped profile, product-level favorites, single default
// locality/address CAS guard, and immutable accepted-order address snapshots.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import {
  captureAcceptedOrderAddressSnapshot,
  createSavedAddress,
  deleteSavedAddress,
  getAcceptedOrderAddressSnapshot,
  getProfilePreferences,
  listFavorites,
  listLocalities,
  listSavedAddresses,
  maskPhoneForPreview,
  removeFavorite,
  saveFavorite,
  setDefaultAddress,
  setDefaultLocality,
  updateSavedAddress,
} from "../src/profile";
import { applyMigrations, localD1 } from "./helpers";

let mf: Miniflare;
let db: D1Database;

async function seedCustomerAndProducts() {
  const now = "2026-12-19T00:00:00.000Z";
  await db.batch([
    db
      .prepare("INSERT INTO customers (id, status, created_at, updated_at) VALUES (?, 'active', ?, ?)")
      .bind("cus_owner_a", now, now),
    db
      .prepare("INSERT INTO customers (id, status, created_at, updated_at) VALUES (?, 'active', ?, ?)")
      .bind("cus_owner_b", now, now),
    db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, scope, category_ids, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('prd_hsk1_book', 'hsk1-book', 'Китоби HSK 1', 'Учебник HSK 1', 'educational', '["cat_books"]', 'PUBLISHED', 'op_seed', ?, ?, 'op_seed_p1')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, scope, category_ids, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('prd_calligraphy_set', 'calligraphy-set', 'Маҷмуаи хаттотӣ', 'Набор для каллиграфии', 'educational', '["cat_writing"]', 'PUBLISHED', 'op_seed', ?, ?, 'op_seed_p2')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO products (id, slug, title_tj, title_ru, scope, category_ids, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('prd_flashcards_oos', 'flashcards-oos', 'Кортҳои HSK 3', 'Карточки HSK 3', 'educational', '["cat_memorization"]', 'PUBLISHED', 'op_seed', ?, ?, 'op_seed_p3')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO skus (id, product_id, variant_key, pack_qty, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('sku_hsk1_01', 'prd_hsk1_book', 'pack=1', 1, 'ACTIVE', 'op_seed', ?, ?, 'op_seed_s1')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO skus (id, product_id, variant_key, pack_qty, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('sku_cal_01', 'prd_calligraphy_set', 'pack=1', 1, 'ACTIVE', 'op_seed', ?, ?, 'op_seed_s2')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO skus (id, product_id, variant_key, pack_qty, status, created_by, created_at, updated_at, last_operation_key)
         VALUES ('sku_oos_01', 'prd_flashcards_oos', 'pack=1', 1, 'ACTIVE', 'op_seed', ?, ?, 'op_seed_s3')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO offers (id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, created_by, created_at, updated_at, last_operation_key)
         VALUES ('ofr_hsk1_laklak', 'sku_hsk1_01', 'laklak', 'PUBLISHED', 12000, 'in_stock', 8, 'op_seed', ?, ?, 'op_seed_o1')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO offers (id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, created_by, created_at, updated_at, last_operation_key)
         VALUES ('ofr_cal_china', 'sku_cal_01', 'china', 'PUBLISHED', 18500, 'unknown', NULL, 'op_seed', ?, ?, 'op_seed_o2')`,
      )
      .bind(now, now),
    db
      .prepare(
        `INSERT INTO offers (id, sku_id, channel, status, price_tjs_minor, availability_state, available_qty, created_by, created_at, updated_at, last_operation_key)
         VALUES ('ofr_oos_laklak', 'sku_oos_01', 'laklak', 'PUBLISHED', 9500, 'out_of_stock', 0, 'op_seed', ?, ?, 'op_seed_o3')`,
      )
      .bind(now, now),
  ]);
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedCustomerAndProducts();
});

afterEach(async () => {
  await mf?.dispose();
});

describe("8.1 favorites: product-level saves, idempotency, filters, and owner isolation", () => {
  it("double save creates exactly one favorite row", async () => {
    const first = await saveFavorite(db, "cus_owner_a", "prd_hsk1_book");
    const second = await saveFavorite(db, "cus_owner_a", "prd_hsk1_book");

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.favorite.id).toBe(first.favorite.id);

    const [c1, c2] = await Promise.all([
      saveFavorite(db, "cus_owner_a", "prd_calligraphy_set"),
      saveFavorite(db, "cus_owner_a", "prd_calligraphy_set"),
    ]);
    expect(c1.favorite.id).toBe(c2.favorite.id);

    const countRow = await db
      .prepare("SELECT COUNT(*) AS n FROM customer_favorites WHERE customer_id = 'cus_owner_a'")
      .first<{ n: number }>();
    expect(countRow?.n).toBe(2);
  });

  it("preserves out-of-stock saved items truthfully and filters by all / in_stock / china", async () => {
    await saveFavorite(db, "cus_owner_a", "prd_hsk1_book", "2026-12-19T01:00:00.000Z");
    await saveFavorite(db, "cus_owner_a", "prd_calligraphy_set", "2026-12-19T02:00:00.000Z");
    await saveFavorite(db, "cus_owner_a", "prd_flashcards_oos", "2026-12-19T03:00:00.000Z");

    const all = await listFavorites(db, "cus_owner_a", "all");
    expect(all.totalCount).toBe(3);
    expect(all.items).toHaveLength(3);
    expect(all.items.find((i) => i.productId === "prd_flashcards_oos")?.availability).toBe(
      "out_of_stock",
    );

    const inStock = await listFavorites(db, "cus_owner_a", "in_stock");
    expect(inStock.totalCount).toBe(3);
    expect(inStock.items.map((i) => i.productId)).toEqual(["prd_hsk1_book"]);

    const china = await listFavorites(db, "cus_owner_a", "china");
    expect(china.totalCount).toBe(3);
    expect(china.items.map((i) => i.productId)).toEqual(["prd_calligraphy_set"]);

    // Owner isolation: Customer B sees zero favorites and cannot remove Customer A's save.
    const otherList = await listFavorites(db, "cus_owner_b", "all");
    expect(otherList.totalCount).toBe(0);
    expect(await removeFavorite(db, "cus_owner_b", "prd_hsk1_book")).toEqual({ removed: false });
    expect((await listFavorites(db, "cus_owner_a", "all")).totalCount).toBe(3);
  });
});

describe("8.1 addresses: structured localities, single default race, and immutable order snapshots", () => {
  it("lists structured Tajikistan localities and masks phone previews", async () => {
    const localities = await listLocalities(db);
    expect(localities.length).toBeGreaterThanOrEqual(8);
    expect(localities[0]?.id).toBe("loc_dushanbe");
    expect(maskPhoneForPreview("+992 90 123 45 67")).toBe("+99290 **** 67");
  });

  it("competing default edits leave exactly one winner", async () => {
    const addr1 = await createSavedAddress(db, "cus_owner_a", {
      label: "Хона",
      recipientName: "Алишер",
      contactPhone: "+992901112233",
      localityId: "loc_dushanbe",
      streetDetails: "к. Рӯдакӣ 10",
    });
    const addr2 = await createSavedAddress(db, "cus_owner_a", {
      label: "Кор",
      recipientName: "Алишер",
      contactPhone: "+992901112244",
      localityId: "loc_khujand",
      streetDetails: "к. Исмоили Сомонӣ 5",
    });

    const clientA = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
    const clientB = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;

    const [resA, resB] = await Promise.all([
      setDefaultAddress(clientA, "cus_owner_a", addr1.id, 0),
      setDefaultAddress(clientB, "cus_owner_a", addr2.id, 0),
    ]);

    expect([resA.outcome, resB.outcome].sort()).toEqual(["applied", "conflict"]);
    const winnerId = resA.outcome === "applied" ? addr1.id : addr2.id;

    const prefs = await getProfilePreferences(db, "cus_owner_a");
    expect(prefs.defaultRevision).toBe(1);
    expect(prefs.defaultAddressId).toBe(winnerId);

    const addresses = await listSavedAddresses(db, "cus_owner_a");
    const defaults = addresses.filter((a) => a.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]?.id).toBe(winnerId);
  });

  it("allows saving a single default locality alone without forcing a residential address", async () => {
    const res = await setDefaultLocality(db, "cus_owner_a", "loc_bokhtar", 0);
    expect(res).toEqual({
      outcome: "applied",
      defaultRevision: 1,
      defaultLocalityId: "loc_bokhtar",
      defaultAddressId: null,
    });

    const prefs = await getProfilePreferences(db, "cus_owner_a");
    expect(prefs.defaultLocalityId).toBe("loc_bokhtar");
    expect(prefs.defaultAddressId).toBeNull();
    expect(await listSavedAddresses(db, "cus_owner_a")).toEqual([]);
  });

  it("editing or deleting a saved address cannot mutate accepted orders", async () => {
    const addr = await createSavedAddress(db, "cus_owner_a", {
      label: "Хона",
      recipientName: "Фарҳод",
      contactPhone: "+992935554433",
      localityId: "loc_dushanbe",
      streetDetails: "к. Айнӣ 48, хонаи 12",
      deliveryNote: "Пеш аз омадан занг занед",
    });

    const captured = await captureAcceptedOrderAddressSnapshot(
      db,
      "cus_owner_a",
      "ord_accepted_001",
      addr.id,
      "2026-12-19T05:00:00.000Z",
    );

    // Mutate the saved address completely, then delete it.
    const updated = await updateSavedAddress(db, "cus_owner_a", addr.id, {
      label: "Офис",
      recipientName: "Шахси дигар",
      contactPhone: "+992900000001",
      localityId: "loc_khujand",
      streetDetails: "Суроғаи нав 99",
      deliveryNote: "Эзоҳи нав",
    });
    expect(updated?.localityId).toBe("loc_khujand");

    const deleted = await deleteSavedAddress(db, "cus_owner_a", addr.id);
    expect(deleted).toEqual({ deleted: true });

    // Accepted order snapshot MUST remain completely unchanged.
    const snapshotAfter = await getAcceptedOrderAddressSnapshot(
      db,
      "cus_owner_a",
      "ord_accepted_001",
    );
    expect(snapshotAfter).toEqual(captured);
    expect(snapshotAfter?.localityId).toBe("loc_dushanbe");
    expect(snapshotAfter?.streetDetails).toBe("к. Айнӣ 48, хонаи 12");
    expect(snapshotAfter?.recipientName).toBe("Фарҳод");

    // DB-level immutability trigger rejects direct UPDATE/DELETE too.
    await expect(
      db
        .prepare("UPDATE accepted_order_address_snapshots SET recipient_name = 'hack' WHERE order_id = 'ord_accepted_001'")
        .run(),
    ).rejects.toThrow(/accepted_order_address_snapshot_immutable/);
  });

  it("enforces owner isolation on saved address updates and deletes", async () => {
    const addrA = await createSavedAddress(db, "cus_owner_a", {
      label: "Хона",
      recipientName: "Алишер",
      contactPhone: "+992901112233",
      localityId: "loc_dushanbe",
    });

    expect(await listSavedAddresses(db, "cus_owner_b")).toEqual([]);
    expect(
      await updateSavedAddress(db, "cus_owner_b", addrA.id, { label: "Hijacked" }),
    ).toBeNull();
    expect(await deleteSavedAddress(db, "cus_owner_b", addrA.id)).toEqual({ deleted: false });
    await expect(setDefaultAddress(db, "cus_owner_b", addrA.id, 0)).rejects.toThrow(
      /address_not_found/,
    );
  });
});
