// Step 4.2: supplier sources on exact variants and material revisions
// (S06.01b, S06.01d). Real local D1 with all migrations.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import { createProduct, resolveSku } from "../src/catalog";
import {
  attachSource,
  listSources,
  observeSource,
  restoreSourceRevision,
  retireSource,
  sourceHistory,
  type AttachInput,
  type ObserveInput,
  type SourceTerms,
} from "../src/catalog/sources";
import { applyMigrations, localD1, seedOperators } from "./helpers";

let mf: Miniflare;
let db: D1Database;
let n = 0;
const key = () => `src-test-key-${String(++n).padStart(6, "0")}`;
let owner: Principal;
let agent: Principal;
let otherAgent: Principal;
let customer: Principal;
let skuId: string;
let productId: string;

const NOW = new Date("2026-12-18T08:00:00.000Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3600 * 1000);
const EV_AGENT = "ev_agentagentagentagent01";
const EV_AGENT_2 = "ev_agentagentagentagent02";
const EV_OWNER = "ev_ownerownerownerowner01";

async function issue(kind: Principal["kind"], ref: string, scopes: string[] = []): Promise<Principal> {
  const { token } = await issueCredential(db, { kind, ref, ttlSeconds: 3600 * 24 * 30, scopes });
  const p = await resolveCredential(db, token);
  if (p === null) throw new Error("no principal");
  return p;
}

async function evidence(id: string, ownerKind: string, ownerRef: string, kind = "listing_capture") {
  await db
    .prepare(
      "INSERT INTO evidence_objects (id, kind, owner_kind, owner_ref, content_type, byte_size, sha256, object_key, last_operation_key) VALUES (?, ?, ?, ?, 'image/png', 10, ?, ?, 'seed')",
    )
    .bind(id, kind, ownerKind, ownerRef, "a".repeat(64), `evidence/${id}`)
    .run();
}

async function count(table: string, where = "1 = 1", ...binds: (string | number)[]): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).bind(...binds).first<{ n: number }>())?.n ?? -1;
}

beforeEach(async () => {
  ({ mf, db } = await localD1());
  await applyMigrations(db);
  await seedOperators(db, ["akbarshoh"]);
  owner = await issue("owner", "akbarshoh");
  agent = await issue("agent", "codex-a", ["jobs.run", "catalog.prepare"]);
  otherAgent = await issue("agent", "codex-x", ["jobs.run", "support.reply"]);
  customer = await issue("customer", "cust-a");
  await evidence(EV_AGENT, "agent", "codex-a");
  await evidence(EV_AGENT_2, "agent", "codex-a", "supplier_document");
  await evidence(EV_OWNER, "owner", "akbarshoh");
  const p = await createProduct(db, agent, { key: key(), slug: "gel-pens", titleTj: "Ручкаҳои гелӣ", titleRu: "Гелевые ручки", scope: "educational", categories: ["writing"] });
  if (p.outcome !== "applied") throw new Error(p.outcome);
  productId = p.productId;
  const s = await resolveSku(db, agent, { key: key(), productId, attributes: { color: "black" }, packQty: 4 });
  if (s.outcome !== "created") throw new Error(s.outcome);
  skuId = s.skuId;
});
afterEach(async () => {
  await mf?.dispose();
});

const terms = (over: Partial<SourceTerms> = {}): SourceTerms => ({
  verifiedUrl: "https://detail.1688.com/offer/111.html",
  originCountry: "CN",
  originRegion: "Yiwu",
  priceMinor: 1250,
  currency: "CNY",
  moq: 10,
  availability: "in_stock",
  qty: 500,
  weightG: 80,
  dimensions: { l_mm: 150, w_mm: 40, h_mm: 15 },
  ...over,
});

const attach = (over: Partial<AttachInput> = {}): AttachInput => ({
  key: key(),
  skuId,
  provider: "1688",
  listingRef: "111",
  exactVariantRef: "111-black-4",
  packQty: 4,
  attributes: { color: "Black" },
  terms: terms(),
  observation: { evidenceRef: EV_AGENT, observedAt: NOW },
  now: NOW,
  ...over,
});

async function attached(over: Partial<AttachInput> = {}): Promise<string> {
  const r = await attachSource(db, agent, attach(over));
  if (r.outcome !== "applied") throw new Error(r.outcome);
  return r.sourceId;
}

const observe = (sourceId: string, expectedRevision: number, over: Partial<ObserveInput> = {}): ObserveInput => ({
  key: key(),
  sourceId,
  expectedRevision,
  packQty: 4,
  attributes: { color: "black" },
  terms: terms(),
  observation: { evidenceRef: EV_AGENT_2, observedAt: later(1) },
  now: later(1),
  ...over,
});

describe("attaching exact sources", () => {
  it("two listings for the same exact pack attach to the one SKU, each with its own terms and evidence time", async () => {
    const a = await attached();
    const b = await attached({ provider: "taobao", listingRef: "t-9", exactVariantRef: "sku-77", attributes: { color: " BLACK " }, terms: terms({ verifiedUrl: "https://item.taobao.com/item.htm?id=9", priceMinor: 1190 }) });
    const sources = await listSources(db, skuId, NOW);
    expect(sources.map((s) => s.id).sort()).toEqual([a, b].sort());
    expect(sources.every((s) => s.usable && s.verificationState === "VERIFIED" && s.skuId === skuId)).toBe(true);
    expect(sources.find((s) => s.id === b)?.priceMinor).toBe(1190);
    expect(sources[0]?.expiresAt).toBe(later(72).toISOString());
    expect(await count("skus")).toBe(1);
    const history = await sourceHistory(db, a);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ materialRevision: 1, kind: "create", before: null });
    expect(history[0]?.after).toMatchObject({ source_price_minor: 1250, currency: "CNY", verification_state: "VERIFIED", status: "ACTIVE" });
  });

  it("S06.01b: primary unavailable, alternative pack differs → rejected; the exact alternative joins the same SKU", async () => {
    const primary = await attached();
    const out = await observeSource(db, agent, observe(primary, 1, { terms: terms({ availability: "out_of_stock", qty: 0 }) }));
    expect(out).toMatchObject({ outcome: "applied", materialRevision: 2, changed: 2 });
    const createRow = (await sourceHistory(db, primary))[0];

    const wrongPack = await attachSource(db, agent, attach({ provider: "pdd", listingRef: "p-1", exactVariantRef: "v-6", packQty: 6 }));
    expect(wrongPack.outcome).toBe("variant_mismatch");
    const wrongColor = await attachSource(db, agent, attach({ provider: "pdd", listingRef: "p-1", exactVariantRef: "v-blue", attributes: { color: "blue" } }));
    expect(wrongColor.outcome).toBe("variant_mismatch");
    expect(await count("supplier_sources")).toBe(1);
    expect(await count("catalog_revisions")).toBe(2);

    const alternate = await attached({ provider: "pdd", listingRef: "p-1", exactVariantRef: "v-4", terms: terms({ verifiedUrl: "https://mobile.yangkeduo.com/goods.html?goods_id=1", priceMinor: 1300 }) });
    expect(await count("skus")).toBe(1);
    const usable = (await listSources(db, skuId, later(1))).filter((s) => s.usable && s.availability === "in_stock");
    expect(usable.map((s) => s.id)).toEqual([alternate]);
    // The primary's history is intact.
    expect((await sourceHistory(db, primary))[0]).toEqual(createRow);
  });

  it("the same listing again is a duplicate; on another SKU it is taken", async () => {
    const a = await attached();
    expect(await attachSource(db, agent, attach())).toEqual({ outcome: "duplicate", id: a });
    const other = await resolveSku(db, agent, { key: key(), productId, attributes: { color: "red" }, packQty: 4 });
    if (other.outcome !== "created") throw new Error(other.outcome);
    expect((await attachSource(db, agent, attach({ skuId: other.skuId, attributes: { color: "red" } }))).outcome).toBe("source_taken");
    expect(await count("supplier_sources")).toBe(1);
  });

  it("without an observation the source is attached unverified and not usable", async () => {
    const unverified: Partial<AttachInput> = attach();
    delete unverified.observation;
    const r = await attachSource(db, agent, unverified as AttachInput);
    if (r.outcome !== "applied") throw new Error(r.outcome);
    const id = r.sourceId;
    const [view] = await listSources(db, skuId, NOW);
    expect(view).toMatchObject({ id, verificationState: "UNVERIFIED", usable: false, observedAt: null });
  });

  it("invalid terms, times and evidence are refused with nothing written", async () => {
    const bad: Partial<AttachInput>[] = [
      { terms: terms({ currency: null }) },
      { terms: terms({ verifiedUrl: "http://detail.1688.com/offer/111.html" }) },
      { terms: terms({ verifiedUrl: "https://user:pw@detail.1688.com/x" }) },
      { terms: terms({ availability: "unknown", qty: 3 }) },
      { terms: terms({ availability: "out_of_stock", qty: 2 }) },
      { terms: terms({ moq: 0 }) },
      { terms: terms({ originCountry: "China" }) },
      { terms: terms({ dimensions: { l_mm: 0, w_mm: 1, h_mm: 1 } }) },
      { provider: "1688 shop" },
      { listingRef: "  " },
      { packQty: 0 },
      { observation: { evidenceRef: EV_AGENT, observedAt: later(1) } },
      { observation: { evidenceRef: EV_AGENT, observedAt: later(-100) } },
      { observation: { evidenceRef: EV_AGENT, observedAt: NOW, expiresAt: later(24 * 31) } },
      { observation: { evidenceRef: EV_OWNER, observedAt: NOW } },
      { observation: { evidenceRef: "ev_missingmissingmissing01", observedAt: NOW } },
    ];
    for (const over of bad) expect((await attachSource(db, agent, attach(over))).outcome).toBe("invalid_request");
    expect(await count("supplier_sources")).toBe(0);
    expect(await count("catalog_revisions")).toBe(0);
    expect(await count("operation_journal", "action = 'source.attach'")).toBe(0);
  });
});

describe("material revisions", () => {
  it("a freshness poll with the same terms refreshes freshness and writes no material revision", async () => {
    const id = await attached();
    const r = await observeSource(db, agent, observe(id, 1));
    expect(r).toMatchObject({ outcome: "applied", revision: 2, materialRevision: 1, changed: 0 });
    const [view] = await listSources(db, skuId, later(1));
    expect(view).toMatchObject({ revision: 2, materialRevision: 1, observedAt: later(1).toISOString(), expiresAt: later(73).toISOString() });
    expect(await count("catalog_revisions")).toBe(1);
    const audit = await db.prepare("SELECT detail FROM audit_events WHERE action = 'source.observe'").first<{ detail: string }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({ changed: 0 });
  });

  it("a price change writes one revision with before and after; the earlier revision never changes", async () => {
    const id = await attached();
    const first = (await sourceHistory(db, id))[0];
    const r = await observeSource(db, agent, observe(id, 1, { terms: terms({ priceMinor: 1400 }) }));
    expect(r).toMatchObject({ outcome: "applied", materialRevision: 2, changed: 1 });
    const history = await sourceHistory(db, id);
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual(first);
    expect(history[1]).toMatchObject({ kind: "change", changed: ["source_price_minor"], actor: "agent:codex-a" });
    expect(history[1]?.before?.source_price_minor).toBe(1250);
    expect(history[1]?.after.source_price_minor).toBe(1400);
  });

  it("S06.01d: the owner restores an old price while upstream changed; it needs revalidation and history stays intact", async () => {
    const id = await attached();
    await observeSource(db, agent, observe(id, 1, { terms: terms({ priceMinor: 1400 }) }));
    const before = await sourceHistory(db, id);
    const restored = await restoreSourceRevision(db, owner, { key: key(), sourceId: id, expectedRevision: 2, toMaterialRevision: 1, reason: "supplier promised old price", now: later(2) });
    expect(restored).toEqual({ outcome: "applied", revision: 3 });
    const history = await sourceHistory(db, id);
    expect(history.slice(0, 2)).toEqual(before);
    expect(history[2]).toMatchObject({ materialRevision: 3, kind: "restore", restoredFrom: 1, reason: "supplier promised old price", actor: "owner:akbarshoh" });
    expect(history[2]?.changed.sort()).toEqual(["source_price_minor", "verification_state"]);
    const [view] = await listSources(db, skuId, later(2));
    expect(view).toMatchObject({ priceMinor: 1250, verificationState: "UNVERIFIED", usable: false });

    // A fresh look at the listing shows the upstream price; that wins.
    const evidenceNow = { evidenceRef: EV_AGENT_2, observedAt: later(3) };
    const look = await observeSource(db, agent, observe(id, 3, { terms: terms({ priceMinor: 1400 }), observation: evidenceNow, now: later(3) }));
    expect(look).toMatchObject({ outcome: "applied", materialRevision: 4 });
    const [now] = await listSources(db, skuId, later(3));
    expect(now).toMatchObject({ priceMinor: 1400, verificationState: "VERIFIED", usable: true });
  });

  it("restore is owner-only and only to an earlier revision", async () => {
    const id = await attached();
    await observeSource(db, agent, observe(id, 1, { terms: terms({ priceMinor: 1400 }) }));
    const base = { sourceId: id, expectedRevision: 2, reason: "x", now: later(2) };
    expect((await restoreSourceRevision(db, agent, { ...base, key: key(), toMaterialRevision: 1 })).outcome).toBe("forbidden");
    expect((await restoreSourceRevision(db, owner, { ...base, key: key(), toMaterialRevision: 2 })).outcome).toBe("invalid_request");
    expect((await restoreSourceRevision(db, owner, { ...base, key: key(), toMaterialRevision: 9 })).outcome).toBe("invalid_request");
    expect((await restoreSourceRevision(db, owner, { ...base, key: key(), toMaterialRevision: 1, reason: " " })).outcome).toBe("invalid_request");
    expect(await count("catalog_revisions")).toBe(2);
  });

  it("an older look, a stale revision and a changed pack upstream are refused; the pack change leads to retirement", async () => {
    const id = await attached();
    await observeSource(db, agent, observe(id, 1));
    const older = await observeSource(db, agent, observe(id, 2, { observation: { evidenceRef: EV_AGENT_2, observedAt: later(0.5) } }));
    expect(older.outcome).toBe("stale_observation");
    expect((await observeSource(db, agent, observe(id, 1))).outcome).toBe("conflict");
    expect((await observeSource(db, agent, observe(id, 2, { packQty: 6 }))).outcome).toBe("variant_mismatch");
    expect(await count("operation_journal", "action = 'source.observe'")).toBe(1);

    const retired = await retireSource(db, agent, { key: key(), sourceId: id, expectedRevision: 2, reason: "listing now sells packs of 6", now: later(2) });
    expect(retired).toEqual({ outcome: "applied", revision: 3 });
    const last = (await sourceHistory(db, id)).at(-1);
    expect(last).toMatchObject({ kind: "retire", changed: ["status"], reason: "listing now sells packs of 6" });
    expect((await listSources(db, skuId, later(2)))[0]).toMatchObject({ status: "RETIRED", usable: false });
    expect((await observeSource(db, agent, observe(id, 3, { now: later(3), observation: { evidenceRef: EV_AGENT_2, observedAt: later(3) } }))).outcome).toBe("invalid_request");
  });

  it("a source stops being usable once its observation expires", async () => {
    await attached({ observation: { evidenceRef: EV_AGENT, observedAt: NOW, expiresAt: later(24) } });
    expect((await listSources(db, skuId, later(23)))[0]?.usable).toBe(true);
    expect((await listSources(db, skuId, later(24)))[0]?.usable).toBe(false);
  });

  it("replays return the first result; a reused key with another payload is refused", async () => {
    const id = await attached();
    const input = observe(id, 1, { terms: terms({ priceMinor: 1400 }) });
    const first = await observeSource(db, agent, input);
    const again = await observeSource(db, agent, input);
    expect(again).toEqual({ ...first, outcome: "replayed" });
    expect((await observeSource(db, agent, { ...input, terms: terms({ priceMinor: 1500 }) })).outcome).toBe("key_reused");
    expect(await count("catalog_revisions")).toBe(2);
    const a = attach({ provider: "jd", listingRef: "j1", exactVariantRef: "j1-4" });
    const created = await attachSource(db, agent, a);
    expect(await attachSource(db, agent, a)).toEqual({ ...created, outcome: "replayed" });
  });
});

describe("database guards and policy", () => {
  it("revisions are append-only and sources keep their identity and are never deleted", async () => {
    const id = await attached();
    await expect(db.prepare("UPDATE catalog_revisions SET reason = 'x'").run()).rejects.toThrow(/catalog_revisions_append_only/);
    await expect(db.prepare("DELETE FROM catalog_revisions").run()).rejects.toThrow(/catalog_revisions_append_only/);
    await expect(db.prepare("DELETE FROM supplier_sources WHERE id = ?").bind(id).run()).rejects.toThrow(/supplier_sources_no_delete/);
    await expect(db.prepare("UPDATE supplier_sources SET listing_ref = 'other' WHERE id = ?").bind(id).run()).rejects.toThrow(/source_identity_fixed/);
    await expect(db.prepare("UPDATE supplier_sources SET currency = NULL WHERE id = ?").bind(id).run()).rejects.toThrow(/CHECK/);
    await expect(db.prepare("UPDATE supplier_sources SET evidence_ref = NULL WHERE id = ?").bind(id).run()).rejects.toThrow(/CHECK/);
  });

  it("customers and agents without catalog.prepare are refused; the automation pause stops agents only", async () => {
    expect((await attachSource(db, customer, attach())).outcome).toBe("forbidden");
    expect((await attachSource(db, otherAgent, attach())).outcome).toBe("forbidden");
    await db.prepare("UPDATE shop_pauses SET active = 1 WHERE id = 'automation'").run();
    expect((await attachSource(db, agent, attach())).outcome).toBe("paused");
    expect((await attachSource(db, owner, attach({ observation: { evidenceRef: EV_OWNER, observedAt: NOW } }))).outcome).toBe("applied");
    const audit = await db.prepare("SELECT action, detail FROM audit_events WHERE action LIKE 'source.%'").all<{ action: string; detail: string }>();
    expect(audit.results).toEqual([{ action: "source.attach", detail: JSON.stringify({ verified: 1 }) }]);
  });
});
