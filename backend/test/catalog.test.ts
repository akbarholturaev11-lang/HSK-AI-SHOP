// Step 4.1: canonical Product, exact SKU and independent channel Offer, with
// the simple exact matching of S06.01e and the educational public taxonomy
// of S01.02. Real local D1 with all migrations.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  createOffer,
  createProduct,
  matchSku,
  normalizeVariant,
  publishProduct,
  resolveSku,
  setProductCategories,
  unpublishProduct,
  type ProductInput,
} from "../src/catalog";
import { blockJob, claimJob, createJob, loadJob, saveCheckpoint, type JobResult, type JobView } from "../src/jobs";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `cat-test-key-${String(++n).padStart(6, "0")}`;
let owner: Principal;
let agent: Principal;
let otherAgent: Principal;
let customer: Principal;

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<Principal> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  owner = await issue("owner", "akbarshoh");
  agent = await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]);
  otherAgent = await issue("agent", "codex-x", ["jobs.run", "support.reply"]);
  customer = await issue("customer", "cust-a");
});
afterEach(async () => {
  await mf?.dispose();
});

const notebook = (over: Partial<ProductInput> = {}): ProductInput => ({
  key: key(),
  slug: "practice-notebook",
  titleTj: "Дафтари машқи хат",
  titleRu: "Тетрадь для прописей",
  scope: "educational",
  categories: ["writing"],
  ...over,
});

async function product(over: Partial<ProductInput> = {}, by: Principal = agent): Promise<string> {
  const r = await createProduct(db, by, notebook(over));
  if (r.outcome !== "applied") throw new Error(r.outcome);
  return r.productId;
}

async function count(table: string, where = "1 = 1", ...binds: (string | number)[]): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).bind(...binds).first<{ n: number }>())?.n ?? -1;
}

async function revision(id: string): Promise<number> {
  return (await db.prepare("SELECT revision FROM products WHERE id = ?").bind(id).first<{ revision: number }>())?.revision ?? -1;
}

function job(r: JobResult): JobView {
  if (r.outcome !== "applied" && r.outcome !== "replayed") throw new Error(r.outcome);
  return r.job;
}

describe("variant identity", () => {
  it("normalizes case, spacing, width and attribute order; the pack is part of the key", () => {
    const a = normalizeVariant({ size: " A5 ", color: "Red" }, 4);
    const b = normalizeVariant({ color: "red", size: "ａ５" }, 4);
    expect(a).toEqual(b);
    expect(a).toEqual({ ok: true, key: "pack=4|color=red|size=a5", attributes: { color: "red", size: "a5" } });
    expect(normalizeVariant({ color: "red", size: "a5" }, 8)).toMatchObject({ key: "pack=8|color=red|size=a5" });
  });

  it("refuses a pack attribute, a bad pack and a value that tries to forge a separator", () => {
    expect(normalizeVariant({ pack: "4" }, 4)).toEqual({ ok: false });
    expect(normalizeVariant({}, 0)).toEqual({ ok: false });
    expect(normalizeVariant({}, 1.5)).toEqual({ ok: false });
    expect(normalizeVariant({ Color: "red" }, 1)).toEqual({ ok: false });
    const forged = normalizeVariant({ color: "red|size=a5" }, 4);
    expect(forged.ok && forged.key).toBe("pack=4|color=red%7Csize%3Da5");
  });
});

describe("exact SKU matching (S06.01e)", () => {
  it("two sources for one exact pack resolve one SKU", async () => {
    const p = await product();
    const first = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "Black", ink: "gel" }, packQty: 4 });
    expect(first.outcome).toBe("created");
    const second = await resolveSku(db, agent, { key: key(), productId: p, attributes: { ink: " GEL ", color: "black" }, packQty: 4 });
    expect(second).toEqual({ outcome: "matched", skuId: first.outcome === "created" ? first.skuId : "" });
    expect(await count("skus")).toBe(1);
  });

  it("a different pack remains a distinct SKU", async () => {
    const p = await product();
    const four = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "black" }, packQty: 4 });
    const eight = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "black" }, packQty: 8 });
    expect(four.outcome).toBe("created");
    expect(eight.outcome).toBe("created");
    expect(await count("skus", "product_id = ?", p)).toBe(2);
    // A clear conflict on a shared attribute is a genuine new variant too.
    expect((await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "blue" }, packQty: 4 })).outcome).toBe("created");
  });

  it("an ambiguous match waits for review and writes nothing", async () => {
    const p = await product();
    const red = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4 });
    const blue = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "blue" }, packQty: 4 });
    const ids = [red, blue].map((r) => (r.outcome === "created" ? r.skuId : ""));
    const before = { skus: await count("skus"), journal: await count("operation_journal") };

    const noPack = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: null });
    expect(noPack).toEqual({ outcome: "needs_review", reason: "pack_unknown", candidates: [ids[0]] });
    const noColor = await resolveSku(db, agent, { key: key(), productId: p, attributes: {}, packQty: 4 });
    expect(noColor).toMatchObject({ outcome: "needs_review", reason: "attributes_incomplete" });
    expect(noColor.outcome === "needs_review" && [...noColor.candidates].sort()).toEqual([...ids].sort());
    const newProductNoPack = await resolveSku(db, agent, { key: key(), productId: await product({ slug: "flashcards", categories: ["memorization"] }), attributes: {}, packQty: null });
    expect(newProductNoPack).toEqual({ outcome: "needs_review", reason: "pack_unknown", candidates: [] });
    expect({ skus: await count("skus"), journal: await count("operation_journal") }).toEqual({ skus: before.skus, journal: before.journal + 1 });
  });

  it("a barcode on another SKU is conflicting evidence, the same barcode and key is a match", async () => {
    const p = await product();
    const made = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4, barcode: "4601234567890" });
    const id = made.outcome === "created" ? made.skuId : "";
    expect(await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4, barcode: "4601234567890" })).toEqual({ outcome: "matched", skuId: id });
    expect(await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 8, barcode: "4601234567890" })).toEqual({
      outcome: "needs_review",
      reason: "barcode_conflict",
      candidates: [id],
    });
    expect(await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4, barcode: "4609999999999" })).toEqual({
      outcome: "needs_review",
      reason: "barcode_conflict",
      candidates: [id],
    });
  });

  it("the agent's draft is kept on its job while the match waits for the owner", async () => {
    const p = await product();
    await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4 });
    const created = job(
      await createJob(db, owner, {
        key: key(),
        kind: "catalog.intake",
        targetKind: "source",
        targetRef: "taobao-123",
        businessKey: "intake:taobao-123",
        runner: "agent",
        agentScope: "catalog.prepare",
        priority: "intake",
      }),
    );
    const running = job(await claimJob(db, agent, { key: key() }));
    const draft = { product_id: p, attributes: { color: "red" }, pack_qty: null, note: "pack not shown on listing" };
    const saved = job(
      await saveCheckpoint(db, agent, { key: key(), jobId: running.id, generation: running.lease_generation, expectedRevision: running.revision, checkpoint: draft, policy: {} }),
    );
    const match = await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: null });
    expect(match.outcome).toBe("needs_review");
    job(await blockJob(db, agent, { key: key(), jobId: saved.id, generation: saved.lease_generation, expectedRevision: saved.revision, code: "ambiguous_match" }));
    const row = await loadJob(db, created.id);
    expect(row).toMatchObject({ state: "BLOCKED", blocker_code: "ambiguous_match" });
    expect(JSON.parse(row?.checkpoint ?? "{}")).toEqual(draft);
  });

  it("a retry returns the first answer; a changed body under the same key is refused", async () => {
    const p = await product();
    const k = key();
    const first = await resolveSku(db, agent, { key: k, productId: p, attributes: { color: "red" }, packQty: 4 });
    const again = await resolveSku(db, agent, { key: k, productId: p, attributes: { color: "red" }, packQty: 4 });
    expect(again).toEqual({ outcome: "replayed", skuId: first.outcome === "created" ? first.skuId : "" });
    expect(await resolveSku(db, agent, { key: k, productId: p, attributes: { color: "red" }, packQty: 6 })).toEqual({ outcome: "key_reused" });
  });

  it("two sources racing on the same new variant still leave one SKU", async () => {
    const p = await product();
    const results = await Promise.all(
      [0, 1, 2].map(() => resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "green" }, packQty: 2 })),
    );
    const ids = new Set(results.map((r) => ("skuId" in r ? r.skuId : r.outcome)));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.outcome === "created")).toHaveLength(1);
    expect(await count("skus")).toBe(1);
  });

  it("matchSku itself rejects malformed input", async () => {
    expect(await matchSku(db, { productId: "nope", attributes: {}, packQty: 1 })).toEqual({ match: "invalid" });
    const p = await product();
    expect(await matchSku(db, { productId: p, attributes: {}, packQty: 1, barcode: "12" })).toEqual({ match: "invalid" });
    expect(await matchSku(db, { productId: p, attributes: {}, packQty: 1 })).toEqual({ match: "none" });
  });
});

describe("educational taxonomy and publishing (S01.02)", () => {
  it("seeds the four approved categories with TJ and RU labels", async () => {
    const rows = await db.prepare("SELECT slug, label_tj, label_ru, status FROM categories ORDER BY sort_order").all();
    expect(rows.results).toEqual([
      { slug: "writing", label_tj: "Хат", label_ru: "Письмо", status: "ACTIVE" },
      { slug: "memorization", label_tj: "Ҳифз", label_ru: "Запоминание", status: "ACTIVE" },
      { slug: "books", label_tj: "Китобҳо", label_ru: "Книги", status: "ACTIVE" },
      { slug: "sets", label_tj: "Маҷмуаҳо", label_ru: "Наборы", status: "ACTIVE" },
    ]);
  });

  it("a product needs an approved category; a Custom exception item takes none", async () => {
    expect((await createProduct(db, agent, notebook({ categories: [] }))).outcome).toBe("invalid_request");
    expect((await createProduct(db, agent, notebook({ categories: ["toys"] }))).outcome).toBe("invalid_request");
    expect((await createProduct(db, agent, notebook({ scope: "custom" }))).outcome).toBe("invalid_request");
    await db.prepare("UPDATE categories SET status = 'HIDDEN' WHERE slug = 'books'").run();
    expect((await createProduct(db, agent, notebook({ categories: ["books"] }))).outcome).toBe("invalid_request");
    expect((await createProduct(db, agent, notebook({ slug: "Bad Slug" }))).outcome).toBe("invalid_request");
    const custom = await createProduct(db, agent, notebook({ slug: "rice-cooker", scope: "custom", categories: [] }));
    expect(custom.outcome).toBe("applied");
  });

  it("one product in two categories and tags, without a second SKU", async () => {
    const p = await product({ slug: "hsk1-kit", categories: ["sets", "writing", "sets"], tags: ["#HSK1", "дафтар", "hsk1"] });
    const links = await db.prepare("SELECT category_id FROM product_categories WHERE product_id = ? ORDER BY category_id").bind(p).all();
    expect(links.results).toEqual([{ category_id: "cat_sets" }, { category_id: "cat_writing" }]);
    const row = await db.prepare("SELECT tags, status, created_by FROM products WHERE id = ?").bind(p).first();
    expect(row).toEqual({ tags: '["hsk1","дафтар"]', status: "DRAFT", created_by: "agent:codex-a" });
    expect((await setProductCategories(db, owner, { key: key(), productId: p, expectedRevision: 1, categories: ["memorization"] })).outcome).toBe("applied");
    const after = await db.prepare("SELECT category_id FROM product_categories WHERE product_id = ?").bind(p).all();
    expect(after.results).toEqual([{ category_id: "cat_memorization" }]);
    expect(await createProduct(db, agent, notebook({ slug: "hsk1-kit" }))).toEqual({ outcome: "duplicate", id: p });
  });

  it("only the owner publishes, and only an educational product with a category and an SKU", async () => {
    const p = await product();
    expect(await publishProduct(db, agent, { key: key(), productId: p, expectedRevision: 1 })).toEqual({ outcome: "forbidden" });
    expect(await publishProduct(db, owner, { key: key(), productId: p, expectedRevision: 1 })).toEqual({ outcome: "not_publishable" });
    await resolveSku(db, agent, { key: key(), productId: p, attributes: {}, packQty: 1 });
    expect(await publishProduct(db, owner, { key: key(), productId: p, expectedRevision: 1 })).toMatchObject({ outcome: "applied", revision: 2 });
    // A published product keeps at least one active category.
    expect(await setProductCategories(db, owner, { key: key(), productId: p, expectedRevision: 2, categories: [] })).toEqual({ outcome: "not_publishable" });
    expect(await unpublishProduct(db, owner, { key: key(), productId: p, expectedRevision: 2 })).toMatchObject({ outcome: "applied", revision: 3 });

    const custom = await createProduct(db, owner, notebook({ slug: "rice-cooker", scope: "custom", categories: [] }));
    const c = custom.outcome === "applied" ? custom.productId : "";
    await resolveSku(db, owner, { key: key(), productId: c, attributes: {}, packQty: 1 });
    expect(await publishProduct(db, owner, { key: key(), productId: c, expectedRevision: 1 })).toEqual({ outcome: "not_publishable" });
    expect(await revision(c)).toBe(1);
  });

  it("the database refuses a publish that skips the code checks", async () => {
    const custom = await createProduct(db, owner, notebook({ slug: "rice-cooker", scope: "custom", categories: [] }));
    const c = custom.outcome === "applied" ? custom.productId : "";
    await expect(db.prepare("UPDATE products SET status = 'PUBLISHED' WHERE id = ?").bind(c).run()).rejects.toThrow();
    const p = await product();
    await db.prepare("UPDATE categories SET status = 'HIDDEN' WHERE slug = 'writing'").run();
    await expect(db.prepare("UPDATE products SET status = 'PUBLISHED' WHERE id = ?").bind(p).run()).rejects.toThrow(/publish_needs_category/);
    await expect(db.prepare("DELETE FROM products WHERE id = ?").bind(p).run()).rejects.toThrow();
  });
});

describe("independent channel offers", () => {
  it("one draft offer per SKU and channel, starting with unknown availability", async () => {
    const p = await product();
    const sku = await resolveSku(db, agent, { key: key(), productId: p, attributes: {}, packQty: 1 });
    const skuId = sku.outcome === "created" ? sku.skuId : "";
    const laklak = await createOffer(db, agent, { key: key(), skuId, channel: "laklak" });
    const china = await createOffer(db, agent, { key: key(), skuId, channel: "china" });
    expect(laklak.outcome).toBe("applied");
    expect(china.outcome).toBe("applied");
    expect(await createOffer(db, owner, { key: key(), skuId, channel: "laklak" })).toEqual({
      outcome: "duplicate",
      id: laklak.outcome === "applied" ? laklak.offerId : "",
    });
    const rows = await db.prepare("SELECT channel, status, availability_state, available_qty, price_tjs_minor FROM offers ORDER BY channel").all();
    expect(rows.results).toEqual([
      { channel: "china", status: "DRAFT", availability_state: "unknown", available_qty: null, price_tjs_minor: null },
      { channel: "laklak", status: "DRAFT", availability_state: "unknown", available_qty: null, price_tjs_minor: null },
    ]);
    // Unknown is not zero.
    await expect(db.prepare("UPDATE offers SET available_qty = 0 WHERE channel = 'china'").run()).rejects.toThrow();
    expect((await createOffer(db, owner, { key: key(), skuId, channel: "wildberries" as "china" })).outcome).toBe("invalid_request");
  });
});

describe("policy", () => {
  it("customers and agents without catalog.prepare are refused; the automation pause stops agents only", async () => {
    expect((await createProduct(db, customer, notebook())).outcome).toBe("forbidden");
    expect((await createProduct(db, otherAgent, notebook())).outcome).toBe("forbidden");
    const p = await product();
    expect((await resolveSku(db, customer, { key: key(), productId: p, attributes: {}, packQty: 1 })).outcome).toBe("forbidden");
    expect((await setProductCategories(db, agent, { key: key(), productId: p, expectedRevision: 1, categories: ["books"] })).outcome).toBe("forbidden");
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect((await createProduct(db, agent, notebook({ slug: "paused-one" }))).outcome).toBe("paused");
    expect((await createProduct(db, owner, notebook({ slug: "owner-one" }))).outcome).toBe("applied");
  });

  it("audit rows hold only enums and numbers, never titles", async () => {
    const p = await product();
    await resolveSku(db, agent, { key: key(), productId: p, attributes: { color: "red" }, packQty: 4 });
    const rows = await db.prepare("SELECT action, resource_type, detail FROM audit_events ORDER BY id").all<{ action: string; resource_type: string; detail: string }>();
    expect(rows.results).toEqual([
      { action: "product.create", resource_type: "product", detail: '{"scope":"educational"}' },
      { action: "sku.resolve", resource_type: "sku", detail: '{"pack_qty":4}' },
    ]);
    expect(JSON.stringify(rows.results)).not.toContain("Дафтари");
  });
});
