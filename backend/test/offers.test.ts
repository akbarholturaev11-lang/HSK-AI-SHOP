// Step 4.4: public offer projection with stockout routing (S01.03, S11.02a).
// Real local D1 with all migrations; offer facts are seeded directly because
// the fact-writing operations come with 4.6 and 13.3.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createOffer, createProduct, publishProduct, resolveSku, type Channel } from "../src/catalog";
import { enabledChannels, publicProduct, type PublicSku } from "../src/catalog/offers";
import { attachSource } from "../src/catalog/sources";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `ofr-test-key-${String(++n).padStart(6, "0")}`;
let owner: Principal;
let agent: Principal;
let productId: string;
let sku4: string;
let sku10: string;
const offers: Record<string, string> = {};

const NOW = new Date("2026-12-18T08:00:00.000Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3600 * 1000).toISOString();
const BOTH: ReadonlySet<Channel> = new Set<Channel>(["laklak", "china"]);
const LAKLAK_URL = "https://laklak.tj/product/123";

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<Principal> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

async function offer(skuId: string, channel: Channel): Promise<string> {
  const r = await createOffer(db, agent, { key: key(), skuId, channel });
  if (r.outcome !== "applied") throw new Error(r.outcome);
  return r.offerId;
}

interface Facts {
  status?: string;
  price?: number | null;
  availability?: "in_stock" | "out_of_stock" | "unknown";
  qty?: number | null;
  observed?: string | null;
  expires?: string | null;
  etaMin?: number | null;
  etaMax?: number | null;
  destination?: string | null;
}

async function facts(id: string, f: Facts) {
  await db
    .prepare(
      "UPDATE offers SET status = ?, price_tjs_minor = ?, availability_state = ?, available_qty = ?, observed_at = ?, expires_at = ?, eta_min_days = ?, eta_max_days = ?, destination_ref = ? WHERE id = ?",
    )
    .bind(
      f.status ?? "PUBLISHED",
      f.price === undefined ? 3900 : f.price,
      f.availability ?? "in_stock",
      f.qty === undefined ? 5 : f.qty,
      f.observed === undefined ? at(-1) : f.observed,
      f.expires === undefined ? at(24) : f.expires,
      f.etaMin === undefined ? null : f.etaMin,
      f.etaMax === undefined ? null : f.etaMax,
      f.destination === undefined ? null : f.destination,
      id,
    )
    .run();
}

const local = (f: Facts = {}) => facts(offers.l4 as string, { destination: LAKLAK_URL, ...f });
const china = (f: Facts = {}) => facts(offers.c4 as string, { price: 4500, etaMin: 14, etaMax: 21, qty: null, ...f });

async function card(channels: ReadonlySet<Channel> = BOTH): Promise<PublicSku> {
  const p = await publicProduct(db, "gel-pens", { now: NOW, channels });
  const s = p?.skus.find((x) => x.sku_id === sku4);
  if (s === undefined) throw new Error("no sku");
  return s;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  owner = await issue("owner", "akbarshoh");
  agent = await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]);
  const p = await createProduct(db, agent, { key: key(), slug: "gel-pens", titleTj: "Ручкаҳои гелӣ", titleRu: "Гелевые ручки", scope: "educational", categories: ["writing"], tags: ["hsk1"] });
  if (p.outcome !== "applied") throw new Error(p.outcome);
  productId = p.productId;
  const a = await resolveSku(db, agent, { key: key(), productId, attributes: { color: "black" }, packQty: 4 });
  const b = await resolveSku(db, agent, { key: key(), productId, attributes: { color: "black" }, packQty: 10 });
  if (a.outcome !== "created" || b.outcome !== "created") throw new Error("sku");
  sku4 = a.skuId;
  sku10 = b.skuId;
  expect((await publishProduct(db, owner, { key: key(), productId, expectedRevision: 1 })).outcome).toBe("applied");
  offers.l4 = await offer(sku4, "laklak");
  offers.c4 = await offer(sku4, "china");
  offers.c10 = await offer(sku10, "china");
});
afterEach(async () => {
  await mf?.dispose();
});

describe("routing", () => {
  it("fresh local stock wins; the eligible China offer is shown beside it", async () => {
    await local();
    await china();
    const s = await card();
    expect(s.primary).toBe("laklak");
    expect(s.route_reason).toBeUndefined();
    expect(s.offers.map((o) => o.channel)).toEqual(["laklak", "china"]);
    expect(s.offers[0]).toMatchObject({ sold_by: "laklak", price_tjs_minor: 3900, availability: "in_stock", available_qty: 5, fresh: true, action: { kind: "link_out", url: LAKLAK_URL } });
    expect(s.offers[1]).toMatchObject({ sold_by: "hsk_ai_shop", price_tjs_minor: 4500, eta_min_days: 14, eta_max_days: 21, action: { kind: "preorder" } });
  });

  it("verified local zero disables the LakLak action and routes the same SKU to China; restock restores local first", async () => {
    await local({ availability: "out_of_stock", qty: 0 });
    await china();
    let s = await card();
    expect(s).toMatchObject({ primary: "china", route_reason: "local_stockout" });
    expect(s.offers[0]).toMatchObject({ availability: "out_of_stock", action: null });
    expect(s.offers[0]?.available_qty).toBeUndefined();

    await local({ availability: "in_stock", qty: 0 });
    expect((await card()).route_reason).toBe("local_stockout");

    await local({ availability: "in_stock", qty: 3, observed: at(-0.5) });
    s = await card();
    expect(s.primary).toBe("laklak");
    expect(s.offers[0]?.available_qty).toBe(3);
  });

  it("unknown or stale is not zero: the LakLak card shows unknown, its action is off and nothing is routed", async () => {
    await local({ availability: "out_of_stock", qty: 0, observed: at(-30), expires: at(-6) });
    await china();
    let s = await card();
    expect(s.offers[0]).toMatchObject({ availability: "unknown", fresh: false, action: null });
    expect(s.route_reason).toBeUndefined();
    expect(s.primary).toBe("china");

    await local({ availability: "in_stock", qty: 7, observed: at(-30), expires: at(-6) });
    s = await card();
    expect(s.offers[0]).toMatchObject({ availability: "unknown", action: null });
    expect(s.offers[0]?.available_qty).toBeUndefined();

    await local({ availability: "unknown", qty: null });
    await china({ status: "DRAFT" });
    s = await card();
    expect(s.offers[0]).toMatchObject({ availability: "unknown", action: null });
    expect(s.primary).toBeNull();
  });

  it("routes only to the identical SKU's China offer", async () => {
    await local({ availability: "out_of_stock", qty: 0 });
    await facts(offers.c10 as string, { price: 9000, etaMin: 14, etaMax: 21, qty: null });
    const s = await card();
    expect(s.primary).toBeNull();
    expect(s.offers.map((o) => o.channel)).toEqual(["laklak"]);
    const ten = (await publicProduct(db, "gel-pens", { now: NOW, channels: BOTH }))?.skus.find((x) => x.sku_id === sku10);
    expect(ten?.primary).toBe("china");
  });

  it("an ineligible China offer is left out, not shown disabled, and no offer is fabricated", async () => {
    await local({ availability: "out_of_stock", qty: 0 });
    const cases: Facts[] = [
      { status: "DRAFT" },
      { status: "UNPUBLISHED" },
      { observed: at(-30), expires: at(-1) },
      { availability: "out_of_stock", qty: 0 },
      { availability: "unknown", qty: null },
      { price: null },
      { etaMin: null, etaMax: null },
    ];
    for (const c of cases) {
      await china(c);
      const s = await card();
      expect(s.offers.map((o) => o.channel)).toEqual(["laklak"]);
      expect(s.primary).toBeNull();
    }
    await china();
    expect((await card(new Set<Channel>(["laklak"]))).offers.map((o) => o.channel)).toEqual(["laklak"]);
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'new_orders'").run();
    expect((await card()).offers.map((o) => o.channel)).toEqual(["laklak"]);
  });

  it("a LakLak listing without a link or price keeps its action off", async () => {
    await local({ destination: null });
    expect((await card()).offers[0]?.action).toBeNull();
    await local({ price: null });
    expect((await card()).primary).toBeNull();
  });
});

describe("gates and privacy", () => {
  it("channels come from release flags; all off by default; the parent app needs its own China flag", () => {
    expect([...enabledChannels({}, "shop")]).toEqual([]);
    expect([...enabledChannels({ "catalog.laklak": false, "catalog.china": false }, "shop")]).toEqual([]);
    expect([...enabledChannels({ "catalog.laklak": true, "catalog.china": true }, "shop")].sort()).toEqual(["china", "laklak"]);
    expect([...enabledChannels({ "catalog.laklak": true, "catalog.china": true }, "parent")]).toEqual(["laklak"]);
    expect([...enabledChannels({ "catalog.china": true, "parent.china": true }, "parent")]).toEqual(["china"]);
  });

  it("with channels off nothing is offered", async () => {
    await local();
    await china();
    const s = await card(enabledChannels({}, "shop"));
    expect(s).toMatchObject({ offers: [], primary: null });
  });

  it("no private cost, source, evidence, actor or internal state reaches the public card", async () => {
    await db
      .prepare("INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, 'listing_capture', 'agent', 'codex-a', 'image/png', 10, ?, 'evidence/x', 'seed')")
      .bind("ev_privateprivateprivate1", "b".repeat(64))
      .run();
    const src = await attachSource(db, agent, {
      key: key(),
      skuId: sku4,
      provider: "1688",
      listingRef: "secret-listing",
      exactVariantRef: "v4",
      packQty: 4,
      attributes: { color: "black" },
      terms: { verifiedUrl: "https://detail.1688.com/offer/secret.html", originCountry: "CN", priceMinor: 98765, currency: "CNY" },
      observation: { evidenceRef: "ev_privateprivateprivate1", observedAt: NOW },
      now: NOW,
    });
    expect(src.outcome).toBe("applied");
    await local();
    await china();
    const p = await publicProduct(db, "gel-pens", { now: NOW, channels: BOTH });
    const text = JSON.stringify(p);
    for (const secret of ["98765", "1688", "secret", "ev_private", "codex", "agent:", "DRAFT", "PUBLISHED", "revision", "operation", "created_by", "cost"]) {
      expect(text).not.toContain(secret);
    }
    expect(Object.keys(p ?? {}).sort()).toEqual(["categories", "description_ru", "description_tj", "product_id", "skus", "slug", "tags", "title_ru", "title_tj"]);
    expect(p?.categories).toEqual(["writing"]);
    expect(p?.tags).toEqual(["hsk1"]);
  });

  it("a draft, unpublished or custom product has no public card", async () => {
    expect(await publicProduct(db, "missing", { now: NOW, channels: BOTH })).toBeNull();
    const custom = await createProduct(db, agent, { key: key(), slug: "custom-item", titleTj: "x", titleRu: "x", scope: "custom", categories: [] });
    expect(custom.outcome).toBe("applied");
    expect(await publicProduct(db, "custom-item", { now: NOW, channels: BOTH })).toBeNull();
    await db.prepare("UPDATE products SET status = 'UNPUBLISHED' WHERE id = ?").bind(productId).run();
    expect(await publicProduct(db, "gel-pens", { now: NOW, channels: BOTH })).toBeNull();
  });

  it("the database keeps link-out destinations to LakLak https links", async () => {
    await expect(db.prepare("UPDATE offers SET destination_ref = 'https://x.tj/a' WHERE id = ?").bind(offers.c4 as string).run()).rejects.toThrow(/CHECK/);
    await expect(db.prepare("UPDATE offers SET destination_ref = 'http://laklak.tj/a' WHERE id = ?").bind(offers.l4 as string).run()).rejects.toThrow(/CHECK/);
  });
});
