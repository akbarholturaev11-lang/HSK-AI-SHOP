// The one call that takes a LakLak product to the website (owner decisions
// O1-O4, 2026-12-28), driven the way an agent drives it: over MCP.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import type { SavedProduct } from "@hsk-ai-shop/shared";
import { issueCredential, resolveCredential, revokeCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { editOffer } from "../src/catalog/admin";
import { AGENT_DAILY_PUBLICATIONS, AGENT_DAILY_TAKE_OFFS, createD1PricePolicy, publishWebsiteOffer } from "../src/catalog/publication";
import { laklakListing, saveProduct, supplierListing } from "../src/catalog/save-product";
import { uploadEvidence } from "../src/evidence/store";
import { updateFinanceSettings } from "../src/finance/capacity";
import { app } from "../src/index";
import { bindSkuMedia, reviewSkuMedia } from "../src/media";
import { recordVerifiedFxRate } from "../src/pricing/quote";
import { applyMigrations, localStack, seedOperators, testEnvBindings } from "./helpers";
import { encodeSquareVp8lWebp } from "./webp-fixture";

const ORIGIN = "http://localhost:5173";
const URL_RU = "https://laklak.tj/ru/products/900000000101";
const text = {
  slug: "hsk-1-cards", title_tj: "Кортҳои HSK 1", title_ru: "Карточки HSK 1",
  description_tj: "Кортҳои омӯзишӣ барои сатҳи HSK 1.", description_ru: "Учебные карточки для уровня HSK 1.",
  categories: ["memorization"], tags: ["hsk1"],
};
const variant = { pack_qty: 150, attributes: { level: "hsk1" } };

let mf: Miniflare, db: D1Database, media: R2Bucket;
let owner: Principal, ownerToken: string, agent: Principal, token: string, seq = 0;
const key = (tag = "op") => `save_${tag}_${String(++seq).padStart(14, "0")}`;

async function issue(kind: "owner" | "agent", ref: string, scopes: string[] = []) {
  const { token: secret } = await issueCredential(db, { kind, ref, ttlSeconds: 7 * 86400, scopes });
  const p = await resolveCredential(db, secret);
  if (p === null) throw new Error("no principal");
  return { p, secret };
}
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Uint8Array(32)]);
async function upload(p: Principal, type: "image/png" | "image/webp", bytes: Uint8Array): Promise<string> {
  const r = await uploadEvidence(db, media, p, { kind: "listing_capture", type, bytes, operationKey: key("ev") });
  if (r.outcome !== "applied") throw new Error(r.outcome);
  return r.record.id;
}
const shot = (p = agent) => upload(p, "image/png", new Uint8Array([...png, seq & 255, seq >> 8]));
const square = (p = agent, r = 200) => upload(p, "image/webp", encodeSquareVp8lWebp(800, { r, g: 40, b: seq & 255 }));
const listing = async (more: Record<string, unknown> = {}) => ({ url: URL_RU, price_tjs: 45.5, in_stock: true, evidence_id: await shot(), ...more });
const photo = async (from: "owner" | "supplier" = "owner") => ({ evidence_id: await square(), from, alt_tj: "Кортҳои HSK", alt_ru: "Карточки HSK" });
const complete = async () => ({ text, variant, laklak: await listing(), photo: await photo() });

const env = () => testEnvBindings({ SHOP_DB: db, SHOP_MEDIA: media, RELEASE_FLAGS: '{"catalog.laklak":true}' });
async function rpc(method: string, params?: unknown, secret = token) {
  const res = await app.request("/api/v1/agent/mcp", {
    method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method, ...(params === undefined ? {} : { params }) }),
  }, env());
  return ((await res.json()) as { result: Record<string, unknown> }).result;
}
async function call(args: Record<string, unknown>, operation_key = key(), secret = token) {
  const r = await rpc("tools/call", { name: "product_save", arguments: { operation_key, ...args } }, secret) as { isError: boolean; structuredContent: SavedProduct & { error?: { code: string } } };
  return { ...r.structuredContent, isError: r.isError };
}
const one = async <T>(sql: string, ...args: (string | number)[]) => (await db.prepare(sql).bind(...args).first<T>()) as T;
const count = async (table: string, where = "1") => (await one<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).n;
async function ownerPublishes(offerId: string) {
  const { revision } = await one<{ revision: number }>("SELECT revision FROM offers WHERE id = ?", offerId);
  return publishWebsiteOffer(db, owner, { key: key("own"), offerId, expectedRevision: revision, pricePolicy: createD1PricePolicy(db) });
}
// A notice that already used one of a day's numbers.
const shopDay = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
const seedNotice = (kind: "pub" | "off", n: number, day = shopDay()) => {
  const at = new Date().toISOString();
  return db.prepare(`INSERT INTO owner_alerts (id, dedupe_key, category, severity, channel, title, summary, canonical_action_path, state, cooldown_until, created_at, updated_at)
    VALUES (?, ?, 'report_digest', 'routine', 'telegram', 'fixture', 'fixture', '/admin/products', 'RESOLVED', ?, ?, ?)`).bind(`alt_${kind}${day}_${String(n).padStart(2, "0")}`, `fixture:${String(n)}`, at, at, at).run();
};
const numbered = async (n: number) => ({ text: { ...text, slug: `cards-${String(n)}`, title_ru: `Карточки ${String(n)}` }, variant, laklak: await listing({ url: `https://laklak.tj/ru/products/${String(910 + n)}` }), photo: await photo() });

beforeEach(async () => {
  ({ mf, db, media } = await localStack());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  ({ p: owner, secret: ownerToken } = await issue("owner", "akbarshoh"));
  ({ p: agent, secret: token } = await issue("agent", "claude", ["catalog.prepare", "jobs.run", "routine.work"]));
});
const withLimits = () => beforeEach(async () => {
  const limits = await updateFinanceSettings(db, owner, {
    key: key("fin"), expectedVersion: 0, budgetTjsMinor: null, protectedReserveTjsMinor: null,
    minMarginBps: 2000, targetMarginBps: 3000, effectiveAt: new Date().toISOString(),
  });
  expect(limits.outcome).toBe("applied");
});
afterEach(async () => { await mf?.dispose(); });

describe("from a link and a photo to the website", () => {
  withLimits();
  it("one call is enough, buyers see it, and the owner gets one notice that asks for nothing", async () => {
    const args = await complete(), operation = key();
    const saved = await call(args, operation);
    expect(saved).toMatchObject({ isError: false, on_website: true, url: `${ORIGIN}/p/hsk-1-cards`, price_tjs: 45.5, to_fix: [], waits_for_owner: [] });
    const page = await app.request("/api/v1/catalog/products/hsk-1-cards", {}, env());
    expect(page.status).toBe(200);
    expect(JSON.stringify(await page.json())).toContain(URL_RU);
    expect(await one("SELECT title, summary, state, severity, canonical_action_path AS path FROM owner_alerts")).toMatchObject({
      title: "Сайтга чиқди: Карточки HSK 1", summary: expect.stringContaining("45,50 сомони") as string,
      state: "RESOLVED", severity: "routine", path: `/admin/products?record=${String(saved.product_id)}`,
    });

    const notices = await app.request("/api/v1/owner/operations/history?view=all", { headers: { Cookie: `__Host-hsk_shop_owner=${ownerToken}` } }, env());
    expect(await notices.json()).toMatchObject({ items: [{ title: "Сайтга чиқди: Карточки HSK 1", action_path: `/admin/products?record=${String(saved.product_id)}` }] });

    // The answer was lost: the same call, under the same or a new key, writes nothing.
    const writes = await count("operation_journal");
    expect(await call(args, operation)).toEqual(saved);
    expect(await call(args)).toEqual(saved);
    expect(await count("operation_journal")).toBe(writes);
  });

  it("names everything that is missing in one answer and keeps what was right", async () => {
    const empty = await call({});
    expect(empty.on_website).toBe(false);
    expect(empty.to_fix.map((line) => line.split(":")[0])).toEqual(["text", "variant", "laklak or china", "photo"]);
    expect(await count("products")).toBe(0);

    const half = await call({ text, variant });
    expect(half.to_fix.map((line) => line.split(":")[0])).toEqual(["laklak or china", "photo"]);
    const png2 = await call({ product_id: half.product_id, laklak: await listing(), photo: { ...await photo(), evidence_id: await shot() } });
    expect(png2.to_fix).toEqual(["photo: send it as a square WebP, 480-2048 px, up to 1.5 MB", "photo: a square WebP of this exact item"]);
    // From here the listing link alone names the product.
    const done = await call({ laklak: await listing(), photo: await photo() });
    expect(done).toMatchObject({ product_id: half.product_id, on_website: true, to_fix: [] });
  });

  it("keeps it private when asked, and explains a wrong category or link", async () => {
    const wrong = await call({ ...await complete(), text: { ...text, categories: ["toys"] } });
    expect(wrong.to_fix).toEqual(["text: categories must be from: writing, memorization, books, sets"]);
    const link = await call({ ...await complete(), laklak: await listing({ url: "https://laklak.tj/ru/search?q=hsk" }) });
    expect(link.to_fix[0]).toContain("must be a product page");
    const hidden = await call({ ...await complete(), publish: false });
    expect(hidden).toMatchObject({ on_website: false, url: null, to_fix: [], waits_for_owner: [] });
    expect(await count("offers", "status = 'PUBLISHED'")).toBe(0);
  });

  it("knows a listing by its number and never makes it twice", async () => {
    const first = await call(await complete());
    const again = await call({ ...await complete(), text: { ...text, slug: "other-address", title_ru: "Карточки HSK 1 (150 шт.)" }, laklak: await listing({ url: "https://www.laklak.tj/tg/products/900000000101?utm_source=chat" }) });
    expect(again).toMatchObject({ product_id: first.product_id, sku_id: first.sku_id, on_website: true, url: first.url });
    expect(await count("products")).toBe(1);
    const other = await call({ text: { ...text, slug: "hsk-2-cards", title_ru: "Карточки HSK 2" }, variant, laklak: await listing({ url: "https://laklak.tj/ru/products/900000000102" }), photo: await photo() });
    const clash = await call({ product_id: other.product_id, laklak: await listing() });
    expect(clash.to_fix[0]).toContain(String(first.product_id));
    const taken = await call({ text: { ...text, title_ru: "Совсем другое" }, variant });
    expect(taken.to_fix[0]).toContain(`belongs to product ${String(first.product_id)}`);
    expect(laklakListing("https://laklak.tj.evil.example/ru/products/1")).toBeNull();
    expect(laklakListing("http://laklak.tj/ru/products/1")).toBeNull();
  });
});

describe("price and stock", () => {
  withLimits();
  it("a new price or stock needs only the listing, and the website follows it", async () => {
    const first = await call(await complete());
    expect(await call({ laklak: await listing({ price_tjs: 59.15 }) })).toMatchObject({ on_website: true, price_tjs: 59.15, offer_id: first.offer_id }); // exactly 30 %
    await call({ laklak: await listing({ price_tjs: 59.15, in_stock: false }) });
    expect(await one("SELECT status, availability_state AS stock, available_qty AS qty FROM offers")).toEqual({ status: "PUBLISHED", stock: "out_of_stock", qty: 0 });
    const history = await one<{ evidence_ref: string; actor: string }>("SELECT evidence_ref, actor FROM catalog_revisions WHERE entity_type = 'offer' ORDER BY material_revision DESC LIMIT 1");
    expect(history.actor).toBe("agent:claude");
    expect(history.evidence_ref).toMatch(/^ev_/);
  });

  it("a price that moved more than 30 % leaves the website until the owner puts it back", async () => {
    const first = await call(await complete()), offerId = String(first.offer_id);
    const jumped = await call({ laklak: await listing({ price_tjs: 59.61 }) });
    expect(jumped).toMatchObject({ on_website: false, url: null, price_tjs: 59.61, to_fix: [] });
    expect(jumped.waits_for_owner).toEqual([expect.stringContaining("from 45.5 to 59.61 somoni")]);
    expect(await one("SELECT summary, state FROM owner_alerts WHERE dedupe_key = ?", `price_jump:${offerId}`)).toMatchObject({ state: "OPEN", summary: expect.stringContaining("45,50 сомони эди") as string });
    // The agent cannot bring it back by asking again.
    const again = await call({ laklak: await listing({ price_tjs: 59.61 }) });
    expect(again).toMatchObject({ on_website: false, waits_for_owner: ["This product was taken off the website. Only the owner puts it back."] });

    expect((await ownerPublishes(offerId)).outcome).toBe("published");
    expect(await one("SELECT state FROM owner_alerts WHERE dedupe_key = ?", `price_jump:${offerId}`)).toEqual({ state: "RESOLVED" });
    expect(await call({ laklak: await listing({ price_tjs: 60 }) })).toMatchObject({ on_website: true, price_tjs: 60 });
  });

  it("a misread price is put right by the agent alone, but never against the owner's word", async () => {
    const first = await call(await complete()), offerId = String(first.offer_id);
    const seen = await listing({ price_tjs: 455 });
    expect((await call({ laklak: seen })).on_website).toBe(false);
    expect(await call({ laklak: { ...seen, price_tjs: 46 } })).toMatchObject({ on_website: true, price_tjs: 46, waits_for_owner: [] });
    expect(await one("SELECT state, resolved_by FROM owner_alerts WHERE dedupe_key = ?", `price_jump:${offerId}`)).toEqual({ state: "RESOLVED", resolved_by: "agent:claude" });
    // Taken off by a jump, then decided by the owner: a near price changes nothing.
    await call({ laklak: await listing({ price_tjs: 455 }) });
    const { revision } = await one<{ revision: number }>("SELECT revision FROM offers");
    const edit = { offerId, key: key("own"), expectedRevision: revision };
    expect((await editOffer(db, owner, { ...edit, status: "DRAFT" })).outcome).toBe("applied");
    expect((await editOffer(db, owner, { ...edit, key: key("own"), expectedRevision: revision + 1, status: "UNPUBLISHED" })).outcome).toBe("applied");
    expect((await call({ laklak: await listing({ price_tjs: 46 }) })).on_website).toBe(false);
  });

  it("takes facts only from the agent's own new screenshot, and they last 72 hours", async () => {
    const old = await shot();
    await new Promise((done) => setTimeout(done, 5));
    const first = await complete();
    const stranger = (await issue("agent", "stranger", ["catalog.prepare"])).p;
    expect((await call({ ...first, laklak: await listing({ evidence_id: await shot(stranger) }) })).to_fix[0]).toBe("laklak: evidence_id must be a screenshot you uploaded");
    await call(first);
    expect((await call({ laklak: await listing({ price_tjs: 46, evidence_id: old }) })).to_fix).toEqual(["laklak: this screenshot is older than the last check, take a new one"]);
    // What was misread is corrected from the same screenshot.
    const seen = await listing({ price_tjs: 46 });
    await call({ laklak: seen });
    expect(await call({ laklak: { ...seen, price_tjs: 47 } })).toMatchObject({ price_tjs: 47, on_website: true });
    const row = await one<{ observed_at: string; expires_at: string }>("SELECT observed_at, expires_at FROM offers");
    expect(Date.parse(row.expires_at) - Date.parse(row.observed_at)).toBe(72 * 3600_000);
  });
});

describe("photos", () => {
  withLimits();
  it("a seller's photo goes live without the owner, and its origin stays on record", async () => {
    const supplier = await photo("supplier");
    expect(await call({ ...await complete(), photo: supplier })).toMatchObject({ on_website: true, to_fix: [], waits_for_owner: [] });
    const row = () => one("SELECT status, rights_state, rights_note FROM sku_media");
    const shown = { status: "APPROVED", rights_state: "VERIFIED_SUPPLIER_LICENSE", rights_note: "from: supplier; owner's standing word of 2026-12-29" };
    expect(await row()).toEqual(shown);
    // Sending it again as the owner's own changes nothing on record.
    await call({ laklak: await listing(), photo: { ...supplier, from: "owner" } });
    expect(await row()).toEqual(shown);
  });

  it("an agent approves only under the origin it named, and a picture that is not square is sent back", async () => {
    const { evidence_id, alt_tj, alt_ru } = await photo("supplier");
    await call({ ...await complete(), photo: undefined, publish: false });
    const sku = await one<{ id: string }>("SELECT id FROM skus");
    expect((await bindSkuMedia(db, agent, { key: key("bind"), skuId: sku.id, evidenceId: evidence_id, rightsNote: "from: supplier", altTj: alt_tj, altRu: alt_ru })).outcome).toBe("applied");
    const row = await one<{ id: string; revision: number }>("SELECT id, revision FROM sku_media");
    const attempt = (more: object) => reviewSkuMedia(db, media, agent, { key: key("rev"), mediaId: row.id, expectedRevision: row.revision, rightsState: "VERIFIED_OWNED", accuracyState: "APPROVED", ...more });
    expect((await attempt({})).outcome).toBe("forbidden");
    expect((await attempt({ rightsState: "VERIFIED_SUPPLIER_LICENSE", rightsNote: "licence shown" })).outcome).toBe("forbidden");
    expect(await call({ laklak: await listing({ price_tjs: 46 }), photo: { evidence_id, from: "supplier", alt_tj, alt_ru } })).toMatchObject({ on_website: true, waits_for_owner: [] });
    expect((await call({ ...await complete(), photo: { ...await photo("supplier"), evidence_id: await shot() } })).to_fix).toEqual([expect.stringContaining("square WebP")]);
  });

  it("a second photo comes after the first", async () => {
    await call(await complete());
    await call({ laklak: await listing(), photo: await photo() });
    expect((await db.prepare("SELECT sort_order, status FROM sku_media ORDER BY created_at, sort_order").all()).results).toEqual([{ sort_order: 0, status: "APPROVED" }, { sort_order: 1, status: "APPROVED" }]);
  });

  it("a photo the owner blocked stays blocked", async () => {
    const mine = await photo();
    await call({ ...await complete(), photo: mine });
    const row = await one<{ id: string; revision: number }>("SELECT id, revision FROM sku_media");
    await reviewSkuMedia(db, media, owner, { key: key("rev"), mediaId: row.id, expectedRevision: row.revision, rightsState: "DENIED", accuracyState: "PENDING" });
    await call({ laklak: await listing(), photo: mine });
    expect(await one("SELECT status FROM sku_media")).toEqual({ status: "BLOCKED" });
  });
});

describe("texts", () => {
  withLimits();
  it("refuses banned goods and promises before anything is written, and keeps the old text in history", async () => {
    for (const [description_ru, reason] of [["Гарантия сдачи HSK за неделю.", "remove promises"], ["Набор для вина и водки.", "does not sell"]] as const) {
      const r = await call({ ...await complete(), text: { ...text, description_ru } });
      expect(r.to_fix[0]).toContain(reason);
    }
    expect(await count("products")).toBe(0);
    const live = await call(await complete());
    const bad = await call({ product_id: live.product_id, text: { ...text, description_ru: "Только сегодня!" } });
    expect(bad).toMatchObject({ on_website: true, to_fix: [expect.stringContaining("false urgency")] });
    expect(await one("SELECT description_ru FROM products")).toEqual({ description_ru: text.description_ru });
    const corrected = { product_id: live.product_id, text: { ...text, title_ru: "Карточки HSK 1, 150 шт.", tags: ["#HSK1", "Flash cards"] } };
    await call(corrected);
    const { revision } = await one<{ revision: number }>("SELECT revision FROM products");
    await call(corrected);
    expect(await one("SELECT revision FROM products")).toEqual({ revision });
    const history = await one<{ before_values: string }>("SELECT before_values FROM catalog_revisions WHERE entity_type = 'product'");
    expect(JSON.parse(history.before_values)).toMatchObject({ title_ru: "Карточки HSK 1", tags: '["hsk1"]' });
    expect(await one("SELECT tags FROM products")).toEqual({ tags: '["flash-cards","hsk1"]' });
  });
});

describe("what still belongs to the owner", () => {
  withLimits();
  it("a product the owner took down stays down", async () => {
    const live = await call(await complete());
    const { revision } = await one<{ revision: number }>("SELECT revision FROM offers");
    expect((await editOffer(db, owner, { key: key("down"), offerId: String(live.offer_id), expectedRevision: revision, status: "UNPUBLISHED" })).outcome).toBe("applied");
    expect(await call({ laklak: await listing() })).toMatchObject({ on_website: false, url: null, waits_for_owner: ["This product was taken off the website. Only the owner puts it back."] });
  });

  it("at most 20 go live in a day, also when two agents publish at once; the owner has no limit", async () => {
    for (let n = 1; n <= 25; n++) await seedNotice("pub", n, "20260101");
    for (let n = 1; n <= AGENT_DAILY_PUBLICATIONS - 2; n++) await seedNotice("pub", n);
    const [a, b, c] = [await numbered(1), await numbered(2), await numbered(3)];
    const both = await Promise.all([call(a), call(b)]);
    expect(both.map((r) => r.on_website)).toEqual([true, true]);
    expect(await count("owner_alerts", `id GLOB 'alt_pub${shopDay()}_*'`)).toBe(20);
    const waits = await call(c);
    expect(waits).toMatchObject({ on_website: false, to_fix: [expect.stringContaining("repeat this call tomorrow")] });
    expect((await ownerPublishes(String(waits.offer_id))).outcome).toBe("published");
    // The next day the same product goes through.
    const d = await call(await numbered(4));
    expect(d.on_website).toBe(false);
    const tomorrow = new Date(Date.now() + 24 * 3600_000);
    expect(await saveProduct(db, agent, key(), { product_id: String(d.product_id) }, { media, origin: ORIGIN, now: tomorrow })).toMatchObject({ outcome: "ok", saved: { on_website: true } });
  });

  it("without the right nothing is written; a pause or an ended connection stops a running agent", async () => {
    const args = await complete();
    const before = await issue("agent", "before", ["catalog.prepare", "jobs.run"]);
    expect(await call(args, key(), before.secret)).toMatchObject({ isError: true, error: { code: "forbidden" } });
    expect(await count("products")).toBe(0);
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect(await call(args)).toMatchObject({ isError: true, error: { code: "paused" } });
    await db.prepare("UPDATE shop_pauses SET active = 0 WHERE id = 'automation'").run();
    expect((await call(args)).on_website).toBe(true);
    const next = { laklak: await listing({ price_tjs: 46 }) };
    await revokeCredential(db, agent.credentialId);
    // The principal was read before the connection ended: the write still loses.
    expect(await saveProduct(db, agent, key(), next, { media, origin: ORIGIN })).toEqual({ outcome: "revoked" });
  });
});

describe("off sale at the owner's word", () => {
  withLimits();
  const off = { on_website: false, url: null, to_fix: [], waits_for_owner: ["This product was taken off the website. Only the owner puts it back."] };
  const reason = "Мавсум тугади";
  const status = async (offerId: unknown) => (await one<{ status: string }>("SELECT status FROM offers WHERE id = ?", String(offerId))).status;
  // What a buyer meets: the product in Home and search, and its price, link and photo on its own page.
  const read = async (path: string) => JSON.stringify(await (await app.request(`/api/v1/catalog/${path}`, {}, env())).json());
  const sold = async () => {
    const page = await read("products/hsk-1-cards");
    return [(await read("home")).includes("hsk-1-cards"), (await read("search?q=")).includes("hsk-1-cards"), page.includes("4550"), page.includes(URL_RU), page.includes("/api/v1/catalog/media/")];
  };
  const everywhere = Array<boolean>(5).fill(true), nowhere = Array<boolean>(5).fill(false);

  it("takes it off the website once, tells the owner why, and only the owner puts it back", async () => {
    const live = await call(await complete()), operation = key();
    expect(await sold()).toEqual(everywhere);
    const args = { product_id: live.product_id, take_off_sale: { reason } };
    const taken = await call(args, operation);
    expect(taken).toMatchObject({ isError: false, product_id: live.product_id, sku_id: live.sku_id, offer_id: live.offer_id, ...off });
    expect(await sold()).toEqual(nowhere);
    // The same state as the owner's own button: the product and its facts stay.
    expect(await one("SELECT o.status, o.price_tjs_minor AS price, p.status AS product FROM offers o JOIN skus s ON s.id = o.sku_id JOIN products p ON p.id = s.product_id"))
      .toEqual({ status: "UNPUBLISHED", price: 4550, product: "PUBLISHED" });
    expect(await one("SELECT reason, changed_fields, actor FROM catalog_revisions WHERE entity_type = 'offer' ORDER BY material_revision DESC LIMIT 1"))
      .toEqual({ reason: `taken_off: ${reason}`, changed_fields: '["status"]', actor: "agent:claude" });
    expect(await count("audit_events", "action = 'offer.take_off_sale' AND outcome = 'applied'")).toBe(1);
    expect(await one("SELECT title, summary, state, severity, canonical_action_path AS path FROM owner_alerts WHERE dedupe_key = ?", `taken_off:${String(live.offer_id)}`)).toMatchObject({
      title: "Сотувдан олинди: Карточки HSK 1", summary: expect.stringContaining(reason) as string,
      state: "OPEN", severity: "material", path: `/admin/products?record=${String(live.product_id)}`,
    });

    // A lost answer, or the owner asking twice: nothing is written again.
    const writes = await count("operation_journal");
    expect(await call(args, operation)).toEqual(taken);
    expect(await call(args)).toEqual(taken);
    expect(await count("operation_journal")).toBe(writes);

    // Whatever an agent sends next, a new price included, it stays off.
    expect(await call({ ...await complete(), publish: true })).toMatchObject(off);
    expect(await call({ laklak: await listing({ price_tjs: 46 }) })).toMatchObject({ ...off, price_tjs: 46 });
    const { revision } = await one<{ revision: number }>("SELECT revision FROM offers");
    expect((await editOffer(db, agent, { key: key(), offerId: String(live.offer_id), expectedRevision: revision, status: "DRAFT" })).outcome).toBe("forbidden");

    expect((await ownerPublishes(String(live.offer_id))).outcome).toBe("published");
    expect(await one("SELECT state, resolved_by FROM owner_alerts WHERE dedupe_key = ?", `taken_off:${String(live.offer_id)}`)).toEqual({ state: "RESOLVED", resolved_by: "owner:akbarshoh" });
    // A late repeat of the old call does not undo the owner's hand.
    expect(await call(args, operation)).toMatchObject({ isError: true, error: { code: "operation_key_reused" } });
    expect((await sold()).slice(0, 2)).toEqual([true, true]);
  });

  it("a price put right does not bring it back, whatever the reason says", async () => {
    const live = await call(await complete());
    const seen = await listing({ price_tjs: 455 });
    expect((await call({ laklak: seen })).on_website).toBe(false);
    // Off because of the price; now the owner wants it off for good.
    expect(await call({ product_id: live.product_id, take_off_sale: { reason: "price_jump" } })).toMatchObject(off);
    expect(await one("SELECT state FROM owner_alerts WHERE dedupe_key = ?", `price_jump:${String(live.offer_id)}`)).toEqual({ state: "RESOLVED" });
    expect(await call({ laklak: { ...seen, price_tjs: 46 } })).toMatchObject({ ...off, price_tjs: 46 });
    expect(await status(live.offer_id)).toBe("UNPUBLISHED");
  });

  it("goes alone, with the id of a product that exists and a reason", async () => {
    const live = await call(await complete());
    const mark = { take_off_sale: { reason } }, laklak = await listing();
    const writes = await count("operation_journal");
    for (const args of [mark, { ...mark, product_id: live.product_id, publish: true }, { ...mark, laklak }, { ...mark, product_id: live.product_id, text }]) {
      expect(await call(args)).toMatchObject({ isError: false, product_id: null, to_fix: [expect.stringMatching(/^take_off_sale: nothing was taken off/)] });
    }
    expect(await call({ ...mark, product_id: "prd_0000000000000000000000" })).toMatchObject({ isError: true, error: { code: "not_found" } });
    expect(await call({ product_id: live.product_id, take_off_sale: { reason: " " } })).toMatchObject({ isError: true, error: { code: "invalid_request" } });
    expect(await count("operation_journal")).toBe(writes);
    expect(await status(live.offer_id)).toBe("PUBLISHED");
  });

  it("asks which variant when several are on sale, and leaves the others", async () => {
    const small = await call(await complete());
    const big = await call({ product_id: small.product_id, variant: { ...variant, pack_qty: 300 }, laklak: await listing({ url: "https://laklak.tj/ru/products/900000000102", price_tjs: 80 }), photo: await photo() });
    expect(big).toMatchObject({ product_id: small.product_id, on_website: true });
    const both = await call({ product_id: small.product_id, take_off_sale: { reason } });
    expect(both).toMatchObject({ on_website: true, url: small.url, sku_id: null, offer_id: null });
    expect(both.to_fix).toEqual([expect.stringContaining(String(small.sku_id))]);
    expect(both.to_fix[0]).toContain(String(big.sku_id));
    expect(await call({ sku_id: big.sku_id, take_off_sale: { reason } })).toMatchObject({ offer_id: big.offer_id, ...off });
    expect([await status(small.offer_id), await status(big.offer_id)]).toEqual(["PUBLISHED", "UNPUBLISHED"]);
    // One is left, so the product is enough.
    expect(await call({ product_id: small.product_id, take_off_sale: { reason } })).toMatchObject({ offer_id: small.offer_id, ...off });
  });

  it("changes nothing for a draft or for what the owner already took down", async () => {
    const draft = await call({ ...await complete(), publish: false });
    const args = { product_id: draft.product_id, take_off_sale: { reason } };
    const writes = await count("operation_journal");
    expect(await call(args)).toMatchObject({ offer_id: draft.offer_id, on_website: false, to_fix: [], waits_for_owner: [] });
    expect(await count("operation_journal")).toBe(writes);
    expect(await status(draft.offer_id)).toBe("DRAFT");
    const { revision } = await one<{ revision: number }>("SELECT revision FROM offers");
    expect((await editOffer(db, owner, { key: key("down"), offerId: String(draft.offer_id), expectedRevision: revision, status: "UNPUBLISHED" })).outcome).toBe("applied");
    expect(await call(args)).toMatchObject(off);
    expect(await count("owner_alerts")).toBe(0);
  });

  it("at most 20 in a day, counted apart from what goes live, also when two agents do it at once", async () => {
    const [a, b, c] = [await call(await numbered(1)), await call(await numbered(2)), await call(await numbered(3))];
    for (let n = 1; n <= AGENT_DAILY_TAKE_OFFS - 2; n++) await seedNotice("off", n);
    const take = (p: SavedProduct) => call({ product_id: p.product_id, take_off_sale: { reason } });
    expect((await Promise.all([take(a), take(b)])).map((r) => r.on_website)).toEqual([false, false]);
    expect(await count("owner_alerts", `id GLOB 'alt_off${shopDay()}_*'`)).toBe(20);
    expect(await take(c)).toMatchObject({ isError: false, on_website: true, to_fix: [expect.stringMatching(/^take_off_sale: 20 products/)], waits_for_owner: [] });
    expect(await status(c.offer_id)).toBe("PUBLISHED");
    expect((await call(await numbered(4))).on_website).toBe(true);
    const tomorrow = new Date(Date.now() + 24 * 3600_000);
    expect(await saveProduct(db, agent, key(), { product_id: String(c.product_id), take_off_sale: { reason } }, { media, origin: ORIGIN, now: tomorrow })).toMatchObject({ outcome: "ok", saved: { on_website: false } });
  });

  it("two agents on one product: it leaves once, with one notice", async () => {
    const live = await call(await complete()), second = await issue("agent", "chatgpt", ["catalog.prepare", "jobs.run", "routine.work"]);
    const args = { product_id: live.product_id, take_off_sale: { reason } };
    const answers = await Promise.all([call(args), call(args, key(), second.secret)]);
    // The slower one either finds it done or is told to read again.
    for (const r of answers) expect(r.isError ? r.error?.code : r.on_website).toBe(r.isError ? "revision_conflict" : false);
    expect(answers.some((r) => !r.isError)).toBe(true);
    expect(await count("owner_alerts", "dedupe_key GLOB 'taken_off:*'")).toBe(1);
    expect(await call(args, key(), second.secret)).toMatchObject(off);
  });

  it("without the right, under a pause or after the connection ended it stays on sale", async () => {
    const live = await call(await complete()), args = { product_id: String(live.product_id), take_off_sale: { reason } };
    const before = await issue("agent", "before", ["catalog.prepare", "jobs.run"]);
    expect(await call(args, key(), before.secret)).toMatchObject({ isError: true, error: { code: "forbidden" } });
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect(await call(args)).toMatchObject({ isError: true, error: { code: "paused" } });
    await db.prepare("UPDATE shop_pauses SET active = 0 WHERE id = 'automation'").run();
    await revokeCredential(db, agent.credentialId);
    expect(await saveProduct(db, agent, key(), args, { media, origin: ORIGIN })).toEqual({ outcome: "revoked" });
    expect(await status(live.offer_id)).toBe("PUBLISHED");
    expect(await count("owner_alerts", "dedupe_key GLOB 'taken_off:*'")).toBe(0);
  });
});

describe("before the owner has set the profit limits", () => {
  it("says so in plain words", async () => {
    expect(await call(await complete())).toMatchObject({ on_website: false, to_fix: [], waits_for_owner: [expect.stringContaining("profit limits")] });
  });
});

describe("goods the Shop buys in China for the customer", () => {
  withLimits();
  const SELLER = "https://detail.1688.com/offer/712345678901.html";
  const seller = async (more: Record<string, unknown> = {}) => ({ url: `${SELLER}?spm=a26&sk=secret`, price_cny: 40, in_stock: true, evidence_id: await shot(), ...more });
  const rate = (rateMicros = 1_400_000, daysAgo = 0) => recordVerifiedFxRate(db, owner, {
    requestId: key("fx"), baseCurrency: "CNY", rateMicros, sourceName: "nbt", evidenceRef: "ev_fx_000000000000000001",
    observedAt: new Date(Date.now() - daysAgo * 86400_000).toISOString(), expiresAt: new Date(Date.now() + (3 - daysAgo) * 86400_000).toISOString(),
  });
  const site = async (path: string) => (await app.request(`${ORIGIN}${path}`, {}, { ...env(), RELEASE_FLAGS: '{"catalog.laklak":true,"catalog.china":true}' })).text();

  it("one call shows an approximate price, and buyers never see the seller", async () => {
    // An older rate than the three days a price for payment allows is enough here.
    expect((await rate(1_412_500, 9)).outcome).toBe("ok");
    const args = { text, variant, china: await seller(), photo: await photo() }, operation = key();
    const live = await call(args, operation);
    // 40 yuan at 1.4125 is 56.50; an approximate price has no small change.
    expect(live).toMatchObject({ on_website: true, price_tjs: 57, url: `${ORIGIN}/p/hsk-1-cards`, to_fix: [], waits_for_owner: [] });
    expect(Date.parse(live.check_again_by ?? "") - Date.now()).toBeGreaterThan(29 * 86400_000);
    expect(await call(args, operation)).toEqual(live);
    expect(await count("supplier_sources")).toBe(1);
    expect(await count("owner_alerts", "summary LIKE 'Тахминий нарх: 57,00 сомони%'")).toBe(1);

    const shown = await site("/api/v1/catalog/products/hsk-1-cards");
    expect(JSON.parse(shown)).toMatchObject({ skus: [{ offers: [{ channel: "china", price_tjs_minor: 5700, price_preliminary: true, eta_min_days: 25, eta_max_days: 35, action: { kind: "preorder" } }] }] });
    for (const text of [shown, await site("/api/v1/catalog/home"), await site("/p/hsk-1-cards")]) expect(text).not.toMatch(/1688|712345678901|yuan|cny/i);
    // Kept clean for the order that follows.
    expect(await one("SELECT provider, verified_url, source_price_minor AS price, currency FROM supplier_sources")).toEqual({ provider: "1688", verified_url: SELLER, price: 4000, currency: "CNY" });
  });

  it("the page alone names the product; stock and price follow it, a jump waits for the owner", async () => {
    await rate();
    const { product_id } = await call({ text, variant, china: await seller(), photo: await photo() });
    expect(await call({ china: await seller({ price_cny: 45 }) })).toMatchObject({ product_id, on_website: true, price_tjs: 63 });
    expect(await count("products")).toBe(1);
    expect(await call({ china: await seller({ price_cny: 90 }) })).toMatchObject({ on_website: false, waits_for_owner: [expect.stringContaining("from 63 to 126 somoni")] });
    expect(await count("owner_alerts", "summary LIKE '%Хитойда энди 126,00%'")).toBe(1);
    expect(await call({ china: await seller({ price_cny: 45 }) })).toMatchObject({ on_website: true, price_tjs: 63 });
    const out = await call({ china: await seller({ price_cny: 45, in_stock: false }) });
    expect(out.to_fix).toEqual([]);
    expect(JSON.parse(await site("/api/v1/catalog/products/hsk-1-cards"))).toMatchObject({ skus: [{ offers: [] }] });
  });

  it("without a yuan rate it waits for the banks, not for the owner, and goes live after it", async () => {
    const first = await call({ text, variant, china: await seller(), photo: await photo() });
    expect(first).toMatchObject({ on_website: false, price_tjs: null, to_fix: [expect.stringContaining("yuan rate")], waits_for_owner: [] });
    await rate(1_400_000, 31);
    expect((await call({ china: await seller() })).to_fix).toEqual([expect.stringContaining("yuan rate")]);
    await rate();
    expect(await call({ china: await seller() })).toMatchObject({ on_website: true, price_tjs: 56 });
  });

  it("explains a short link, an old or foreign screenshot, another product's page and two parts at once", async () => {
    await rate();
    const seen = await seller();
    expect((await call({ china: { ...seen, url: "https://m.tb.cn/h.abc" } })).to_fix[0]).toMatch(/^china: url must be the full address/);
    const live = await call({ text, variant, china: seen, photo: await photo() });
    const other = await issue("agent", "stranger", ["catalog.prepare", "jobs.run", "routine.work"]);
    expect((await call({ china: await seller({ evidence_id: await shot(other.p) }) })).to_fix).toEqual([expect.stringMatching(/^china: evidence_id must be/)]);
    await call({ china: await seller({ price_cny: 41 }) });
    expect((await call({ china: seen })).to_fix).toEqual([expect.stringMatching(/^china: this screenshot is older/)]);
    const second = await call({ text: { ...text, slug: "second", title_ru: "Другие" }, variant, china: await seller(), photo: await photo() });
    expect(second.product_id).toBe(live.product_id);
    expect((await call({ laklak: await listing(), china: await seller() })).to_fix[0]).toMatch(/^laklak, china: send one of them/);
  });

  it("one product sold both ways: LakLak first, both leave together at the owner's word", async () => {
    await rate();
    const { product_id } = await call(await complete());
    expect(await call({ product_id, china: await seller() })).toMatchObject({ on_website: true, price_tjs: 56 });
    expect(JSON.parse(await site("/api/v1/catalog/products/hsk-1-cards"))).toMatchObject({ skus: [{ offers: [{ channel: "laklak" }, { channel: "china" }] }] });
    expect(await count("skus")).toBe(1);
    expect(await call({ product_id, take_off_sale: { reason: "хозяин попросил" } })).toMatchObject({ on_website: false });
    expect(await count("offers", "status = 'UNPUBLISHED'")).toBe(2);
    expect(await count("owner_alerts", "dedupe_key LIKE 'taken_off:%'")).toBe(2);
  });

  it("keeps a seller's page without tracking, whatever the marketplace", () => {
    expect(["https://m.1688.com/offer/712345678901.html?a=1", "https://item.taobao.com/item.htm?spm=x&id=6123456789", "https://detail.tmall.com/item.htm?id=6123456789&sku=1",
      "https://mobile.yangkeduo.com/goods2.html?goods_id=512345678901&refer=x", "https://item.jd.com/100012043978.html#x"].map((u) => supplierListing(u)?.url)).toEqual([
      SELLER, "https://item.taobao.com/item.htm?id=6123456789", "https://detail.tmall.com/item.htm?id=6123456789",
      "https://mobile.yangkeduo.com/goods.html?goods_id=512345678901", "https://item.jd.com/100012043978.html"]);
    for (const u of ["https://laklak.tj/ru/products/900000000101", "https://1688.com/", "http://detail.1688.com/offer/712345678901.html", "https://evil.example/offer/712345678901.html"]) expect(supplierListing(u)).toBeNull();
  });
});

describe("the short names buyers read for a variant", () => {
  withLimits();
  const LONG = "голубой, 72 карточки в блоке", names = { set: { tj: "кабуд", ru: "голубой" } };
  const page = async () => (await app.request("/api/v1/catalog/products/hsk-1-cards", {}, env())).json() as Promise<{ skus: Record<string, unknown>[] }>;

  it("change only what is read: the variant, its price and its place on the website stay", async () => {
    const live = await call({ text, variant: { pack_qty: 1, attributes: { set: LONG } }, laklak: await listing(), photo: await photo() });
    const sku_id = String(live.sku_id), identity = () => one("SELECT variant_key, variant_attributes, pack_qty FROM skus WHERE id = ?", sku_id);
    const [before, was] = [await page(), await identity()];
    // An open page of the release before this field refuses a key it does not know.
    expect(before.skus[0]).not.toHaveProperty("names");

    const writes = await count("operation_journal");
    expect(await call({ sku_id, variant_names: names })).toEqual(live);
    expect((await page()).skus).toEqual([{ ...before.skus[0], names }]);
    expect(await identity()).toEqual(was);
    expect(await count("operation_journal")).toBe(writes + 1);
    expect(await call({ sku_id, variant_names: names })).toEqual(live);
    expect(await count("operation_journal")).toBe(writes + 1);
    const read = await rpc("tools/call", { name: "catalog_get_product", arguments: { product_id: live.product_id } });
    expect(JSON.stringify(read.structuredContent)).toContain('"names":{"set":{"tj":"кабуд","ru":"голубой"}}');

    // An empty set of names shows the values again.
    expect(await call({ sku_id, variant_names: {} })).toEqual(live);
    expect((await page()).skus).toEqual(before.skus);
  });

  it("the packs of one choice share a name, two choices never do, and the words are checked", async () => {
    const make = async (pack_qty: number, set: string, more = {}) => call({ ...(pack_qty === 1 && set === LONG ? { text } : { product_id: (await one<{ id: string }>("SELECT id FROM products")).id }), variant: { pack_qty, attributes: { set } }, ...more });
    const single = await make(1, LONG, { variant_names: names }), five = await make(5, LONG, { variant_names: names });
    expect([single, five].flatMap((r) => r.to_fix).filter((line) => line.startsWith("variant_names"))).toEqual([]);
    expect(await count("skus", "variant_names IS NOT NULL")).toBe(2);

    const green = await make(1, "зелёный, 72 карточки в блоке");
    const says = async (variant_names: unknown) => (await call({ sku_id: green.sku_id, variant_names })).to_fix.find((line) => line.startsWith("variant_names"));
    expect(await says({ set: { tj: "сабз", ru: "Голубой" } })).toMatch(/already read this name for another choice, sku sku_/);
    expect(await says({ color: { tj: "сабз", ru: "зелёный" } })).toBe("variant_names: this variant has no color, only set");
    expect(await says({ set: { tj: "сабз", ru: "только сегодня" } })).toMatch(/^variant_names: remove promises/);
    expect(await count("skus", "variant_names IS NOT NULL")).toBe(2);
    expect(await says({ set: { tj: "сабз", ru: "зелёный" } })).toBeUndefined();
    // Both languages or nothing.
    expect(await call({ sku_id: green.sku_id, variant_names: { set: { ru: "зелёный" } } })).toMatchObject({ isError: true });
    expect(await count("skus", "variant_names IS NOT NULL")).toBe(3);
  });
});

describe("what the agent is shown", () => {
  it("fewer tools and one clear way with the right, the old ones without it", async () => {
    const names = async (secret: string) => ((await rpc("tools/list", undefined, secret)).tools as { name: string }[]).map((t) => t.name);
    const withRight = await names(token), without = await names((await issue("agent", "before", ["catalog.prepare", "jobs.run"])).secret);
    expect(withRight).toContain("product_save");
    for (const old of ["catalog_create_product_draft", "catalog_create_offer", "catalog_publish_offer", "media_bind"]) {
      expect(withRight).not.toContain(old);
      expect(without).toContain(old);
    }
    expect(without).not.toContain("product_save");
    // Orders from China are three more tools, and only with the right.
    const orders = ["order_list", "order_get", "order_save"];
    expect(withRight).toEqual(expect.arrayContaining(orders));
    expect(without.filter((name) => orders.includes(name))).toEqual([]);
    expect(withRight.length - orders.length).toBeLessThan(without.length);
    expect((await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} })).instructions).toMatch(/^HSK AI Shop.*\nLakLak product on the website: .*one product_save[^]*\nThe owner asks to take a product off sale: .*take_off_sale.*Only the owner puts it back\./);
  });
});
